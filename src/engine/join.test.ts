import { expect, test } from "vitest";
import { findIndexLookups } from "./access";
import { bindQuery } from "./binder";
import { executeQuery } from "./executor";
import { executeJoin } from "./join";
import { parseQuery } from "./parser";
import { QueryError } from "./queryError";
import { createSampleTables } from "./sampleData";
import { createTable, insertRow, type Table } from "./storage";

const people = createTable("people", [
  { name: "id", type: "integer" },
  { name: "name", type: "text" },
  { name: "town", type: "text" },
]);
for (const row of [[1, "Asha", "Pune"], [2, "Ben", null], [3, "Carla", "Goa"], [4, "Dev", "Pune"]]) {
  insertRow(people, row);
}
const towns = createTable("towns", [
  { name: "id", type: "integer" },
  { name: "town", type: "text" },
]);
for (const row of [[7, "Goa"], [8, "Pune"], [9, null]]) insertRow(towns, row);
const empty = createTable("empty", towns.columns);
const small = [people, towns, empty];
const sample = createSampleTables();

const bind = (sql: string, tables: readonly Table[] = small) => bindQuery(parseQuery(sql), tables);
const join = (sql: string, side?: "left" | "right", max?: number) =>
  executeJoin(bind(sql), side, max);
const JOIN = "FROM people p JOIN towns t ON p.town = t.town";

test("each pair that meets the condition becomes one row", () => {
  const result = join(`SELECT name, t.id AS town_id ${JOIN}`);
  expect(result.columns.map((column) => column.name)).toEqual(["name", "town_id"]);
  expect(result.rows).toEqual([["Asha", 8], ["Carla", 7], ["Dev", 8]]);
  expect(result).toMatchObject({ outerRowsKept: 4, comparisons: 12, stopped: null });
});

test("the inner table is scanned again for each outer row, but loaded once", () => {
  const { steps } = join(`SELECT name ${JOIN} WHERE p.id <= 2`);
  expect(steps).toEqual([
    { kind: "readOuterPage", page: 0 },
    { kind: "pickOuterRow", page: 0, slot: 0, kept: true },
    { kind: "readInnerPage", page: 0 },
    { kind: "compare", page: 0, slot: 0, matched: false },
    { kind: "compare", page: 0, slot: 1, matched: true },
    { kind: "returnRow", outer: { page: 0, slot: 0 }, inner: { page: 0, slot: 1 } },
    { kind: "compare", page: 0, slot: 2, matched: false },
    { kind: "pickOuterRow", page: 0, slot: 1, kept: true },
    { kind: "compare", page: 0, slot: 0, matched: false },
    { kind: "compare", page: 0, slot: 1, matched: false },
    { kind: "compare", page: 0, slot: 2, matched: false },
    { kind: "pickOuterRow", page: 0, slot: 2, kept: false },
    { kind: "pickOuterRow", page: 0, slot: 3, kept: false },
  ]);
});

test("swapping the loops gives the same rows and columns in another order", () => {
  const sql = `SELECT * ${JOIN}`;
  const [a, b] = [join(sql), join(sql, "right")];
  expect(b.rows).toEqual([
    [3, "Carla", "Goa", 7, "Goa"],
    [1, "Asha", "Pune", 8, "Pune"],
    [4, "Dev", "Pune", 8, "Pune"],
  ]);
  const sorted = (rows: readonly unknown[]) => rows.map((row) => JSON.stringify(row)).sort();
  expect(sorted(a.rows)).toEqual(sorted(b.rows));
  expect([b.outer.name, b.inner.name]).toEqual(["t", "p"]);
});

// A condition on one table saves work only if that table is the outer one.
test.each([
  ["p.id = 1", "left", 3],
  ["p.id = 1", "right", 12],
  ["t.id = 7", "left", 12],
  ["t.id = 7", "right", 4],
  ["p.id = 1 AND t.id = 7", "left", 3],
  ["p.id = 1 OR t.id = 7", "left", 12],
] as const)("WHERE %s with the %s table outside: %i comparisons", (where, side, comparisons) => {
  expect(join(`SELECT p.id ${JOIN} WHERE ${where}`, side).comparisons).toBe(comparisons);
});

