// The sentences shown during a run, one per step.

import type { QueryResult, Step, Table } from "../engine";
import type { Playback } from "./playback";

const count = (n: number, noun: string) =>
  `${n.toLocaleString("en")} ${noun}${n === 1 ? "" : "s"}`;

export function describe(now: Playback, result: QueryResult): string {
  const step = now.current;
  if (!step) return "Ready to start.";
  switch (step.kind) {
    case "readIndexPage":
      return describeIndexPage(step, result);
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
): string {
  const { index, key } = lookup!;
  const page = index.pages[id]!;
  const where = id === index.root ? "the root" : `index page ${id}`;

  if (page.kind === "inner") {
    const next = `so go to index page ${page.children[entry!]}`;
    return entry! < page.keys.length
      ? `Read ${where}: ${key} is no larger than ${page.keys[entry!]}, ${next}.`
      : `Read ${where}: ${key} is larger than every key here, ${next}.`;
  }
  if (entry === null) return `Read ${where}: ${key} is not here, so it is not in the table.`;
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
    return `Finished: read ${read}, instead of all ${count(table.pages.length, "table page")}.`;
  }
  return result.rowsChecked < table.rowCount
    ? "Finished early: LIMIT was reached, so the other rows were never checked."
    : "Finished: every page has been read.";
}
