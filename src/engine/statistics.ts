// Facts about each column, collected once by reading the whole table. They are
// far smaller than the table, so the planner can use them to guess how many
// rows a query will find without running it.

import type { Column, Table } from "./storage";
import { compareValues, type Value } from "./values";

type Known = Exclude<Value, null>;

export interface TableStatistics {
  rowCount: number;
  columns: ColumnStatistics[];
}

export interface ColumnStatistics {
  column: Column;
  nullCount: number;
  /** How many different values there are, not counting NULL. */
  distinctCount: number;
  min: Value;
  max: Value;
  /** Values that are clearly more common than the rest, most common first. */
  common: { value: Known; rowCount: number }[];
  /** The rows whose value is not in `common`. */
  rest: {
    rowCount: number;
    distinctCount: number;
    /**
     * Splits the rows, in order, into ranges that hold about the same number
     * of rows. Range `i` goes from `bounds[i]` to `bounds[i + 1]`.
     */
    bounds: Known[];
  };
}

const MAX_COMMON = 10;
const RANGES = 10;
/** How many times more common than average a value must be to get its own entry. */
const CLEARLY_MORE = 1.25;

export function collectStatistics(table: Table): TableStatistics {
  return {
    rowCount: table.rowCount,
    columns: table.columns.map((column, i) => {
      const values: Known[] = [];
      for (const page of table.pages) {
        for (const row of page.rows) if (row[i] !== null) values.push(row[i]!);
      }
      return describeColumn(column, values, table.rowCount - values.length);
    }),
  };
}

function describeColumn(column: Column, values: Known[], nullCount: number): ColumnStatistics {
  values.sort(compareValues);
  const counts = new Map<Known, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);

  // With only a few different values, keep the exact count of each one.
  const average = values.length / counts.size;
  const common = [...counts]
    .filter(([, count]) => counts.size <= MAX_COMMON || count > average * CLEARLY_MORE)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_COMMON)
    .map(([value, rowCount]) => ({ value, rowCount }));

  const isCommon = new Set(common.map(({ value }) => value));
  const rest = values.filter((value) => !isCommon.has(value));
  return {
    column,
    nullCount,
    distinctCount: counts.size,
    min: values[0] ?? null,
    max: values.at(-1) ?? null,
    common,
    rest: {
      rowCount: rest.length,
      distinctCount: counts.size - common.length,
      bounds:
        rest.length === 0
          ? []
          : Array.from(
              { length: RANGES + 1 },
              (_, i) => rest[Math.round((i * (rest.length - 1)) / RANGES)]!,
            ),
    },
  };
}