test("other conditions, * for one table, and a table joined to itself", () => {
  expect(join("SELECT t.* FROM people p JOIN towns t ON p.id < 3 AND t.id > 8").rows).toEqual([[9, null], [9, null]]);
  expect(join("SELECT a.name, b.name FROM people a JOIN people b ON a.town = b.town AND a.id < b.id").rows).toEqual([["Asha", "Dev"]]);
  expect(join("SELECT p.id FROM people p JOIN empty e ON 1 = 1").rows).toEqual([]);
  expect(join("SELECT p.id FROM empty e JOIN people p ON 1 = 1").steps).toEqual([]);
});

test("ORDER BY and LIMIT work on joined rows, and LIMIT stops the loops", () => {
  const sorted = join(`SELECT name ${JOIN} ORDER BY t.id, name DESC LIMIT 2`);
  expect(sorted.rows).toEqual([["Carla"], ["Dev"]]);
  expect(sorted.comparisons).toBe(12);
  expect(join(`SELECT name ${JOIN} LIMIT 1`)).toMatchObject({ comparisons: 2, stopped: null });
});

test("a join that is too big stops, and says what it needed", () => {
  const part = join(`SELECT name ${JOIN}`, "left", 5);
  expect(part.rows).toEqual([["Asha"]]);
  expect(part).toMatchObject({ comparisons: 5, stopped: { outerRows: 4, comparisons: 12 } });
  // The first few rows of a sorted result are not known until the end.
  expect(join(`SELECT name ${JOIN} ORDER BY name`, "left", 5).rows).toEqual([]);
  // It does not start an outer row that it has no comparisons left for.
  expect(join(`SELECT name ${JOIN}`, "left", 6)).toMatchObject({ outerRowsKept: 2, comparisons: 6 });
  // Exactly enough is not too big.
  expect(join(`SELECT name ${JOIN}`, "left", 12).stopped).toBeNull();
});

test("the sample tables", () => {
  const run = (sql: string) => executeJoin(bind(sql, sample));
  const cities = run("SELECT c.name FROM cities c JOIN users u ON u.city = c.name");
  expect(cities).toMatchObject({ comparisons: 50_000, stopped: null });
  expect(cities.rows).toHaveLength(10_000);
  expect(cities.rows.flat()).not.toContain("Jaipur");

  const all = run("SELECT u.id FROM users u JOIN orders o ON o.user_id = u.id");
  expect(all.outerRowsKept).toBe(4);
  expect(all.stopped).toEqual({ outerRows: 10_000, comparisons: 500_000_000 });
});

test("joins do not use the single-table paths", () => {
  const query = bind("SELECT users.id FROM users JOIN orders ON 1 = 1 WHERE users.id = 1", sample);
  expect(findIndexLookups(query)).toEqual([]);
  expect(() => executeQuery(query)).toThrow("Use executeJoin");
  expect(() => executeJoin(bind("SELECT id FROM people"))).toThrow("no JOIN");
});

test.each([
  ["SELECT id FROM people JOIN towns ON 1 = 1", "Both tables have a column called id. Write people.id or towns.id", "id FROM"],
  ["SELECT x FROM people JOIN towns ON 1 = 1", "Neither table has a column called x", "x FROM"],
  ["SELECT towns.name FROM people JOIN towns ON 1 = 1", "towns has no column called name. Try: id, town", "towns.name"],
  ["SELECT z.id FROM people p JOIN towns ON 1 = 1", "Use p or towns instead of z here", "z.id"],
  ["SELECT name FROM people JOIN people ON 1 = 1", "Two tables are called people. Add another name after one, as in people b", "people ON"],
  ["SELECT name FROM people JOIN nope ON 1 = 1", "There is no table called nope. Try: people, towns, empty", "nope"],
  ["SELECT name FROM people p JOIN towns t ON name = t.id", "Cannot compare a text value with a number", "name = t.id"],
  ["SELECT name FROM people p JOIN towns t ON 1 = 1 JOIN empty e ON 1 = 1", "Only one JOIN can run for now", "empty e"],
])("error: %s", (sql, message, at) => {
  try {
    join(sql);
  } catch (error) {
    if (!(error instanceof QueryError)) throw error;
    expect(error.message).toBe(message);
    expect(sql.slice(error.position!).startsWith(at)).toBe(true);
    return;
  }
  throw new Error("Expected an error");
});
