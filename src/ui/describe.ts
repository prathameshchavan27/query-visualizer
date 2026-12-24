// The sentences shown during a run, one per step.

import { formatKey, type QueryResult, type Step, type Table } from "../engine";
import type { Playback } from "./playback";

export const count = (n: number, noun: string) =>
  `${n.toLocaleString("en")} ${noun}${n === 1 ? "" : "s"}`;

export function describe(now: Playback, result: QueryResult): string {
  const step = now.current;
  if (!step) return "Ready to start.";
  switch (step.kind) {
    case "readIndexPage":
      return describeIndexPage(step, result, now.rowsChecked > 0);
    case "readPage":
      return `Loaded table page ${step.page} into memory.`;
    case "checkRow": {
      const outcome = step.matched ? "it matches, so keep it" : "no match, so skip it";
      return `Checked row ${step.slot + 1} on page ${step.page}: ${outcome}.`;
    }
    case "sort":
      return `Sorted ${count(step.rowCount, "matching row")}, using ${count(step.comparisons, "comparison")}. Only now can the first row be returned.`;
    case "returnRow":
      return `Returned result row ${now.rowsReturned.toLocaleString("en")}.`;
  }
}

function describeIndexPage(
  { page: id, entry }: Extract<Step, { kind: "readIndexPage" }>,
  { lookup }: QueryResult,
  foundSome: boolean,
): string {
  const { index } = lookup!;
  const key = formatKey(lookup!.key);
  const oneAtMost = index.unique && lookup!.key.length === index.columns.length;
  const page = index.pages[id]!;
  const where = id === index.root ? "the root" : `index page ${id}`;

  if (page.kind === "inner") {
    const next = `so go to index page ${page.children[entry!]}`;
    return entry! < page.keys.length
      ? `Read ${where}: ${key} falls under "up to ${formatKey(page.keys[entry!]!)}", ${next}.`
      : `Read ${where}: ${key} is larger than every key here, ${next}.`;
  }
  if (foundSome) {
    return entry === null
      ? `Read ${where}: no more entries for ${key}.`
      : `Read ${where}: more entries for ${key}.`;
  }
  if (entry === null) return `Read ${where}: ${key} is not here, so it is not in the table.`;
  if (!oneAtMost) {
    return `Read ${where}: the entries for ${key} start here. Each one points to a row.`;
  }
  const row = page.rowIds[entry]!;
  return `Read ${where}: ${key} is row ${row.slot + 1} on table page ${row.page}.`;
}

export function describeEnd(now: Playback, result: QueryResult, table: Table): string {
  const { lastReturned, rowsReturned } = now;
  const place = lastReturned
    ? `${rowsReturned === 1 ? "The result" : "The last result"} is row ${lastReturned.slot + 1} on page ${lastReturned.page}.`
    : "No rows were returned.";
  return `${describeWork(result, table)} ${place}`;
}

function describeWork(result: QueryResult, table: Table): string {
  if (result.lookup) {
    const read = `${count(result.indexPagesRead, "index page")} and ${count(result.pagesRead, "table page")}`;
    return result.indexPagesRead + result.pagesRead < table.pages.length
      ? `Finished: read ${read}, instead of all ${count(table.pages.length, "table page")}.`
      : `Finished: read ${read}. A full scan reads ${count(table.pages.length, "page")} at most, so the index did not help.`;
  }
  return result.rowsChecked < table.rowCount
    ? "Finished early: LIMIT was reached, so the other rows were never checked."
    : "Finished: every page has been read.";
}
