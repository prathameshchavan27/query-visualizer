import {
  isFull,
  type FoundPair,
  type JoinKey,
  type JoinWork,
  type KeyedRow,
} from "./joinWork";
import type { Value } from "./values";

export type Bucket = KeyedRow[];

const MIN_BUCKETS = 8;

/** About one bucket per row, so that most buckets hold only one key. */
export function createBuckets(rowCount: number): Bucket[] {
  let size = MIN_BUCKETS;
  while (size < rowCount) size *= 2;
  return Array.from({ length: size }, () => []);
}

/**
 * Reads the inner table once and files each row in a bucket chosen by its key.
 * Then each outer row needs to look in only one bucket. It works only when the
 * two keys must be equal, because a hash says nothing about larger or smaller.
 */
export function* hashJoin(
  work: JoinWork,
  key: JoinKey,
  buckets: Bucket[],
): Generator<FoundPair> {
  const { outer, inner, steps } = work;

  for (const page of inner.table.pages) {
    steps.push({ kind: "readInnerPage", page: page.id });
    for (const [slot, row] of page.rows.entries()) {
      const value = row[key.inner]!;
      // NULL never equals anything, so a row without a key cannot match.
      if (value === null || !work.keepsInner(row)) {
        steps.push({ kind: "hashInnerRow", page: page.id, slot, place: null });
        continue;
      }
      const bucket = bucketFor(value, buckets.length);
      const entry = buckets[bucket]!.push({ id: { page: page.id, slot }, row, key: value }) - 1;
      steps.push({ kind: "hashInnerRow", page: page.id, slot, place: { bucket, entry } });
    }
  }

  steps.push({ kind: "startProbe" });
  for (const page of outer.table.pages) {
    steps.push({ kind: "readOuterPage", page: page.id });
    for (const [slot, row] of page.rows.entries()) {
      const value = row[key.outer]!;
      if (value === null || !work.keepsOuter(row)) {
        steps.push({ kind: "probeOuterRow", page: page.id, slot, bucket: null });
        continue;
      }
      const bucket = bucketFor(value, buckets.length);
      const entries = buckets[bucket]!;
      if (isFull(work) && entries.length > 0) return stop(work, key, buckets);
      steps.push({ kind: "probeOuterRow", page: page.id, slot, bucket });
      work.outerRowsKept += 1;

      // Different keys can share a bucket, so each entry is still compared.
      for (const [entry, { id, row: innerRow }] of entries.entries()) {
        if (isFull(work)) return stop(work, key, buckets);
        work.comparisons += 1;
        const joined = work.join(row, innerRow);
        steps.push({ kind: "compareEntry", entry, matched: joined !== null });
        if (joined) yield { outer: { page: page.id, slot }, inner: id, row: joined };
      }
    }
  }
}

function stop(work: JoinWork, key: JoinKey, buckets: Bucket[]): void {
  let outerRows = 0;
  let comparisons = 0;
  for (const page of work.outer.table.pages) {
    for (const row of page.rows) {
      const value = row[key.outer]!;
      if (value === null || !work.keepsOuter(row)) continue;
      outerRows += 1;
      comparisons += buckets[bucketFor(value, buckets.length)]!.length;
    }
  }
  work.stopped = { outerRows, comparisons };
}

/** Turns a key into a bucket number. Equal keys always get the same one. */
export function bucketFor(key: Exclude<Value, null>, bucketCount: number): number {
  let hash = 0x811c9dc5;
  // One character or number at a time (FNV-1a), then mix the high bits down,
  // because the bucket number uses only the low ones.
  const parts = typeof key === "number" ? [key] : Array.from(key, (c) => c.codePointAt(0)!);
  for (const part of parts) hash = Math.imul(hash ^ part, 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash ^= hash >>> 16;
  return (hash >>> 0) % bucketCount;
}
