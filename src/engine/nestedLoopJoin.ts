import { isFull, type FoundPair, type JoinWork } from "./joinWork";

/**
 * For each row of the outer table, looks at every row of the inner one. It
 * works for any condition, but the number of comparisons is one row count
 * times the other.
 */
export function* nestedLoopJoin(work: JoinWork): Generator<FoundPair> {
  const { outer, inner, steps } = work;
  const innerInMemory = new Set<number>();

  for (const outerPage of outer.table.pages) {
    steps.push({ kind: "readOuterPage", page: outerPage.id });
    for (const [outerSlot, outerRow] of outerPage.rows.entries()) {
      const kept = work.keepsOuter(outerRow);
      if (kept && isFull(work) && inner.table.rowCount > 0) return stop(work);
      steps.push({ kind: "pickOuterRow", page: outerPage.id, slot: outerSlot, kept });
      if (!kept) continue;
      work.outerRowsKept += 1;

      for (const innerPage of inner.table.pages) {
        if (!innerInMemory.has(innerPage.id)) {
          innerInMemory.add(innerPage.id);
          steps.push({ kind: "readInnerPage", page: innerPage.id });
        }
        for (const [slot, innerRow] of innerPage.rows.entries()) {
          if (isFull(work)) return stop(work);
          work.comparisons += 1;
          const row = work.join(outerRow, innerRow);
          steps.push({ kind: "compare", page: innerPage.id, slot, matched: row !== null });
          if (row) {
            yield {
              outer: { page: outerPage.id, slot: outerSlot },
              inner: { page: innerPage.id, slot },
              row,
            };
          }
        }
      }
    }
  }
}

function stop(work: JoinWork): void {
  let outerRows = 0;
  for (const page of work.outer.table.pages) {
    outerRows += page.rows.filter(work.keepsOuter).length;
  }
  work.stopped = { outerRows, comparisons: outerRows * work.inner.table.rowCount };
}
