import { expect, test } from "vitest";
import {
  bindQuery,
  createSampleTables,
  executeQuery,
  findIndexLookups,
  parseQuery,
  type Step,
} from "../engine";
import { nextPagePosition, playbackAt } from "./playback";

const readPage = (page: number): Step => ({ kind: "readPage", table: "t", page });
const checkRow = (page: number, slot: number, matched: boolean): Step => ({
  kind: "checkRow",
  page,
  slot,
  matched,
});
const steps = [
  readPage(0),
  checkRow(0, 0, false),
  checkRow(0, 1, true),
  readPage(1),
  checkRow(1, 0, false),
];

test("nothing has happened at the start", () => {
  expect(playbackAt(steps, 0)).toMatchObject({
    current: null,
    page: null,
    checked: [],
    rowsChecked: 0,
    rowsFound: 0,
  });
});

test("matches add up while a page is scanned", () => {
  const playback = playbackAt(steps, 3);
  expect(playback).toMatchObject({ page: 0, checked: [false, true], rowsChecked: 2, rowsFound: 1 });
  expect(playback.current).toBe(steps[2]);
  expect([...playback.pagesWithMatches]).toEqual([0]);
});

test("a new page clears the checked rows but keeps the totals", () => {
  const playback = playbackAt(steps, 4);
  expect(playback).toMatchObject({ page: 1, checked: [], rowsChecked: 2, rowsFound: 1 });
  expect([...playback.pagesRead]).toEqual([0, 1]);
});

test("after a sort, the last returned row is shown with its whole page", () => {
  const run: Step[] = [
    readPage(0),
    checkRow(0, 0, true),
    checkRow(0, 1, false),
    readPage(1),
    checkRow(1, 0, true),
    { kind: "sort", rowCount: 2, comparisons: 1 },
    { kind: "returnRow", page: 0, slot: 0 },
  ];
  expect(playbackAt(run, 5)).toMatchObject({ rowsFound: 2, sorted: false, lastReturned: null });
  expect(playbackAt(run, 7)).toMatchObject({
    rowsFound: 2,
    rowsReturned: 1,
    sorted: true,
    lastReturned: { page: 0, slot: 0, checked: [true, false] },
  });
  expect(nextPagePosition(run, 4)).toBe(6);
});

test("next page stops right after the page is read", () => {
  expect(nextPagePosition(steps, 0)).toBe(1);
  expect(nextPagePosition(steps, 1)).toBe(4);
  expect(nextPagePosition(steps, 4)).toBe(steps.length);
});

test("the final totals agree with the engine", () => {
  const query = parseQuery("SELECT id FROM users WHERE city = 'Goa'");
  const result = executeQuery(bindQuery(query, createSampleTables()));
  const end = playbackAt(result.steps, result.steps.length);
  expect(end.pagesRead.size).toBe(result.pagesRead);
  expect(end.rowsChecked).toBe(result.rowsChecked);
  expect(end.rowsReturned).toBe(result.rows.length);
});

test("an index search is followed down to the row", () => {
  const query = bindQuery(parseQuery("SELECT name FROM users WHERE id = 6250"), createSampleTables());
  const { steps } = executeQuery(query, findIndexLookups(query)[0]);
  expect(steps.map((step) => step.kind)).toEqual([
    "readIndexPage", "readIndexPage", "readPage", "checkRow", "returnRow",
  ]);

  const atLeaf = playbackAt(steps, 2);
  expect(atLeaf.indexPagesRead.size).toBe(2);
  expect(atLeaf).toMatchObject({ indexPage: steps[1], page: null });
  expect(nextPagePosition(steps, 0)).toBe(1);
  expect(playbackAt(steps, steps.length)).toMatchObject({ page: 100, rowsReturned: 1 });
});

test("returning to a page in memory shows its earlier checks", () => {
  const run = [readPage(0), checkRow(0, 5, true), readPage(1), checkRow(1, 0, true), checkRow(0, 2, false)];
  const playback = playbackAt(run, run.length);
  expect(playback).toMatchObject({ page: 0, slot: 2, rowsChecked: 3 });
  expect([playback.checked[2], playback.checked[5]]).toEqual([false, true]);
});
