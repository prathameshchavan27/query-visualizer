import { expect, test } from "vitest";
import {
  bindQuery,
  createSampleTables,
  executeQuery,
  findIndexLookups,
  parseQuery,
} from "../engine";
import { playbackAt } from "./playback";
import { pageStops, verdict } from "./race";

const tables = createSampleTables();

function race(sql: string) {
  const query = bindQuery(parseQuery(sql), tables);
  return {
    table: query.table,
    index: executeQuery(query, findIndexLookups(query)[0]),
    scan: executeQuery(query),
  };
}

test.each([
  "SELECT * FROM users WHERE id = 6250",
  "SELECT * FROM users WHERE city = 'Goa' ORDER BY age LIMIT 5",
  "SELECT * FROM users WHERE city = 'Mumbai' LIMIT 1",
])("after n ticks, each side has read n pages: %s", (sql) => {
  const { index, scan } = race(sql);
  for (const result of [index, scan]) {
    const stops = pageStops(result.steps);
    expect(stops).toHaveLength(result.indexPagesRead + result.pagesRead + 1);
    expect(stops.at(-1)).toBe(result.steps.length);
    stops.forEach((position, ticks) => {
      const reads = result.steps
        .slice(0, position)
        .filter((step) => step.kind === "readPage" || step.kind === "readIndexPage");
      expect(reads).toHaveLength(ticks);
    });
  }
  const end = playbackAt(index.steps, pageStops(index.steps).at(-1)!);
  expect(end.rowsReturned).toBe(scan.rows.length);
});

test("a query that reads nothing has a single stop", () => {
  expect(pageStops([])).toEqual([0]);
});

test.each([
  ["SELECT * FROM users WHERE id = 6250", "The index wins: it read 3 pages, and the full scan read 162"],
  ["SELECT * FROM orders WHERE user_id = 42", "The index wins: it read 11 pages, and the full scan read 501"],
  ["SELECT * FROM users WHERE city = 'Mumbai'", "The full scan wins. The matching rows are spread over all 162 pages"],
  ["SELECT * FROM users WHERE city = 'Mumbai' LIMIT 1", "The full scan wins: it found enough rows after 1 page"],
])("verdict for %s", (sql, expected) => {
  const { index, scan, table } = race(sql);
  expect(verdict(index, scan, table)).toContain(expected);
});

test("verdict for close results", () => {
  const { index, scan, table } = race("SELECT * FROM users WHERE id = 1");
  const against = (scanPages: number) => verdict(index, { ...scan, pagesRead: scanPages }, table);
  expect(against(4)).toContain("The index wins: it read 3 pages, and the full scan read 4"); // The index reads 3.
  expect(against(3)).toContain("A tie");
});
