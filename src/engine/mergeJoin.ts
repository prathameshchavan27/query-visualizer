import {
  isFull,
  type FoundPair,
  type JoinKey,
  type JoinWork,
  type KeyedRow,
} from "./joinWork";
import { compareValues, type Row, type Value } from "./values";

export interface SortedSides {
  outer: KeyedRow[];
  inner: KeyedRow[];
}

/**
 * Sorts both tables by key, then walks down the two lists together. Whichever
 * key is smaller has no partner further on, so that list moves ahead.
 */
export function* mergeJoin(
  work: JoinWork,
  key: JoinKey,
  sorted: SortedSides,
): Generator<FoundPair> {
  const outer = (sorted.outer = readAndSort(work, "outer", key.outer, work.keepsOuter));
  const inner = (sorted.inner = readAndSort(work, "inner", key.inner, work.keepsInner));

  /** Records one comparison, or returns null if there are none left. */
  const compare = (i: number, j: number) => {
    if (isFull(work)) {
      stop(work, sorted);
      return null;
    }
    work.comparisons += 1;
    const [a, b] = [outer[i]!, inner[j]!];
    const order = compareValues(a.key, b.key);
    const row = order === 0 ? work.join(a.row, b.row) : null;
    work.steps.push({ kind: "compareSorted", outer: i, inner: j, order, matched: row !== null });
    return { order, pair: row && { outer: a.id, inner: b.id, row } };
  };

  let start = 0; // Inner rows before this are smaller than every outer row left.
  for (let i = 0; i < outer.length; i++) {
    // Move the inner list ahead while it is behind.
    let result = null;
    while (start < inner.length) {
      result = compare(i, start);
      if (!result) return;
      if (result.order <= 0) break;
      start += 1;
    }
    if (start === inner.length) return;
    work.outerRowsKept += 1;

    // Go through every inner row with this key. `start` stays at the first
    // one, because the next outer row may have the same key.
    let j = start;
    while (result && result.order === 0) {
      if (result.pair) yield result.pair;
      j += 1;
      if (j === inner.length) break;
      result = compare(i, j);
      if (!result) return;
    }
  }
}

function readAndSort(
  work: JoinWork,
  side: "outer" | "inner",
  column: number,
  keeps: (row: Row) => boolean,
): KeyedRow[] {
  const { steps } = work;
  const { table } = work[side];
  const rows: KeyedRow[] = [];
  for (const page of table.pages) {
    steps.push({ kind: side === "outer" ? "readOuterPage" : "readInnerPage", page: page.id });
    for (const [slot, row] of page.rows.entries()) {
      const key = row[column]!;
      // NULL never equals anything, so a row without a key cannot match.
      if (key !== null && keeps(row)) rows.push({ id: { page: page.id, slot }, row, key });
    }
  }
  let comparisons = 0;
  rows.sort((a, b) => {
    comparisons += 1;
    return compareValues(a.key, b.key);
  });
  steps.push({ kind: "sortSide", side, rowCount: rows.length, comparisons });
  return rows;
}

/** Every pair with equal keys is compared, so count those: the true cost is a little more. */
function stop(work: JoinWork, { outer, inner }: SortedSides): void {
  const innerRows = new Map<Value, number>();
  for (const { key } of inner) innerRows.set(key, (innerRows.get(key) ?? 0) + 1);
  const comparisons = outer.reduce((sum, { key }) => sum + (innerRows.get(key) ?? 0), 0);
  work.stopped = {
    outerRows: outer.length,
    comparisons: Math.max(comparisons, work.comparisons + 1),
  };
}
