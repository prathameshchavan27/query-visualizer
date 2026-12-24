// Decides whether an index can find a query's rows.

import type { BoundCondition, BoundQuery } from "./binder";
import type { Index } from "./btree";
import type { Value } from "./storage";

export interface IndexLookup {
  index: Index;
  key: Value;
}

/**
 * Looks for `column = value` on an indexed column. It must apply to every
 * result row, so it may sit under AND, but not under OR or NOT.
 */
export function findIndexLookup(query: BoundQuery): IndexLookup | null {
  return query.where && search(query.where);

  function search(condition: BoundCondition): IndexLookup | null {
    if (condition.kind === "and") return search(condition.left) ?? search(condition.right);
    if (condition.kind !== "compare" || condition.operator !== "=") return null;

    const { left, right } = condition;
    const [column, literal] = left.kind === "column" ? [left, right] : [right, left];
    if (column.kind !== "column" || literal.kind !== "literal") return null;
    if (literal.value === null) return null;

    const index = query.table.indexes.find((i) => i.column === column.index);
    return index ? { index, key: literal.value } : null;
  }
}
