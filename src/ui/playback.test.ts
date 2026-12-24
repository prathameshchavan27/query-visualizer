import { expect, test } from "vitest";
import { bindQuery, createSampleTables, executeQuery, parseQuery, type Step } from "../engine";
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

test("the last match is remembered with its whole page", () => {
  const run = [readPage(0), checkRow(0, 0, true), checkRow(0, 1, false), ...steps.slice(3)];
  expect(playbackAt(run, 1).lastMatch).toBeNull();
  expect(playbackAt(run, run.length).lastMatch).toEqual({
    page: 0,
    slot: 0,
    checked: [true, false],
  });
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
  expect(end.rowsFound).toBe(result.rows.length);
});
