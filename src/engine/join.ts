// Joins two tables with a nested loop: for each row of the outer table, look
// at every row of the inner one. It works for any condition, but the number of
// comparisons is one row count times the other.

import type { BoundCondition, BoundQuery } from "./binder";
import { evaluate, limit, sort, type SortStep } from "./executor";
import type { Column, RowId, Table } from "./storage";
import type { Row } from "./values";

export type JoinStep =
  | { kind: "readOuterPage"; page: number }
  /** `kept` is false if WHERE already rules the row out. */
  | { kind: "pickOuterRow"; page: number; slot: number; kept: boolean }
  | { kind: "readInnerPage"; page: number }
  /** Compares the latest outer row with this row of the inner table. */
  | { kind: "compare"; page: number; slot: number; matched: boolean }
  | SortStep
  | { kind: "returnRow"; outer: RowId; inner: RowId };

/** One of the two tables, under the name the query uses for it. */
export interface JoinSide {
  table: Table;
  name: string;
}

export interface JoinResult {
  columns: Column[];
  rows: Row[];
  steps: JoinStep[];
  outer: JoinSide;
  inner: JoinSide;
  /** Outer rows that started a pass over the inner table. */
  outerRowsKept: number;
  comparisons: number;
  /** Set if the join was too big to finish: what it would have needed. */
  stopped: { outerRows: number; comparisons: number } | null;
}

/** Every comparison is recorded, so a huge join would fill the memory. */
export const MAX_COMPARISONS = 200_000;

interface FoundPair {
  outer: RowId;
  inner: RowId;
  /** The left table's values, then the right table's, whichever is outer. */
  row: Row;
}

/** The FROM table is the outer one, unless `outerSide` is "right". */
export function executeJoin(
  query: BoundQuery,
  outerSide: "left" | "right" = "left",
  maxComparisons = MAX_COMPARISONS,
): JoinResult {
  if (!query.join) throw new Error("This query has no JOIN");
  const left: JoinSide = { table: query.table, name: query.name };
  const right: JoinSide = { table: query.join.table, name: query.join.name };
  const [outer, inner] = outerSide === "left" ? [left, right] : [right, left];

  const noRow = (side: JoinSide): Row => side.table.columns.map(() => null);
  const noInnerRow = noRow(inner);
  const combine = (outerRow: Row, innerRow: Row): Row =>
    outerSide === "left" ? [...outerRow, ...innerRow] : [...innerRow, ...outerRow];

  // Conditions on the outer row alone are tested once per outer row, before
  // the inner loop. The rest need both rows.
  const outerStart = outerSide === "left" ? 0 : left.table.columns.length;
  const outerEnd = outerStart + outer.table.columns.length;
  const early: BoundCondition[] = [];
  const perPair: BoundCondition[] = [];
  for (const condition of [...parts(query.join.on), ...(query.where ? parts(query.where) : [])]) {
    const outerOnly = columnsIn(condition).every((i) => i >= outerStart && i < outerEnd);
    (outerOnly ? early : perPair).push(condition);
  }
  const allTrue = (conditions: BoundCondition[], row: Row) =>
    conditions.every((condition) => evaluate(condition, row) === true);
  const keepsOuter = (row: Row) => allTrue(early, combine(row, noInnerRow));

  const steps: JoinStep[] = [];
  let outerRowsKept = 0;
  let comparisons = 0;
  let stopped: JoinResult["stopped"] = null;

  function* nestedLoop(): Generator<FoundPair> {
    const innerInMemory = new Set<number>();
    for (const outerPage of outer.table.pages) {
      steps.push({ kind: "readOuterPage", page: outerPage.id });
      for (const [outerSlot, outerRow] of outerPage.rows.entries()) {
        const kept = keepsOuter(outerRow);
        if (kept && comparisons === maxComparisons && inner.table.rowCount > 0) {
          stopped = fullCost();
          return;
        }
        steps.push({ kind: "pickOuterRow", page: outerPage.id, slot: outerSlot, kept });
        if (!kept) continue;
        outerRowsKept += 1;

        for (const innerPage of inner.table.pages) {
          if (!innerInMemory.has(innerPage.id)) {
            innerInMemory.add(innerPage.id);
            steps.push({ kind: "readInnerPage", page: innerPage.id });
          }
          for (const [slot, innerRow] of innerPage.rows.entries()) {
            if (comparisons === maxComparisons) {
              stopped = fullCost();
              return;
            }
            comparisons += 1;
            const row = combine(outerRow, innerRow);
            const matched = allTrue(perPair, row);
            steps.push({ kind: "compare", page: innerPage.id, slot, matched });
            if (matched) {
              yield {
                outer: { page: outerPage.id, slot: outerSlot },
                inner: { page: innerPage.id, slot },
                row,
              };
            }
          }
        }
      }
    }
  }

  function fullCost() {
    let outerRows = 0;
    for (const page of outer.table.pages) outerRows += page.rows.filter(keepsOuter).length;
    return { outerRows, comparisons: outerRows * inner.table.rowCount };
  }

  let found = nestedLoop();
  // Sorting only some of the matches would put the wrong rows first.
  if (query.orderBy.length > 0) found = sort(found, query.orderBy, steps, () => stopped === null);
  if (query.limit !== null) found = limit(found, query.limit);

  const rows: Row[] = [];
  for (const { outer, inner, row } of found) {
    steps.push({ kind: "returnRow", outer, inner });
    rows.push(query.columns.map((column) => row[column.index]!));
  }

  return {
    columns: query.columns.map(({ name, type }) => ({ name, type })),
    rows,
    steps,
    outer,
    inner,
    outerRowsKept,
    comparisons,
    stopped,
  };
}

/** Splits `a AND b AND c`, since each part must be true on its own. */
function parts(condition: BoundCondition): BoundCondition[] {
  return condition.kind === "and"
    ? [...parts(condition.left), ...parts(condition.right)]
    : [condition];
}

function columnsIn(condition: BoundCondition): number[] {
  switch (condition.kind) {
    case "compare":
      return [condition.left, condition.right].flatMap((side) =>
        side.kind === "column" ? [side.index] : [],
      );
    case "isNull":
      return condition.operand.kind === "column" ? [condition.operand.index] : [];
    case "not":
      return columnsIn(condition.condition);
    case "and":
    case "or":
      return [...columnsIn(condition.left), ...columnsIn(condition.right)];
  }
}
