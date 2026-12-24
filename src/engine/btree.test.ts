import { expect, test } from "vitest";
import { findIndexLookup } from "./access";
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
  return { rowIds: [...searchIndex(index, key, steps)], steps };
}

/** The slow, obviously correct way to find rows. */
function rowIdsByHand(table: Table, key: Value) {
  return table.pages.flatMap((page) =>
    page.rows.flatMap((row, slot) => (row[0] === key ? [{ page: page.id, slot }] : [])),
  );
}

function run(sql: string) {
  const query = bindQuery(parseQuery(sql), tables);
  const lookup = findIndexLookup(query);
  return { lookup, withIndex: executeQuery(query, lookup), fullScan: executeQuery(query) };
}

test("a two-level tree covers 10,000 ids", () => {
  const levels = indexLevels(usersId);
  expect(levels.map((level) => level.length)).toEqual([1, 40]);

  const leaves = levels[1]!.map((id) => usersId.pages[id]!);
  expect(leaves.flatMap((leaf) => leaf.keys)).toEqual(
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
  const index = createIndex(table, "v", false);
  for (const key of [-1, 0, 1, 2, 3, 4, 5, 6, 7]) {
    expect(search(index, key).rowIds).toEqual(rowIdsByHand(table, key));
  }
});

test("a large text index has three levels and finds every key", () => {
  const names = Array.from({ length: 3000 }, (_, i) => `${(i * 7919) % 3000}-${"x".repeat(200)}`);
  const table = tableOf(names, "text");
  const index = createIndex(table, "v", true);
  expect(indexLevels(index)).toHaveLength(3);
  for (const name of names) {
    expect(search(index, name).rowIds).toEqual(rowIdsByHand(table, name));
  }
});

test("empty tables and NULL keys can be indexed", () => {
  expect(search(createIndex(tableOf([]), "v", true), 1).rowIds).toEqual([]);
  const index = createIndex(tableOf([null, 2, null]), "v", true);
  expect(search(index, 2).rowIds).toEqual([{ page: 0, slot: 1 }]);
});

test("a unique index rejects repeated values", () => {
  expect(() => createIndex(tableOf([1, 2, 1]), "v", true)).toThrow("1 appears twice");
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
  expect(lookup?.key).toBe(key);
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
