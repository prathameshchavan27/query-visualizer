import { expect, test } from "vitest";
import { bindQuery } from "./binder";
import { estimateRows } from "./estimate";
import { executeQuery } from "./executor";
import { executeJoin } from "./join";
import { parseQuery } from "./parser";
import { createSampleTables } from "./sampleData";
import { collectStatistics } from "./statistics";
import { createTable, insertRow, type Table } from "./storage";

const tables = createSampleTables();
const statistics = new Map(tables.map((table) => [table, collectStatistics(table)]));
const [users, orders] = tables.map((table) => statistics.get(table)!);
const column = (table: typeof users, name: string) =>
  table!.columns.find((c) => c.column.name === name)!;

const bind = (sql: string) => bindQuery(parseQuery(sql), tables);
const estimate = (sql: string) => estimateRows(bind(sql), (table) => statistics.get(table)!);
const usersWhere = (where: string) => {
  const sql = `SELECT id FROM users WHERE ${where}`;
  return [estimate(sql).matching, executeQuery(bind(sql)).rows.length] as const;
};

test("a unique column has no common values, and even ranges", () => {
  expect(column(users, "id")).toMatchObject({
    nullCount: 0, distinctCount: 10_000, min: 1, max: 10_000, common: [],
    rest: { rowCount: 10_000, distinctCount: 10_000 },
  });
  const { bounds } = column(users, "id").rest;
  expect(bounds).toHaveLength(11);
  bounds.forEach((bound, i) => expect(Math.abs(Number(bound) - i * 1000)).toBeLessThanOrEqual(1));
});

test("a column with few different values keeps an exact count of each", () => {
  const city = column(users, "city");
  expect(city.common.map(({ value }) => value)).toEqual(["Mumbai", "Delhi", "Pune", "Goa"]);
  expect(city.common.reduce((sum, { rowCount }) => sum + rowCount, 0)).toBe(10_000);
  expect(city.rest).toEqual({ rowCount: 0, distinctCount: 0, bounds: [] });
  expect(column(orders, "status").common[0]!.value).toBe("delivered");
});

test("NULLs are counted apart, and an empty table has no values", () => {
  const table = createTable("t", [{ name: "a", type: "integer" }]);
  expect(collectStatistics(table)).toMatchObject({ rowCount: 0, columns: [{ distinctCount: 0, min: null, max: null }] });
  for (const value of [3, null, 1, null, 3]) insertRow(table, [value]);
  expect(collectStatistics(table).columns[0]).toMatchObject({
    nullCount: 2, distinctCount: 2, min: 1, max: 3,
    common: [{ value: 3, rowCount: 2 }, { value: 1, rowCount: 1 }],
  });
});

// Exact, because the statistics hold the answer.
test.each([
  "city = 'Pune'", "city != 'Pune'", "city = 'Jaipur'", "id = 42", "id = 20000", "id < 0",
  "city > 'Goa'", "NOT city = 'Goa'", "city IS NULL", "city IS NOT NULL", "city = NULL",
  "city = 'Goa' OR city = 'Goa' AND 1 = 2", "id = id", "1 = 1", "1 = 2", "'Pune' = city",
])("WHERE %s is estimated exactly", (where) => {
  const [guess, actual] = usersWhere(where);
  expect(guess).toBeCloseTo(actual, 5);
});

// Close, because values are assumed to be spread evenly and to be unrelated.
test.each([
  "age = 30", "age > 30", "age <= 30", "30 < age", "age > 20 AND age < 30", "age < 20 OR age > 70",
  "id > 5000 AND id <= 5100", "id >= 9990", "name = 'Hana Petrov'", "name < 'Goran'",
  "city = 'Pune' AND name = 'Hana Petrov'", "city = 'Goa' AND age >= 50", "NOT (city = 'Goa' OR age > 40)",
  "age > 20 AND age > 60 AND 65 > age",
])("WHERE %s is estimated closely", (where) => {
  const [guess, actual] = usersWhere(where);
  const allowed = Math.max(12, actual * 0.25);
  expect(Math.abs(guess - actual), `${guess} for ${actual}`).toBeLessThanOrEqual(allowed);
});

