// Works out what to show at any point in a recorded join.

import type { JoinStep, RowId } from "../engine";

/** One table's side of the picture. */
export interface LoopSide {
  /** The page and row the loop is on now. */
  page: number | null;
  slot: number | null;
  /** The outcome of each row visited so far on that page. */
  checked: boolean[];
  /** Pages visited. The inner loop starts again for every outer row. */
  visited: Set<number>;
  /** Pages with a match, or for the outer loop, with a row that was used. */
  matched: Set<number>;
}

export interface JoinPlayback {
  current: JoinStep | null;
  outer: LoopSide;
  inner: LoopSide;
  outerRowsKept: number;
  comparisons: number;
  matches: number;
  rowsReturned: number;
  lastReturned: { outer: RowId; inner: RowId } | null;
  sorted: boolean;
}

const newSide = (): LoopSide => ({
  page: null,
  slot: null,
  checked: [],
  visited: new Set(),
  matched: new Set(),
});

/** `position` is how many steps have been played. */
export function joinPlaybackAt(steps: readonly JoinStep[], position: number): JoinPlayback {
  const outer = newSide();
  let inner = newSide();
  let outerRowsKept = 0;
  let comparisons = 0;
  let matches = 0;
  let rowsReturned = 0;
  let lastReturned: JoinPlayback["lastReturned"] = null;
  let sorted = false;

  for (let i = 0; i < position; i++) {
    const step = steps[i]!;
    switch (step.kind) {
      case "readOuterPage":
        moveTo(outer, step.page);
        break;
      case "pickOuterRow":
        visit(outer, step.slot, step.kept);
        if (step.kept) {
          outerRowsKept += 1;
          inner = newSide();
        }
        break;
      case "readInnerPage":
        moveTo(inner, step.page);
        break;
      case "compare":
        if (step.page !== inner.page) moveTo(inner, step.page);
        visit(inner, step.slot, step.matched);
        comparisons += 1;
        if (step.matched) matches += 1;
        break;
      case "sort":
        sorted = true;
        break;
      case "returnRow":
        rowsReturned += 1;
        lastReturned = step;
    }
  }

  return {
    current: steps[position - 1] ?? null,
    outer,
    inner,
    outerRowsKept,
    comparisons,
    matches,
    rowsReturned,
    lastReturned,
    sorted,
  };
}

function moveTo(side: LoopSide, page: number): void {
  side.page = page;
  side.slot = null;
  side.checked = [];
  side.visited.add(page);
}

function visit(side: LoopSide, slot: number, matched: boolean): void {
  side.slot = slot;
  side.checked[slot] = matched;
  if (matched) side.matched.add(side.page!);
}

/** The position just after the next outer row that is used, or the end. */
export function nextOuterRow(steps: readonly JoinStep[], position: number): number {
  const index = steps.findIndex(
    (step, i) =>
      i >= position && (step.kind === "sort" || (step.kind === "pickOuterRow" && step.kept)),
  );
  return index === -1 ? steps.length : index + 1;
}
