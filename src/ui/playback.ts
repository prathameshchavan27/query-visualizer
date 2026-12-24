// Works out what to show at any point in a recorded run. The picture depends
// only on the steps and the position, so jumping backwards is as easy as
// playing forwards.

import type { RowId, Step } from "../engine";

/** A row in its page, with the outcome of each row checked on that page. */
export interface ScannedRow {
  page: number;
  slot: number;
  checked: readonly boolean[];
}

export interface Playback {
  /** The step that just happened, or null before the first one. */
  current: Step | null;
  /** Index pages read so far, from the root down. */
  indexPagesRead: ReadonlySet<number>;
  /** The latest index page, and the entry followed or matched on it. */
  indexPage: { page: number; entry: number | null } | null;
  /** The table page in memory now. */
  page: number | null;
  /** Rows checked so far on that page. True means the row matched. */
  checked: boolean[];
  /** The row checked most recently on that page. */
  slot: number | null;
  pagesRead: ReadonlySet<number>;
  pagesWithMatches: ReadonlySet<number>;
  rowsChecked: number;
  rowsFound: number;
  rowsReturned: number;
  lastReturned: ScannedRow | null;
  /** The scan is over and its rows have been put in order. */
  sorted: boolean;
}

/** `position` is how many steps have been played. */
export function playbackAt(steps: readonly Step[], position: number): Playback {
  const indexPagesRead = new Set<number>();
  let indexPage: Playback["indexPage"] = null;
  const pagesRead = new Set<number>();
  const pagesWithMatches = new Set<number>();
  let page: number | null = null;
  let checked: boolean[] = [];
  let slot: number | null = null;
  let rowsChecked = 0;
  let rowsFound = 0;
  let rowsReturned = 0;
  let lastReturned: RowId | null = null;
  let sorted = false;
  const checkedByPage = new Map<number, boolean[]>();

  for (let i = 0; i < position; i++) {
    const step = steps[i]!;
    if (step.kind === "readIndexPage") {
      indexPagesRead.add(step.page);
      indexPage = step;
    } else if (step.kind === "readPage") {
      page = step.page;
      checked = [];
      slot = null;
      checkedByPage.set(page, checked);
      pagesRead.add(step.page);
    } else if (step.kind === "checkRow") {
      if (step.page !== page) {
        // Back to a page that is still in memory.
        page = step.page;
        checked = checkedByPage.get(page)!;
      }
      checked[step.slot] = step.matched;
      slot = step.slot;
      rowsChecked += 1;
      if (step.matched) {
        rowsFound += 1;
        pagesWithMatches.add(step.page);
      }
    } else if (step.kind === "sort") {
      sorted = true;
    } else {
      rowsReturned += 1;
      lastReturned = step;
    }
  }

  return {
    current: steps[position - 1] ?? null,
    indexPagesRead,
    indexPage,
    page,
    checked,
    slot,
    pagesRead,
    pagesWithMatches,
    rowsChecked,
    rowsFound,
    rowsReturned,
    lastReturned: lastReturned && {
      page: lastReturned.page,
      slot: lastReturned.slot,
      checked: checkedByPage.get(lastReturned.page)!,
    },
    sorted,
  };
}

/** The position just after the next page read or sort, or the end. */
export function nextPagePosition(steps: readonly Step[], position: number): number {
  const index = steps.findIndex(
    (step, i) => i >= position && ["readIndexPage", "readPage", "sort"].includes(step.kind),
  );
  return index === -1 ? steps.length : index + 1;
}

/** How to colour a table page's square. */
export function tablePageClass(now: Playback, finished: boolean) {
  const reading = !finished && !now.sorted && now.current?.kind !== "readIndexPage";
  return (page: number) => {
    if (reading && page === now.page) return "current";
    if (now.pagesWithMatches.has(page)) return "matched";
    return now.pagesRead.has(page) ? "read" : undefined;
  };
}

/** How to colour an index page's square. */
export function indexPageClass(now: Playback, finished: boolean) {
  const reading = !finished && now.current?.kind === "readIndexPage";
  return (page: number) => {
    if (reading && page === now.indexPage?.page) return "current";
    return now.indexPagesRead.has(page) ? "matched" : undefined;
  };
}
