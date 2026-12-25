// The sentences shown during a join, one per step.

import type { JoinResult, JoinSide, Value } from "../engine";
import { count, show } from "./describe";
import type { JoinPlayback } from "./joinPlayback";

const number = (n: number) => n.toLocaleString("en");

/** One steady sentence for while the steps go by quickly. */
export function describeJoinFast(now: JoinPlayback, { outer, inner, detail }: JoinResult): string {
  if (now.sorted) return "The matches are in order. Now they are returned.";
  const matches = `${now.matches === 1 ? "1 match" : `${number(now.matches)} matches`} so far.`;
  switch (detail.method) {
    case "nestedLoop":
      return `Comparing rows of ${outer.name} with every row of ${inner.name}. ${matches}`;
    case "hash":
      return now.probing
        ? `Looking up rows of ${outer.name} in the buckets. ${matches}`
        : `Putting rows of ${inner.name} into buckets. ${count(now.rowsHashed, "row")} so far.`;
    case "merge":
      return now.sidesSorted < 2
        ? `Reading and sorting ${now.sidesSorted === 0 ? outer.name : inner.name}.`
        : `Walking down both sorted lists. ${matches}`;
  }
}

export function describeJoin(now: JoinPlayback, { outer, inner, detail }: JoinResult): string {
  const step = now.current;
  if (!step) return "Ready to start.";
  switch (step.kind) {
    case "readOuterPage":
      return `Read page ${step.page} of ${outer.name}.`;
    case "readInnerPage":
      return detail.method === "nestedLoop"
        ? `Read page ${step.page} of ${inner.name}. It stays in memory, so it is read only once.`
        : `Read page ${step.page} of ${inner.name}.`;
    case "pickOuterRow":
      return step.kept
        ? `Take this row of ${outer.name}, and compare it with every row of ${inner.name}.`
        : `Skip this row of ${outer.name}. It fails a condition, so nothing in ${inner.name} can change that.`;
    case "compare":
      return step.matched
        ? `This row of ${inner.name} is a match.`
        : `This row of ${inner.name} is not a match.`;

    case "hashInnerRow": {
      if (!step.place || detail.method !== "hash") return `Skip this row of ${inner.name}, because it can never match.`;
      const { bucket, entry } = step.place;
      return `This row of ${inner.name} has ${show(detail.buckets[bucket]![entry]!.key)}, so it goes in bucket ${number(bucket)}.`;
    }
    case "startProbe":
      return detail.method === "hash"
        ? `The buckets are ready, and hold ${count(now.rowsHashed, "row")} of ${inner.name}. Now look up each row of ${outer.name}.`
        : "";
    case "probeOuterRow": {
      if (detail.method !== "hash" || step.bucket === null) {
        return `Skip this row of ${outer.name}, because it can never match.`;
      }
      const key = show(keyAt(outer, detail.keyNames.outer, step));
      const bucket = number(step.bucket);
      return detail.buckets[step.bucket]!.length === 0
        ? `This row of ${outer.name} has ${key}. Bucket ${bucket} is empty, so there is no match.`
        : `This row of ${outer.name} has ${key}, so any match must be in bucket ${bucket}.`;
    }
    case "compareEntry": {
      if (step.matched) return "The row in the bucket has the same value: a match.";
      const { page, slot } = now.outer;
      const sameKey =
        detail.method === "hash" && now.bucket !== null && page !== null && slot !== null &&
        detail.buckets[now.bucket.id]![step.entry]!.key === keyAt(outer, detail.keyNames.outer, { page, slot });
      return sameKey
        ? "The values are the same, but another condition fails."
        : "This row has a different value. It only shares the bucket.";
    }

    case "sortSide": {
      const side = step.side === "outer" ? outer : inner;
      const key = detail.method === "merge" ? detail.keyNames[step.side] : "";
      return `Sorted ${count(step.rowCount, "row")} of ${side.name} by ${key}. That took ${count(step.comparisons, "comparison")}.`;
    }
    case "compareSorted": {
      if (detail.method !== "merge") return "";
      const a = show(detail.sorted.outer[step.outer]!.key);
      const b = show(detail.sorted.inner[step.inner]!.key);
      if (step.order < 0) return `${a} comes before ${b}, so move down the list of ${outer.name}.`;
      if (step.order > 0) return `${a} comes after ${b}, so move down the list of ${inner.name}.`;
      return step.matched
        ? `Both lists are at ${a}: a match. The next row of ${inner.name} may match too.`
        : `Both lists are at ${a}, but another condition fails.`;
    }

    case "sort":
      return `Put the ${count(step.rowCount, "matching pair")} in order.`;
    case "returnRow":
      return `Joined the two rows and added them to the result. That makes ${number(now.rowsReturned)}.`;
  }
}

function keyAt({ table }: JoinSide, column: string, at: { page: number; slot: number }): Value {
  return table.pages[at.page]!.rows[at.slot]![table.columns.findIndex(({ name }) => name === column)]!;
}

/** What the whole join did. */
export function describeJoinEnd(result: JoinResult): string {
  const { outer, inner, outerRowsKept, comparisons, stopped, rows, steps, detail } = result;
  const nested = detail.method === "nestedLoop";

  if (stopped) {
    const needed = count(stopped.comparisons, "comparison");
    const full = nested
      ? `Comparing ${count(stopped.outerRows, "row")} of ${outer.name} with ${count(inner.table.rowCount, "row")} of ${inner.name} takes ${needed}.`
      : `The full join takes at least ${needed}, because so many rows share the same value.`;
    const text = `Stopped after ${count(comparisons, "comparison")}, because this would take too long. ${full}`;
    return rows.length > 0 ? `${text} The rows shown are only the start.` : text;
  }

  const found = `Found ${count(rows.length, "row")}`;
  if (nested) {
    return comparisons < outerRowsKept * inner.table.rowCount
      ? `${found} after ${count(comparisons, "comparison")}, then stopped early because of LIMIT.`
      : `${found} by comparing ${count(outerRowsKept, "row")} of ${outer.name} with ${count(inner.table.rowCount, "row")} of ${inner.name}. That is ${count(comparisons, "comparison")}.`;
  }

  const loop = result.complete
    ? `A nested loop needs ${number(result.nestedLoopComparisons)}.`
    : "It stopped early because of LIMIT.";
  if (detail.method === "hash") {
    return `${found} with ${count(comparisons, "comparison")}, because each row looked in only one bucket. ${loop}`;
  }
  const sorting = steps.reduce(
    (sum, step) => sum + (step.kind === "sortSide" ? step.comparisons : 0),
    0,
  );
  return `${found} with ${count(sorting, "comparison")} to sort the tables, and ${number(comparisons)} to walk down them. ${loop}`;
}
