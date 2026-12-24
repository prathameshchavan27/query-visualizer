import { expect, test } from "vitest";
import { findIndexInWrongOrder, findIndexLookups } from "./access";
import { bindQuery } from "./binder";
import { createIndex, indexLevels, searchIndex, type Index } from "./btree";
import { executeQuery, type Step } from "./executor";
import { parseQuery } from "./parser";
import { createSampleTables } from "./sampleData";
import { createTable, insertRow, type Table } from "./storage";
import type { Value } from "./values";

const tables = createSampleTables();
const users = tables[0]!;
const usersId = users.indexes[0]!;

function tableOf(values: Value[], type: "integer" | "text" = "integer"): Table {
  const table = createTable("t", [{ name: "v", type }]);
  for (const value of values) insertRow(table, [value]);
  return table;
}

function search(index: Index, key: Value) {
  const steps: Step[] = [];
  return { rowIds: [...searchIndex(index, [key], steps)], steps };
}

/** The slow, obviously correct way to find rows. */
function rowIdsByHand(table: Table, key: Value) {
  return table.pages.flatMap((page) =>
    page.rows.flatMap((row, slot) => (row[0] === key ? [{ page: page.id, slot }] : [])),
  );
}

function run(sql: string) {
  const query = bindQuery(parseQuery(sql), tables);
  const lookup = findIndexLookups(query)[0] ?? null;
  return { lookup, withIndex: executeQuery(query, lookup), fullScan: executeQuery(query) };
}

test("a two-level tree covers 10,000 ids", () => {
  const levels = indexLevels(usersId);
  expect(levels.map((level) => level.length)).toEqual([1, 40]);

  const leaves = levels[1]!.map((id) => usersId.pages[id]!);
  expect(leaves.flatMap((leaf) => leaf.keys.flat())).toEqual(
    Array.from({ length: 10_000 }, (_, i) => i + 1),
  );
});

test("every id is found with one page read per level", () => {
  for (let id = 1; id <= 10_000; id++) {
    const { rowIds, steps } = search(usersId, id);
    expect(rowIds).toHaveLength(1);
    expect(users.pages[rowIds[0]!.page]!.rows[rowIds[0]!.slot]![0]).toBe(id);
    expect(steps).toHaveLength(2);
  }
});

test.each([0, -5, 10_001, 6250.5])("a missing id (%d) is ruled out by the index alone", (id) => {
  const { rowIds, steps } = search(usersId, id);
  expect(rowIds).toEqual([]);
  expect(steps.at(-1)).toMatchObject({ entry: null });
  expect(steps).toHaveLength(2);
});

test("repeated keys are all found, even across several leaves", () => {
  // 3 fills several leaves, and the values are not inserted in order.
  const table = tableOf(Array.from({ length: 4000 }, (_, i) => (i % 4 === 0 ? i % 7 : 3)));
  const index = createIndex(table, ["v"], false);
  for (const key of [-1, 0, 1, 2, 3, 4, 5, 6, 7]) {
    expect(search(index, key).rowIds).toEqual(rowIdsByHand(table, key));
  }
});

test("a large text index has three levels and finds every key", () => {
  const names = Array.from({ length: 3000 }, (_, i) => `${(i * 7919) % 3000}-${"x".repeat(200)}`);
  const table = tableOf(names, "text");
  const index = createIndex(table, ["v"], true);
  expect(indexLevels(index)).toHaveLength(3);
  for (const name of names) {
    expect(search(index, name).rowIds).toEqual(rowIdsByHand(table, name));
  }
});

test("empty tables and NULL keys can be indexed", () => {
  expect(search(createIndex(tableOf([]), ["v"], true), 1).rowIds).toEqual([]);
  const index = createIndex(tableOf([null, 2, null]), ["v"], true);
  expect(search(index, 2).rowIds).toEqual([{ page: 0, slot: 1 }]);
});

test("a unique index rejects repeated values", () => {
  expect(() => createIndex(tableOf([1, 2, 1]), ["v"], true)).toThrow("1 appears twice");
});

test.each([
  ["SELECT * FROM users WHERE id = 6250", 6250],
  ["SELECT * FROM users WHERE 6250 = id", 6250],
  ["SELECT * FROM users WHERE city = 'Delhi' AND (age > 20 AND id = 6250)", 6250],
  ["SELECT * FROM users WHERE id = 1 AND id = 2", 1],
  ["SELECT * FROM users WHERE id = 99999", 99999],
  ["SELECT status FROM orders WHERE id = 5 ORDER BY amount LIMIT 1", 5],
])("uses the index: %s", (sql, key) => {
  const { lookup, withIndex, fullScan } = run(sql);
  expect(lookup?.key).toEqual([key]);
  expect(withIndex.rows).toEqual(fullScan.rows);
  expect(withIndex.indexPagesRead).toBe(2);
  expect(withIndex.pagesRead).toBeLessThanOrEqual(1);
});

// [query, index pages, table pages, table pages in a full scan]
test.each([
  ["SELECT * FROM orders WHERE user_id = 42", 2, 9, 501],
  ["SELECT * FROM users WHERE city = 'Goa'", 5, 161, 162],
  ["SELECT * FROM users WHERE city = 'Mumbai'", 15, 162, 162],
])("index against full scan: %s", (sql, indexPages, tablePages, scanPages) => {
  const { withIndex, fullScan } = run(sql);
  expect(withIndex.rows).toEqual(fullScan.rows);
  expect([withIndex.indexPagesRead, withIndex.pagesRead, fullScan.pagesRead]).toEqual([
    indexPages, tablePages, scanPages,
  ]);
});