test("limits that contradict each other keep nothing", () => {
  expect(estimate("SELECT id FROM users WHERE id > 900 AND id < 100").matching).toBe(0);
});

test("the parts show how the estimate was made", () => {
  const { candidates, parts, matching } = estimate(
    "SELECT id FROM users WHERE city = 'Pune' AND age > 20 AND age < 30",
  );
  expect(parts.map(({ conditions }) => conditions.length)).toEqual([1, 2]);
  expect(candidates * parts[0]!.share * parts[1]!.share).toBeCloseTo(matching);
});

test("LIMIT caps the rows returned, not the rows that match", () => {
  expect(estimate("SELECT id FROM users LIMIT 5")).toMatchObject({ matching: 10_000, returned: 5, parts: [] });
  expect(estimate("SELECT id FROM users WHERE id = 3 LIMIT 5").returned).toBeCloseTo(1);
});

test.each([
  ["users JOIN orders ON orders.user_id = users.id", 50_000],
  ["cities JOIN users ON users.city = cities.name", 10_000],
  ["users JOIN orders ON orders.user_id = users.id WHERE users.id = 42", 9],
])("a join on a key is estimated closely: %s", (from, actual) => {
  const sql = `SELECT users.id FROM ${from}`;
  expect(executeJoin(bind(sql), { method: "hash" }).rows).toHaveLength(actual);
  const { matching } = estimate(sql);
  expect(Math.abs(matching - actual)).toBeLessThanOrEqual(actual * 0.5);
});

test("a join guesses badly when one key is far more common than another", () => {
  const users = (city: string) =>
    `SELECT users.id FROM cities JOIN users ON users.city = cities.name WHERE cities.name = '${city}'`;
  // It knows only that there are five cities, so each gets a fifth.
  expect(estimate(users("Mumbai")).matching).toBeCloseTo(2000);
  expect(estimate(users("Jaipur")).matching).toBeCloseTo(2000);
  expect(executeJoin(bind(users("Mumbai")), { method: "hash" }).rows).toHaveLength(3964);
  expect(executeJoin(bind(users("Jaipur")), { method: "hash" }).rows).toHaveLength(0);
});

// Whatever the condition, an estimate must be possible.
test("random conditions always give a share between 0 and 1", () => {
  let seed = 5;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const table: Table = createTable("t", [
    { name: "x", type: "integer" }, { name: "y", type: "integer" }, { name: "s", type: "text" },
  ]);
  for (let i = 0; i < 300; i++) {
    insertRow(table, [random(5) ? random(40) : null, random(9), random(5) ? "abcdefghijklmnop"[random(16)]! : null]);
  }
  const stats = collectStatistics(table);
  const operator = () => ["=", "!=", "<", "<=", ">", ">="][random(6)];
  const condition = (depth: number): string => {
    switch (random(depth > 0 ? 7 : 4)) {
      case 0: return `x ${operator()} ${random(50) - 5}`;
      case 1: return `s ${operator()} '${"abcxyz"[random(6)]}'`;
      case 2: return `x IS ${random(2) ? "NOT " : ""}NULL`;
      case 3: return `y ${operator()} x`;
      case 4: return `NOT (${condition(depth - 1)})`;
      case 5: return `(${condition(depth - 1)} AND ${condition(depth - 1)})`;
      default: return `(${condition(depth - 1)} OR ${condition(depth - 1)})`;
    }
  };
  for (let i = 0; i < 1000; i++) {
    const where = condition(3);
    const query = bindQuery(parseQuery(`SELECT x FROM t WHERE ${where}`), [table]);
    const { matching, parts } = estimateRows(query, () => stats);
    for (const { share } of [...parts, { share: matching / 300 }]) {
      expect(share >= 0 && share <= 1, `${where}: ${share}`).toBe(true);
    }
  }
});
