import { expect, test } from "vitest";
import { bindQuery, createSampleTables, findIndexLookups, parseQuery } from "../engine";
import { raceWork } from "./Workspace";
import { OWN_QUERY, questions } from "./questions";

const tables = createSampleTables();

test.each(questions)("$label", ({ sql, race }) => {
  const query = bindQuery(parseQuery(sql), tables);
  if (race) expect(findIndexLookups(query)).not.toEqual([]);
});

test("the welcome plays a question that can race", () => {
  expect(raceWork(questions[1]!.sql).lastRun).toMatchObject({
    kind: "race",
    indexRun: { indexPagesRead: 2, pagesRead: 1 },
    scanRun: { pagesRead: 162 },
  });
});

test("the menu can tell the questions apart from each other and from an own query", () => {
  bindQuery(parseQuery(OWN_QUERY), tables);
  const all = [OWN_QUERY, ...questions.map(({ sql }) => sql)];
  expect(new Set(all).size).toBe(all.length);
});
