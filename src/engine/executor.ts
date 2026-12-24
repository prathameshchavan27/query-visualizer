// Runs a query and records every step, so the screen can replay them.

import type { BoundCondition, BoundOperand, BoundQuery, BoundSortKey } from "./binder";
import type { Column, Row, RowId, Table, Value } from "./storage";

export type Step =
  | { kind: "readPage"; table: string; page: number }
  | { kind: "checkRow"; page: number; slot: number; matched: boolean }
  | { kind: "sort"; rowCount: number; comparisons: number }
  | { kind: "returnRow"; page: number; slot: number };

export interface QueryResult {
  columns: Column[];
  rows: Row[];
  steps: Step[];
  pagesRead: number;
  rowsChecked: number;
}

export function executeQuery(query: BoundQuery): QueryResult {
  const steps: Step[] = [];
  const rows: Row[] = [];

  // Each stage pulls rows from the one before it, one at a time.
  let found = fullScan(query.table, query.where, steps);
  if (query.orderBy.length > 0) found = sort(found, query.orderBy, steps);
  if (query.limit !== null) found = limit(found, query.limit);

  for (const { id, row } of found) {
    steps.push({ kind: "returnRow", ...id });
    rows.push(query.columns.map((column) => row[column.index]!));
  }

  const count = (kind: Step["kind"]) => steps.filter((step) => step.kind === kind).length;
  return {
    columns: query.columns.map(({ name, type }) => ({ name, type })),
    rows,
    steps,
    pagesRead: count("readPage"),
    rowsChecked: count("checkRow"),
  };
}

/** A matching row, and where it came from. */
interface FoundRow {
  id: RowId;
  row: Row;
}

/**
 * Reads every page and checks every row. It hands over one matching row at a
 * time, so whatever uses the rows can stop the scan early.
 */
function* fullScan(
  table: Table,
  where: BoundCondition | null,
  steps: Step[],
): Generator<FoundRow> {
  for (const page of table.pages) {
    steps.push({ kind: "readPage", table: table.name, page: page.id });
    for (const [slot, row] of page.rows.entries()) {
      const matched = where === null || evaluate(where, row) === true;
      steps.push({ kind: "checkRow", page: page.id, slot, matched });
      if (matched) yield { id: { page: page.id, slot }, row };
    }
  }
}

/** Stops asking for rows once it has enough, which also stops the scan. */
function* limit(found: Iterable<FoundRow>, count: number): Generator<FoundRow> {
  if (count === 0) return;
  let returned = 0;
  for (const row of found) {
    yield row;
    returned += 1;
    if (returned === count) return;
  }
}

/**
 * Must collect every row before returning the first one, because the row that
 * belongs at the top could be the last one found.
 */
function* sort(
  found: Iterable<FoundRow>,
  keys: readonly BoundSortKey[],
  steps: Step[],
): Generator<FoundRow> {
  const rows = [...found];
  let comparisons = 0;
  rows.sort((a, b) => {
    comparisons += 1;
    for (const { index, direction } of keys) {
      const order = compareValues(a.row[index]!, b.row[index]!);
      if (order !== 0) return direction === "asc" ? order : -order;
    }
    return 0;
  });
  steps.push({ kind: "sort", rowCount: rows.length, comparisons });
  yield* rows;
}

/** NULL sorts before everything else, as in SQLite. */
function compareValues(a: Value, b: Value): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

/**
 * SQL conditions have three outcomes: true, false, and unknown (null here).
 * Comparing anything with NULL is unknown, and WHERE keeps only true rows.
 */
type Truth = boolean | null;

export function evaluate(condition: BoundCondition, row: Row): Truth {
  switch (condition.kind) {
    case "compare": {
      const left = read(condition.left, row);
      const right = read(condition.right, row);
      if (left === null || right === null) return null;
      switch (condition.operator) {
        case "=": return left === right;
        case "!=": return left !== right;
        case "<": return left < right;
        case "<=": return left <= right;
        case ">": return left > right;
        case ">=": return left >= right;
      }
    }
    case "isNull":
      return (read(condition.operand, row) === null) !== condition.negated;
    case "not": {
      const value = evaluate(condition.condition, row);
      return value === null ? null : !value;
    }
    case "and": {
      const left = evaluate(condition.left, row);
      if (left === false) return false;
      const right = evaluate(condition.right, row);
      if (right === false) return false;
      return left === null || right === null ? null : true;
    }
    case "or": {
      const left = evaluate(condition.left, row);
      if (left === true) return true;
      const right = evaluate(condition.right, row);
      if (right === true) return true;
      return left === null || right === null ? null : false;
    }
  }
}

function read(operand: BoundOperand, row: Row): Value {
  return operand.kind === "column" ? row[operand.index]! : operand.value;
}
