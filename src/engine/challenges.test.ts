import { expect, test } from "vitest";
import { bindQuery } from "./binder";
import { createIndex } from "./btree";
import { challenges, judge, measureBaseline, type Verdict } from "./challenges";
import { parseQuery } from "./parser";
import { planQuery, runPlan } from "./planner";
import { createSampleTables } from "./sampleData";
import { collectStatistics } from "./statistics";
import type { Table } from "./storage";

const tables = createSampleTables();
const statistics = new Map(tables.map((table) => [table, collectStatistics(table)]));
const statisticsOf = (table: Table) => statistics.get(table)!;
const byId = (id: string) => challenges.find((challenge) => challenge.id === id)!;
const baselines = new Map(
  challenges.map((challenge) => [challenge.id, measureBaseline(challenge, tables, statisticsOf)]),
);

/** Tries every plan, since the user may pick any of them. Cheapest first. */
function attempt(id: string, sql = byId(id).sql, indexes: [string, ...string[]][] = []): Verdict[] {
  const added = indexes.map(([name, ...columns]) => {
    const table = tables.find((t) => t.name === name)!;
    return [table, createIndex(table, columns, false)] as const;
  });
  try {
    const query = bindQuery(parseQuery(sql), tables);
    return planQuery(query, statisticsOf).map(({ plan }) =>
      judge(byId(id), baselines.get(id)!, {
        sql, run: runPlan(query, plan), indexesAdded: added.length,
      }),
    );
  } finally {
    for (const [table, index] of added) table.indexes.splice(table.indexes.indexOf(index), 1);
  }
}

test.each(challenges)("$name cannot be solved without changing anything", ({ id, goal }) => {
  expect(baselines.get(id)!.cost).toBeGreaterThan(goal * 3);
  expect(baselines.get(id)!.rows.length).toBeGreaterThan(0);
  for (const { kind } of attempt(id)) expect(["tooSlow", "stopped"]).toContain(kind);
});

const USER_42 = "SELECT id, amount FROM orders WHERE user_id = 42";

test.each<[string, string | undefined, [string, ...string[]][]]>([
  ["login", undefined, [["users", "email"]]],
  ["which-column", undefined, [["orders", "amount"]]],
  ["which-column", undefined, [["orders", "status", "amount"]]],
  ["two-conditions", undefined, [["users", "city", "name"]]],
  ["two-conditions", undefined, [["users", "name", "city"]]],
  ["extra-join", USER_42, []],
  ["repeated-condition", `${USER_42} AND (status = 'delivered' OR status = 'shipped')`, []],
])("%s is solved by the right fix: %s %j", (id, sql, indexes) => {
  expect(attempt(id, sql, indexes)[0]!.kind).toBe("solved");
});

test.each<[string, [string, ...string[]]]>([
  ["login", ["users", "name"]],
  ["which-column", ["orders", "status"]],
  ["two-conditions", ["users", "name"]],
])("%s is not solved by an index on %j", (id, index) => {
  for (const { kind } of attempt(id, undefined, [index])) expect(kind).toBe("tooSlow");
});

test("an answer must follow the rules and return the same rows", () => {
  const kind = (...args: Parameters<typeof attempt>) => attempt(...args)[0]!.kind;
  expect(kind("login", "SELECT id, name FROM users WHERE id = 7421")).toBe("queryChanged");
  expect(kind("login", undefined, [["users", "email"], ["users", "age"]])).toBe("tooManyIndexes");
  expect(kind("extra-join", USER_42, [["orders", "amount"]])).toBe("tooManyIndexes");
  expect(kind("extra-join", `${USER_42} LIMIT 1`)).toBe("wrongRows");
  expect(kind("extra-join", "SELECT id, amount FROM orders WHERE user_id = 43")).toBe("wrongRows");
  expect(kind("extra-join", "SELECT amount, id FROM orders WHERE user_id = 42")).toBe("wrongRows");
  expect(kind("extra-join", `${USER_42} ORDER BY amount`)).toBe("solved");
});

test("spacing and a final semicolon do not count as a change", () => {
  const sql = `  ${byId("login").sql.replaceAll("\n", "   ")} ;\n`;
  expect(attempt("login", sql, [["users", "email"]])[0]!.kind).toBe("solved");
});
