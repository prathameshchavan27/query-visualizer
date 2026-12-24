// What the three join methods share: the two tables, the conditions, and the
// record of steps.

import type { SortStep } from "./executor";
import type { RowId, Table } from "./storage";
import type { Row, Value } from "./values";

/** One of the two tables, under the name the query uses for it. */
export interface JoinSide {
  table: Table;
  name: string;
}

export type JoinStep =
  | { kind: "readOuterPage"; page: number }
  | { kind: "readInnerPage"; page: number }

  // Nested loop.
  /** `kept` is false if a condition already rules the row out. */
  | { kind: "pickOuterRow"; page: number; slot: number; kept: boolean }
  /** Compares the latest outer row with this row of the inner table. */
  | { kind: "compare"; page: number; slot: number; matched: boolean }

  // Hash join. `place` is where the row goes, or null if it cannot match.
  | { kind: "hashInnerRow"; page: number; slot: number; place: BucketPlace | null }
  | { kind: "startProbe" }
  | { kind: "probeOuterRow"; page: number; slot: number; bucket: number | null }
  /** Compares the latest outer row with this entry of its bucket. */
  | { kind: "compareEntry"; entry: number; matched: boolean }

  // Merge join.
  | { kind: "sortSide"; side: "outer" | "inner"; rowCount: number; comparisons: number }
  /**
   * Compares a row from each sorted list. `order` is negative if the outer key
   * is smaller, positive if it is larger, and 0 if they are equal.
   */
  | { kind: "compareSorted"; outer: number; inner: number; order: number; matched: boolean }

  | SortStep
  | { kind: "returnRow"; outer: RowId; inner: RowId };

export interface BucketPlace {
  bucket: number;
  entry: number;
}

export interface FoundPair {
  outer: RowId;
  inner: RowId;
  /** The left table's values, then the right table's, whichever is outer. */
  row: Row;
}

export interface JoinWork {
  outer: JoinSide;
  inner: JoinSide;
  /** False if the conditions on this table alone rule the row out. */
  keepsOuter: (row: Row) => boolean;
  keepsInner: (row: Row) => boolean;
  /** The joined row if the pair meets every condition, or null. */
  join: (outer: Row, inner: Row) => Row | null;
  steps: JoinStep[];
  outerRowsKept: number;
  comparisons: number;
  maxComparisons: number;
  /** Set if the join was too big to finish: what it would have needed. */
  stopped: { outerRows: number; comparisons: number } | null;
}

/** Positions of the two columns that `a.x = b.y` says must be equal. */
export interface JoinKey {
  outer: number;
  inner: number;
}

export interface KeyedRow {
  id: RowId;
  row: Row;
  key: Value;
}

export const isFull = (work: JoinWork) => work.comparisons >= work.maxComparisons;
