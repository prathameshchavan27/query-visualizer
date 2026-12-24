// The sentences shown during a join, one per step.

import type { JoinResult } from "../engine";
import type { JoinPlayback } from "./joinPlayback";
import { count } from "./describe";

export function describeJoin(now: JoinPlayback, { outer, inner }: JoinResult): string {
  const step = now.current;
  if (!step) return "Ready to start.";
  switch (step.kind) {
    case "readOuterPage":
      return `Loaded page ${step.page} of ${outer.name}, the outer table.`;
    case "pickOuterRow": {
      const row = `row ${step.slot + 1} on page ${step.page} of ${outer.name}`;
      return step.kept
        ? `Took ${row}. Now compare it with every row of ${inner.name}.`
        : `Skipped ${row}: it fails a condition, so there is no need to look at ${inner.name}.`;
    }
    case "readInnerPage":
      return `Loaded page ${step.page} of ${inner.name}. It stays in memory for the next outer rows.`;
    case "compare":
      return `Compared with row ${step.slot + 1} on page ${step.page} of ${inner.name}: ${step.matched ? "a match" : "no match"}.`;
    case "sort":
      return `Sorted ${count(step.rowCount, "matching pair")}, using ${count(step.comparisons, "comparison")}.`;
    case "returnRow":
      return `Joined the two rows and returned result row ${now.rowsReturned.toLocaleString("en")}.`;
  }
}

export function describeJoinEnd(result: JoinResult): string {
  const { inner, outerRowsKept, comparisons, stopped, rows } = result;
  if (stopped) {
    const limit = `Stopped after ${count(comparisons, "comparison")}. The full join needs ${stopped.outerRows.toLocaleString("en")} outer rows × ${inner.table.rowCount.toLocaleString("en")} inner rows = ${count(stopped.comparisons, "comparison")}.`;
    return rows.length > 0 ? `${limit} The result below is only the start.` : limit;
  }
  const work = `${count(outerRowsKept, "outer row")} × ${count(inner.table.rowCount, "inner row")} = ${count(outerRowsKept * inner.table.rowCount, "comparison")}`;
  return comparisons < outerRowsKept * inner.table.rowCount
    ? `Finished early after ${count(comparisons, "comparison")}, because LIMIT was reached.`
    : `Finished: ${work}.`;
}
