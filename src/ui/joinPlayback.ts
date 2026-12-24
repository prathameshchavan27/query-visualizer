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
  /** Hash join: the bucket in use, and how many of its entries are filled in. */
  bucket: { id: number; entries: number } | null;
  /** The latest entry added or compared. */
  entry: number | null;
  /** The outcome of each entry compared so far. */
  entriesChecked: boolean[];
  bucketsFilled: Set<number>;
  rowsHashed: number;
  probing: boolean;
  /** Merge join: each side's place in its sorted list, once it has one. */
  place: { outer: number; inner: number } | null;
  sidesSorted: number;
  sortComparisons: number;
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
  let bucket: JoinPlayback["bucket"] = null;
  let entry: number | null = null;
  let entriesChecked: boolean[] = [];
  const bucketsFilled = new Set<number>();
  let rowsHashed = 0;
  let probing = false;
  let place: JoinPlayback["place"] = null;
  let sidesSorted = 0;
  let sortComparisons = 0;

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
      case "hashInnerRow":
        visit(inner, step.slot, step.place !== null);
        entry = step.place && step.place.entry;
        bucket = step.place && { id: step.place.bucket, entries: step.place.entry + 1 };
        if (step.place) {
          bucketsFilled.add(step.place.bucket);
          rowsHashed += 1;
        }
        break;
      case "startProbe":
        probing = true;
        bucket = null;
        entry = null;
        break;
      case "probeOuterRow":
        visit(outer, step.slot, step.bucket !== null);
        bucket = step.bucket === null ? null : { id: step.bucket, entries: Infinity };
        entry = null;
        entriesChecked = [];
        if (step.bucket !== null) outerRowsKept += 1;
        break;
      case "compareEntry":
        entry = step.entry;
        entriesChecked[step.entry] = step.matched;
        comparisons += 1;
        if (step.matched) matches += 1;
        break;
      case "sortSide":
        sidesSorted += 1;
        sortComparisons += step.comparisons;
        break;
      case "compareSorted":
        place = step;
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
    bucket,
    entry,
    entriesChecked,
    bucketsFilled,
    rowsHashed,
    probing,
    place,
    sidesSorted,
    sortComparisons,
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

/** The position just after the next row that is used, or the end. */
export function nextRow(steps: readonly JoinStep[], position: number): number {
  return after(steps, position, (step) => {
    switch (step.kind) {
      case "pickOuterRow": return step.kept;
      case "hashInnerRow": return step.place !== null;
      case "probeOuterRow": return step.bucket !== null;
      default: return ["startProbe", "sortSide", "sort"].includes(step.kind);
    }
  });
}

/** The position just after the next phase starts or a sort ends, or the end. */
export function nextPhase(steps: readonly JoinStep[], position: number): number {
  return after(steps, position, ({ kind }) => ["startProbe", "sortSide", "sort"].includes(kind));
}

function after(
  steps: readonly JoinStep[],
  position: number,
  isStop: (step: JoinStep) => boolean,
): number {
  const index = steps.findIndex((step, i) => i >= position && isStop(step));
  return index === -1 ? steps.length : index + 1;
}
