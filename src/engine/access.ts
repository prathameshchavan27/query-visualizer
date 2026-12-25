// Decides which indexes can find a query's rows.

import type { BoundCondition, BoundQuery } from "./binder";
import type { Index } from "./btree";
import type { Key, Value } from "./values";

export interface IndexLookup {
  index: Index;
  /** Values for the first columns of the index, or for all of them. */
  key: Key;
}

/**
 * Every index that fits the query, best first. An index fits if the query says
 * `column = value` for its first column. Each further column in a row that has
 * a value narrows the search, until the first one that does not.
 */
export function findIndexLookups(query: BoundQuery): IndexLookup[] {
  const values = fixedValues(query);
  const lookups = query.table.indexes.flatMap((index): IndexLookup[] => {
    const gap = index.columns.findIndex((column) => !values.has(column));
    const covered = gap === -1 ? index.columns : index.columns.slice(0, gap);
    if (covered.length === 0) return [];
    return [{ index, key: covered.map((column) => values.get(column)!) }];
  });

  const oneAtMost = ({ index, key }: IndexLookup) =>
    index.unique && key.length === index.columns.length ? 1 : 0;
  return lookups.sort(
    (a, b) =>
      oneAtMost(b) - oneAtMost(a) ||
      b.key.length - a.key.length ||
      a.index.columns.length - b.index.columns.length,
  );
}

/** An index that has a column the query needs, but not as its first column. */
export function findIndexInWrongOrder(query: BoundQuery): Index | null {
  const values = fixedValues(query);
  return (
    query.table.indexes.find(
      ({ columns }) =>
        !values.has(columns[0]!) && columns.some((column) => values.has(column)),
    ) ?? null
  );
}

/** Names of the columns that must equal one value, so an index on them could help. */
export function fixedColumns(query: BoundQuery): string[] {
  return [...fixedValues(query).keys()].map((column) => query.table.columns[column]!.name);
}

/**
 * The columns that must equal one value in every result row. Conditions under
 * AND always apply, but those under OR or NOT may not. Joins do not use
 * indexes yet.
 */
function fixedValues(query: BoundQuery): Map<number, Value> {
  const values = new Map<number, Value>();
  if (query.where && !query.join) collect(query.where);
  return values;

  function collect(condition: BoundCondition): void {
    if (condition.kind === "and") {
      collect(condition.left);
      collect(condition.right);
    }
    if (condition.kind !== "compare" || condition.operator !== "=") return;

    const { left, right } = condition;
    const [column, literal] = left.kind === "column" ? [left, right] : [right, left];
    if (column.kind !== "column" || literal.kind !== "literal") return;
    // Rows must meet every condition, so any one value per column will do.
    if (literal.value !== null && !values.has(column.index)) {
      values.set(column.index, literal.value);
    }
  }
}