test.each([
  "SELECT * FROM users",
  "SELECT * FROM users WHERE age = 30",
  "SELECT * FROM users WHERE id > 5",
  "SELECT * FROM users WHERE id = age",
  "SELECT * FROM users WHERE id = NULL",
  "SELECT * FROM users WHERE id = 1 OR city = 'Goa'",
  "SELECT * FROM users WHERE NOT id = 1",
])("cannot use the index: %s", (sql) => {
  expect(run(sql).lookup).toBeNull();
});

// Composite indexes: more than one column.

const visits = createTable("visits", [
  { name: "city", type: "text" },
  { name: "age", type: "integer" },
  { name: "day", type: "integer" },
]);
for (let i = 0; i < 3000; i++) {
  const n = (i * 7919) % 3000;
  insertRow(visits, [["Goa", "Pune", null][n % 3]!, n % 11, n % 50 === 0 ? null : n % 7]);
}
const byCityAgeDay = createIndex(visits, ["city", "age", "day"], false);

test.each([
  [["Goa"]],
  [["Goa", 4]],
  [["Pune", 10, 6]],
  [["Pune", 10, null]],
  [[null, 3]],
  [["Delhi"]],
  [["Goa", 99]],
])("a composite index finds rows by its first columns: %j", (key) => {
  const byHand = visits.pages.flatMap((page) =>
    page.rows.flatMap((row, slot) =>
      key.every((value, i) => row[i] === value) ? [{ page: page.id, slot }] : [],
    ),
  );
  const found = [...searchIndex(byCityAgeDay, key, [])];
  const inOrder = (rowIds: typeof found) =>
    [...rowIds].sort((a, b) => a.page - b.page || a.slot - b.slot);
  expect(inOrder(found)).toEqual(byHand);
});

function indexesFor(where: string, table = visits) {
  const query = bindQuery(parseQuery(`SELECT * FROM ${table.name} WHERE ${where}`), [table]);
  const lookups = findIndexLookups(query);
  for (const lookup of lookups) {
    const sorted = (rows: readonly unknown[]) => rows.map((row) => JSON.stringify(row)).sort();
    expect(sorted(executeQuery(query, lookup).rows)).toEqual(sorted(executeQuery(query).rows));
  }
  return { lookups: lookups.map(({ index, key }) => [index.name, key]), query };
}

test.each([
  ["city = 'Goa'", ["Goa"]],
  ["age = 4 AND city = 'Goa'", ["Goa", 4]],
  ["day = 2 AND city = 'Goa' AND age = 4", ["Goa", 4, 2]],
  ["city = 'Goa' AND day = 2", ["Goa"]],
  ["city = 'Goa' AND age > 4", ["Goa"]],
])("WHERE %s searches a (city, age, day) index for %j", (where, key) => {
  expect(indexesFor(where).lookups).toEqual([["visits(city, age, day)", key]]);
});

test.each(["age = 4", "age = 4 AND day = 2"])("WHERE %s skips the first column", (where) => {
  const { lookups, query } = indexesFor(where);
  expect(lookups).toEqual([]);
  expect(findIndexInWrongOrder(query)).toBe(byCityAgeDay);
});

test("the best index comes first: unique, then most columns used", () => {
  const people = createSampleTables()[0]!;
  createIndex(people, ["city", "age"], false);
  const names = (where: string) => indexesFor(where, people).lookups.map(([name]) => name);
  expect(names("city = 'Goa' AND age = 30")).toEqual(["users(city, age)", "users.city"]);
  expect(names("city = 'Goa'")).toEqual(["users.city", "users(city, age)"]);
  expect(names("age = 30 AND city = 'Goa' AND id = 7")[0]).toBe("users.id");
});

test("a composite unique index allows repeats in one column, but not in all", () => {
  const pairs = createTable("pairs", [{ name: "a", type: "integer" }, { name: "b", type: "integer" }]);
  for (const row of [[1, 1], [1, 2], [2, 1], [1, null], [1, null]]) insertRow(pairs, row);
  const index = createIndex(pairs, ["a", "b"], true);
  expect([...searchIndex(index, [1], [])]).toHaveLength(4);
  expect([...searchIndex(index, [1, 2], [])]).toHaveLength(1);
  expect(() => insertRow(pairs, [1, 2])).toThrow("pairs(a, b) must be unique, and 1, 2 is already there");
});

test("unusable indexes are rejected", () => {
  expect(() => createIndex(visits, [], false)).toThrow("at least one column");
  expect(() => createIndex(visits, ["age", "age"], false)).toThrow("only once");
  expect(() => createIndex(visits, ["city", "age", "day"], false)).toThrow("already an index");
  expect(() => createIndex(visits, ["nope"], false)).toThrow("no column called nope");
});

test("a table page is read once, even when the index returns to it", () => {
  const query = bindQuery(parseQuery("SELECT * FROM visits WHERE city = 'Goa'"), [visits]);
  const result = executeQuery(query, findIndexLookups(query)[0]);
  const reads = result.steps.flatMap((step) => (step.kind === "readPage" ? [step.page] : []));
  expect(new Set(reads).size).toBe(reads.length);
  expect(result.rows).toHaveLength(1000);
});
