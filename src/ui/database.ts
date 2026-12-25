// The one set of sample tables that every tab shares, and its indexes.

import {
  collectStatistics,
  createIndex,
  createSampleTables,
  type Index,
  type Table,
} from "../engine";
import type { IndexSpec } from "./link";

export const tables = createSampleTables();

// The rows never change, so their statistics are never out of date.
const statistics = new Map(tables.map((table) => [table, collectStatistics(table)]));
export const statisticsOf = (table: Table) => statistics.get(table)!;

const builtInIndexes = new Set(tables.flatMap((table) => table.indexes));
export const isBuiltIn = (index: Index) => builtInIndexes.has(index);

export function addedIndexes(): IndexSpec[] {
  return tables.flatMap((table) =>
    table.indexes
      .filter((index) => !isBuiltIn(index))
      .map((index) => ({ table: table.name, columns: [...index.columnNames] })),
  );
}

export function removeAddedIndexes() {
  for (const table of tables) {
    table.indexes.splice(0, Infinity, ...table.indexes.filter(isBuiltIn));
  }
}

export function addIndexes(specs: readonly IndexSpec[]) {
  for (const { table, columns } of specs) {
    try {
      createIndex(tables.find(({ name }) => name === table)!, columns, false);
    } catch {
      // A link may name an index that is already there.
    }
  }
}
