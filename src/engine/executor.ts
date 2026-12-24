// Runs a query and records every step, so the screen can replay them.

import type { IndexLookup } from "./access";
import type { BoundCondition, BoundOperand, BoundQuery, BoundSortKey } from "./binder";
import { searchIndex } from "./btree";
import type { Column, RowId, Table } from "./storage";
import { compareValues, type Row, type Value } from "./values";

export interface SortStep {
  kind: "sort";
  rowCount: number;
  comparisons: number;
}

export type Step =
  /** `entry` is the entry followed or matched, or null if none matched. */
  | { kind: "readIndexPage"; page: number; entry: number | null }
  | { kind: "readPage"; table: string; page: number }
  | { kind: "checkRow"; page: number; slot: number; matched: boolean }
  | SortStep
  | { kind: "returnRow"; page: number; slot: number };

export interface QueryResult {
  columns: Column[];
  rows: Row[];
  steps: Step[];
  /** The index search that was used, or null for a full scan. */
  lookup: IndexLookup | null;
  indexPagesRead: number;
  /** Table pages only. */
  pagesRead: number;
  rowsChecked: number;
}

/** Runs with a full scan, unless given an index lookup from `findIndexLookups`. */
export function executeQuery(
  query: BoundQuery,
  lookup: IndexLookup | null = null,
): QueryResult {
  if (query.join) throw new Error("Use executeJoin for a query with a JOIN");
  const steps: Step[] = [];
  const rows: Row[] = [];

  // Each stage pulls rows from the one before it, one at a time.
  let found = lookup
    ? indexScan(query.table, lookup, query.where, steps)
    : fullScan(query.table, query.where, steps);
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
    lookup,
    indexPagesRead: count("readIndexPage"),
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

/**
 * Lets the index say where the rows are, and reads only those table pages. It
 * still tests each row, because WHERE may contain other conditions. Pages stay
 * in memory once read, so coming back to one costs nothing.
 */
function* indexScan(
  table: Table,
  { index, key }: IndexLookup,
  where: BoundCondition | null,
  steps: Step[],
): Generator<FoundRow> {
  const inMemory = new Set<number>();
  for (const id of searchIndex(index, key, steps)) {
    if (!inMemory.has(id.page)) {
      steps.push({ kind: "readPage", table: table.name, page: id.page });
      inMemory.add(id.page);
    }
    const row = table.pages[id.page]!.rows[id.slot]!;
    const matched = where === null || evaluate(where, row) === true;
    steps.push({ kind: "checkRow", ...id, matched });
    if (matched) yield { id, row };
  }
}

/** Stops asking for rows once it has enough, which also stops the scan. */
export function* limit<T>(found: Iterable<T>, count: number): Generator<T> {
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
 * belongs at the top could be the last one found. If `complete` says that some
 * are missing, it returns none.
 */
export function* sort<T extends { row: Row }>(
  found: Iterable<T>,
  keys: readonly BoundSortKey[],
  steps: { push(step: SortStep): unknown },
  complete = () => true,
): Generator<T> {
  const rows = [...found];
  if (!complete()) return;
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
