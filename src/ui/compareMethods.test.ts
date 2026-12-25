import { expect, test } from "vitest";
import { bindQuery, executeQuery, findIndexLookups, parseQuery, planQuery, runPlan } from "../engine";
import { compareMethods, describeComparison } from "./compareMethods";
import { statisticsOf, tables } from "./database";
import { ideasFor } from "./ideas";
import { planId } from "./planNames";
import { questions } from "./questions";
import type { Run } from "./run";

function finish(sql: string, pick?: string) {
  const query = bindQuery(parseQuery(sql), tables);
  const options = planQuery(query, statisticsOf);
  const selected = options.find(({ plan }) => planId(plan) === pick) ?? options[0]!;
  const done = runPlan(query, selected.plan);
  const base = { id: 1, sql, planId: planId(selected.plan) };
  const run: Run =
    done.kind === "join" ? { ...base, ...done } : { ...base, kind: "single", table: query.table, result: done.result };
  const [mine, other] = compareMethods(query, options, selected, run);
  return {
    mine: mine!,
    other,
    text: other ? describeComparison(mine!, other) : null,
    ideas: ideasFor(query, options, selected, run).map(({ text }) => text),
  };
}

test.each(questions)("a sentence for: $label", ({ sql }) => {
  const { text } = finish(sql);
  expect(text).toMatch(/^[A-Z].*\.$/);
  expect(text).not.toMatch(/NaN|Infinity|undefined|null/);
});

test("both methods get real numbers, whichever one was run", () => {
  const sql = "SELECT * FROM users WHERE id = 6250";
  const index = finish(sql);
  expect(index.mine).toMatchObject({ pages: 3, rows: 1 });
  expect(index.other).toMatchObject({ pages: 162, rows: 10_000, cost: 262 });
  expect(index.text).toBe("A full scan costs about 22 times as much as the index on id.");
  const scan = finish(sql, "full scan");
  expect([scan.other, scan.mine]).toEqual([index.mine, index.other]);
  expect(scan.text).toBe(index.text);
});

test("a race compares its two sides", () => {
  const sql = "SELECT * FROM orders WHERE user_id = 42";
  const query = bindQuery(parseQuery(sql), tables);
  const options = planQuery(query, statisticsOf);
  const run: Run = {
    id: 1, sql, kind: "race", table: query.table,
    indexRun: executeQuery(query, findIndexLookups(query)[0]), scanRun: executeQuery(query),
  };
  expect(compareMethods(query, options, options[0]!, run).map(({ pages }) => pages)).toEqual([11, 501]);
  expect(ideasFor(query, options, options[0]!, run)).toEqual([]);
});

test("runs that are too big, or that do nothing", () => {
  const join = "SELECT o.id FROM users u JOIN orders o ON o.user_id = u.id";
  expect(finish(join, "nestedLoop left").text).toMatch(/^A hash join can finish this, at a cost of/);
  // A scan that needs no rows reads nothing, but the index is still searched.
  expect(finish("SELECT * FROM users WHERE id = 1 LIMIT 0").text).toBe("The index on id costs more than a full scan.");
  expect(finish("SELECT * FROM users").text).toBeNull();
});

test("ideas: the other method, a race, or an index that is missing", () => {
  expect(finish("SELECT * FROM users WHERE id = 6250").ideas).toEqual([
    "Watch a full scan do it",
    "Race the index against a full scan",
  ]);
  expect(finish("SELECT * FROM users WHERE age = 30").ideas).toEqual([
    "Add an index on age, and see if the database picks it",
  ]);
  expect(finish("SELECT * FROM users WHERE age > 30").ideas).toEqual([]);
});
