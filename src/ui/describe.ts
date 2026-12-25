// The sentences shown during a run, one per step.

import { columnsIn, formatKey, type BoundQuery, type QueryResult, type Step, type Table, type Value } from "../engine";
import type { Playback } from "./playback";

export const count = (n: number, noun: string) =>
  `${n.toLocaleString("en")} ${noun}${n === 1 ? "" : "s"}`;

/** Above this many steps per second, a sentence for each one cannot be read. */
export const READABLE_RATE = 3;

/** One steady sentence for while the steps go by quickly. */
export function describeFast(now: Playback, { table }: BoundQuery): string {
  if (now.sorted) return "The rows are in order. Now they are returned.";
  if (now.current?.kind === "readIndexPage" || now.page === null) return "Searching the index.";
  const matches = now.rowsFound === 1 ? "1 row matches" : `${now.rowsFound.toLocaleString("en")} rows match`;
  return `Reading page ${now.page} of ${table.name}. ${matches} so far.`;
}

export function describe(now: Playback, result: QueryResult, query: BoundQuery): string {
  const step = now.current;
  const { table } = query;
  if (!step) return "Ready to start.";
  switch (step.kind) {
    case "readIndexPage":
      return describeIndexPage(step, result, now.rowsChecked > 0);
    case "readPage":
      return `Read page ${step.page} of ${table.name}. It holds ${count(table.pages[step.page]!.rows.length, "row")}.`;
    case "checkRow": {
      if (!query.where) return "Every row is wanted, so keep this one.";
      const row = table.pages[step.page]!.rows[step.slot]!;
      const values = [...new Set(columnsIn(query.where))].map(
        (i) => `${table.columns[i]!.name} is ${show(row[i]!)}`,
      );
      const outcome = step.matched ? "a match, so keep it" : "not a match, so skip it";
      return values.length === 0 ? `This row is ${outcome}.` : `In this row, ${values.join(" and ")}: ${outcome}.`;
    }
    case "sort":
      return `Put the ${count(step.rowCount, "matching row")} in order. This had to wait until the end, because the last row found could belong at the top.`;
    case "returnRow":
      return `Added this row to the result. That makes ${now.rowsReturned.toLocaleString("en")}.`;
  }
}

/** A value inside a sentence. */
export function show(value: Value): string {
  if (value === null) return "NULL (no value)";
  return value === "" ? "empty text" : String(value);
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
  const start = id === index.root ? "Start at the top of the index" : `Read index page ${id}`;

  if (page.kind === "inner") {
    const next = `so go down to index page ${page.children[entry!]}`;
    return entry! < page.keys.length
      ? `${start}. The part up to ${formatKey(page.keys[entry!]!)} covers ${key}, ${next}.`
      : `${start}. ${key} comes after everything listed here, ${next}.`;
  }
  if (foundSome) {
    return entry === null
      ? `${start}. There are no more entries for ${key}.`
      : `${start}. It has more entries for ${key}.`;
  }
  if (entry === null) return `${start}. ${key} is not here, so it is not in the table at all.`;
  if (!oneAtMost) {
    return `${start}. The entries for ${key} start here, and each one says where a row is.`;
  }
  return `${start}. Here is ${key}, and it says the row is on table page ${page.rowIds[entry]!.page}.`;
}

/** The last sentence under the animation, when the last result row is shown. */
export function describeEnd(now: Playback, result: QueryResult, table: Table): string {
  const highlighted = !now.lastReturned
    ? "No rows were returned."
    : now.rowsReturned === 1
      ? "The highlighted row is the result."
      : "The highlighted row is the last result.";
  return `${describeWork(result, table)} ${highlighted}`;
}

/** What the whole run did. */
export function describeWork(result: QueryResult, table: Table): string {
  const { lookup, steps, rows, indexPagesRead, pagesRead, rowsChecked } = result;
  const found = steps.filter((step) => step.kind === "checkRow" && step.matched).length;
  const kept = rows.length < found ? ` LIMIT kept only the first ${rows.length.toLocaleString("en")}.` : "";
  const all = count(table.pages.length, "page");

  if (lookup) {
    const total = indexPagesRead + pagesRead;
    const read = `Found ${count(found, "row")} by reading ${count(total, "page")}: ${indexPagesRead.toLocaleString("en")} of the index and ${pagesRead.toLocaleString("en")} of the table.${kept}`;
    return total < table.pages.length
      ? `${read} The whole table has ${all}.`
      : `${read} The whole table has only ${all}, so the index did not help.`;
  }
  return rowsChecked < table.rowCount
    ? `Stopped early, after ${count(pagesRead, "page")} of ${table.pages.length.toLocaleString("en")}, because LIMIT asks for only ${count(rows.length, "row")}.`
    : `Found ${count(found, "row")} by reading the whole table: ${all} and ${count(table.rowCount, "row")}.${kept}`;
}
