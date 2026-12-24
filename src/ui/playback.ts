// Works out what to show at any point in a recorded run. The picture depends
// only on the steps and the position, so jumping backwards is as easy as
// playing forwards.

import type { Step } from "../engine";

/** A row in its page, with the outcome of each row checked on that page. */
export interface ScannedRow {
  page: number;
  slot: number;
  checked: readonly boolean[];
}

export interface Playback {
  /** The step that just happened, or null before the first one. */
  current: Step | null;
  /** The page in memory now. */
  page: number | null;
  /** Rows checked so far on that page. True means the row matched. */
  checked: boolean[];
  pagesRead: ReadonlySet<number>;
  pagesWithMatches: ReadonlySet<number>;
  rowsChecked: number;
  rowsFound: number;
  lastMatch: ScannedRow | null;
}

/** `position` is how many steps have been played. */
export function playbackAt(steps: readonly Step[], position: number): Playback {
  const pagesRead = new Set<number>();
  const pagesWithMatches = new Set<number>();
  let page: number | null = null;
  let checked: boolean[] = [];
  let rowsChecked = 0;
  let rowsFound = 0;
  let lastMatch: ScannedRow | null = null;

  for (let i = 0; i < position; i++) {
    const step = steps[i]!;
    if (step.kind === "readPage") {
      page = step.page;
      checked = [];
      pagesRead.add(step.page);
    } else {
      checked[step.slot] = step.matched;
      rowsChecked += 1;
      if (step.matched) {
        rowsFound += 1;
        pagesWithMatches.add(step.page);
        // Shares the page's array, so it also gets the checks that follow.
        lastMatch = { page: step.page, slot: step.slot, checked };
      }
    }
  }

  return {
    current: steps[position - 1] ?? null,
    page,
    checked,
    pagesRead,
    pagesWithMatches,
    rowsChecked,
    rowsFound,
    lastMatch,
  };
}

/** The position just after the next page is read, or the end if none is left. */
export function nextPagePosition(steps: readonly Step[], position: number): number {
  const index = steps.findIndex((step, i) => i >= position && step.kind === "readPage");
  return index === -1 ? steps.length : index + 1;
}
