// The sentences shown during a join, one per step.

import type { JoinResult } from "../engine";
import type { JoinPlayback } from "./joinPlayback";
import { count } from "./describe";

const number = (n: number) => n.toLocaleString("en");

export function describeJoin(now: JoinPlayback, { outer, inner, detail }: JoinResult): string {
  const step = now.current;
  if (!step) return "Ready to start.";
  switch (step.kind) {
    case "readOuterPage":
      return `Loaded page ${step.page} of ${outer.name}.`;
    case "readInnerPage":
      return detail.method === "nestedLoop"
        ? `Loaded page ${step.page} of ${inner.name}. It stays in memory for the next outer rows.`
        : `Loaded page ${step.page} of ${inner.name}.`;
    case "pickOuterRow": {
      const row = `row ${step.slot + 1} on page ${step.page} of ${outer.name}`;
      return step.kept
        ? `Took ${row}. Now compare it with every row of ${inner.name}.`
        : `Skipped ${row}: it fails a condition, so there is no need to look at ${inner.name}.`;
    }
    case "compare":
      return `Compared with row ${step.slot + 1} on page ${step.page} of ${inner.name}: ${step.matched ? "a match" : "no match"}.`;

    case "hashInnerRow": {
      if (!step.place) return `Skipped row ${step.slot + 1} of ${inner.name}: it can never match.`;
      const { key, bucket } = keyIn(detail, step.place.bucket, step.place.entry);
      return `Hashed ${key}: it belongs in bucket ${bucket}.`;
    }
    case "startProbe":
      return detail.method === "hash"
        ? `The hash table is ready: ${count(now.rowsHashed, "row")} of ${inner.name} are in ${number(detail.buckets.length)} buckets. Now look up each row of ${outer.name}.`
        : "";
    case "probeOuterRow": {
      if (detail.method !== "hash" || step.bucket === null) {
        return `Skipped row ${step.slot + 1} of ${outer.name}: it can never match.`;
      }
      const entries = detail.buckets[step.bucket]!.length;
      const look = `Hashed the key of row ${step.slot + 1} of ${outer.name}: look in bucket ${number(step.bucket)}`;
      return entries === 0
        ? `${look}. It is empty, so there is no match.`
        : `${look}, which holds ${count(entries, "row")}.`;
    }
    case "compareEntry":
      return step.matched
        ? `Compared with entry ${step.entry + 1} in the bucket: a match.`
        : `Compared with entry ${step.entry + 1} in the bucket: no match. It only shares the bucket.`;

    case "sortSide": {
      const side = step.side === "outer" ? outer : inner;
      return `Sorted ${count(step.rowCount, "row")} of ${side.name} by key, using ${count(step.comparisons, "comparison")}.`;
    }
    case "compareSorted": {
      if (detail.method !== "merge") return "";
      const a = detail.sorted.outer[step.outer]!.key;
      const b = detail.sorted.inner[step.inner]!.key;
      if (step.order < 0) return `${a} comes before ${b}, so move down ${outer.name}.`;
      if (step.order > 0) return `${a} comes after ${b}, so move down ${inner.name}.`;
      return step.matched
        ? `Both keys are ${a}: a match. Check the next row of ${inner.name} too.`
        : `Both keys are ${a}, but another condition fails.`;
    }

    case "sort":
      return `Sorted ${count(step.rowCount, "matching pair")}, using ${count(step.comparisons, "comparison")}.`;
    case "returnRow":
      return `Joined the two rows and returned result row ${number(now.rowsReturned)}.`;
  }
}

function keyIn(detail: JoinResult["detail"], bucket: number, entry: number) {
  const key = detail.method === "hash" ? detail.buckets[bucket]![entry]!.key : null;
  return { key, bucket: number(bucket) };
}

export function describeJoinEnd(result: JoinResult): string {
  const { inner, outerRowsKept, comparisons, stopped, rows, steps, detail } = result;
  const nested = detail.method === "nestedLoop";

  if (stopped) {
    const needed = count(stopped.comparisons, "comparison");
    const full = nested
      ? `The full join needs ${number(stopped.outerRows)} outer rows × ${number(inner.table.rowCount)} inner rows = ${needed}.`
      : `The full join needs at least ${needed}, because so many rows share the same key.`;
    const text = `Stopped after ${count(comparisons, "comparison")}. ${full}`;
    return rows.length > 0 ? `${text} The result below is only the start.` : text;
  }

  if (nested) {
    const all = outerRowsKept * inner.table.rowCount;
    return comparisons < all
      ? `Finished early after ${count(comparisons, "comparison")}, because LIMIT was reached.`
      : `Finished: ${count(outerRowsKept, "outer row")} × ${count(inner.table.rowCount, "inner row")} = ${count(all, "comparison")}.`;
  }

  const loop = result.complete
    ? `A nested loop needs ${number(result.nestedLoopComparisons)}.`
    : "It ended early, because LIMIT was reached.";
  if (detail.method === "hash") {
    return `Finished: read no page more than once, with ${count(comparisons, "comparison")}. ${loop}`;
  }
  const sorting = steps.reduce(
    (sum, step) => sum + (step.kind === "sortSide" ? step.comparisons : 0),
    0,
  );
  return `Finished: ${count(sorting, "comparison")} to sort, then ${number(comparisons)} to merge. ${loop}`;
}
