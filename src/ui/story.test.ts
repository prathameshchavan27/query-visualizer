import { expect, test } from "vitest";
import { bindQuery, parseQuery, planQuery, runPlan } from "../engine";
import { statisticsOf, tables } from "./database";
import { questions } from "./questions";
import type { Run } from "./run";
import { storyChoose, storyRead, storyResult, storyRun } from "./story";

function tell(sql: string, pick = 0) {
  const query = bindQuery(parseQuery(sql), tables);
  const options = planQuery(query, statisticsOf);
  const selected = options[pick]!;
  const planRun = runPlan(query, selected.plan);
  const base = { id: 1, sql, planId: "" };
  const run: Run =
    planRun.kind === "join"
      ? { ...base, kind: "join", result: planRun.result }
      : { ...base, kind: "single", table: query.table, result: planRun.result };
  return {
    read: storyRead(query),
    choose: storyChoose(query, options, selected),
    run: storyRun(run, query, selected.plan),
    result: storyResult(run),
  };
}

test.each(questions)("complete sentences: $label", ({ sql }) => {
  for (const text of Object.values(tell(sql))) {
    expect(text).toMatch(/^[A-Z].*\.$/);
    expect(text).not.toMatch(/undefined|NaN|Infinity|\bplan\b|\.\./);
  }
});

test("reading: conditions, sorting, LIMIT and short table names", () => {
  expect(tell("SELECT * FROM users").read).toBe("You are asking for every column from the users table, for every row.");
  expect(tell("SELECT name, age FROM users WHERE city = 'Goa' ORDER BY age DESC, name LIMIT 5").read).toBe(
    "You are asking for name and age from the users table, but only for rows where city = 'Goa'. Sort them by age, largest first, then by name. Stop after 5 rows.",
  );
  expect(tell("SELECT u.name FROM users u JOIN cities c ON c.name = u.city").read).toBe(
    "You are asking for u.name from users (called u) and cities (called c), matching rows where c.name = u.city.",
  );
});

test("choosing: the cheapest method, or another one", () => {
  const sql = "SELECT * FROM users WHERE id = 6250";
  expect(tell(sql).choose).toContain(
    "The database picks the index on id, which should be about 22 times cheaper than a full scan.",
  );
  expect(tell(sql, 1).choose).toContain("You chose a full scan. The database would pick the index on id");
});

test("running: LIMIT can end it early, but not if rows must be sorted", () => {
  const sql = "SELECT * FROM users WHERE city = 'Mumbai'";
  expect(tell(`${sql} LIMIT 1`).run).toContain("It can stop as soon as it has 1 row, because of LIMIT.");
  expect(tell(`${sql} ORDER BY age LIMIT 1`).run).not.toContain("LIMIT");
});

test("results: what was found and what it took", () => {
  expect(tell("SELECT * FROM users WHERE id = 6250").result).toBe(
    "Found 1 row by reading 3 pages: 2 of the index and 1 of the table. The whole table has 162 pages.",
  );
  expect(tell("SELECT * FROM users WHERE id = -1").result).toContain("Found 0 rows by reading");
  expect(tell("SELECT * FROM users LIMIT 3").result).toBe(
    "Stopped early, after 1 page of 162, because LIMIT asks for only 3 rows.",
  );
});
