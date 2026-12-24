// Decides whether an index can find a query's rows.

import type { BoundCondition, BoundQuery } from "./binder";
import type { Index } from "./btree";
import type { Value } from "./values";

export interface IndexLookup {
  index: Index;
  key: Value;
}

/**
 * Looks for `column = value` on an indexed column. It must apply to every
 * result row, so it may sit under AND, but not under OR or NOT. A unique index
 * is preferred, because it leads to one row at most.
 */
export function findIndexLookup(query: BoundQuery): IndexLookup | null {
  const lookups = query.where ? findLookups(query.where, query.table.indexes) : [];
  return lookups.find(({ index }) => index.unique) ?? lookups[0] ?? null;
}

function findLookups(condition: BoundCondition, indexes: readonly Index[]): IndexLookup[] {
  if (condition.kind === "and") {
    return [...findLookups(condition.left, indexes), ...findLookups(condition.right, indexes)];
  }
  if (condition.kind !== "compare" || condition.operator !== "=") return [];

  const { left, right } = condition;
  const [column, literal] = left.kind === "column" ? [left, right] : [right, left];
  if (column.kind !== "column" || literal.kind !== "literal") return [];
  const key = literal.value;
  if (key === null) return [];

  return indexes
    .filter((index) => index.column === column.index)
    .map((index) => ({ index, key }));
}
