// A race between two runs of the same query. Both read one page per tick,
// because reading pages is the main cost in a database.

import type { QueryResult, Step, Table } from "../engine";

/**
 * Where a run has got to after each page read. Entry `n` is the position just
 * before page `n + 1` is read, so it includes the work done on page `n`.
 */
export function pageStops(steps: readonly Step[]): number[] {
  const stops: number[] = [];
  steps.forEach((step, i) => {
    if (step.kind === "readPage" || step.kind === "readIndexPage") stops.push(i);
  });
  stops.push(steps.length);
  return stops;
}

/** Who won and why. */
export function verdict(indexRun: QueryResult, scanRun: QueryResult, table: Table): string {
  const { indexPagesRead: indexPages, pagesRead: tablePages } = indexRun;
  const scanPages = scanRun.pagesRead;
  const total = indexPages + tablePages;
  if (total < scanPages) {
    const times = scanPages / total;
    const ratio = times >= 2 ? `${Math.floor(times)} times fewer pages` : "fewer pages";
    return `The index wins, with ${ratio}. It led straight to the few table pages that hold a match.`;
  }
  if (total === scanPages) return "A tie: both read the same number of pages.";
  return scanPages < table.pages.length
    ? `The full scan wins. It found enough rows early and stopped, while the index had ${indexPages} pages of its own to read.`
    : `The full scan wins. The matches are spread over ${tablePages} of ${table.pages.length} table pages, so the index saved little and added ${indexPages} pages of its own.`;
}
