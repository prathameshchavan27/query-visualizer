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
  const pages = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "page" : "pages"}`;
  if (total < scanPages) {
    return `The index wins: it read ${pages(total)}, and the full scan read ${scanPages.toLocaleString("en")}. The index led straight to the pages with a match.`;
  }
  if (total === scanPages) return `A tie: both read ${pages(total)}.`;
  if (scanPages < table.pages.length) {
    return `The full scan wins: it found enough rows after ${pages(scanPages)} and stopped. The index had to read ${pages(indexPages)} of its own first.`;
  }
  const spread = tablePages === table.pages.length ? `all ${pages(tablePages)}` : `${tablePages} of the ${pages(table.pages.length)}`;
  return `The full scan wins. The matching rows are spread over ${spread}, so the index had to read those as well as ${pages(indexPages)} of its own.`;
}
