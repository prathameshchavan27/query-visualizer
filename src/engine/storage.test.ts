import { expect, test } from "vitest";
import { createSampleTables, ORDER_COUNT, USER_COUNT } from "./sampleData";
import { createTable, insertRow } from "./storage";
import { PAGE_BYTES, rowBytes } from "./values";

const notes = () => createTable("notes", [{ name: "body", type: "text" }]);
const text = (bytes: number) => ["x".repeat(bytes - rowBytes([""]))];

test("a page fills exactly, then the next row starts a new page", () => {
  const table = notes();
  expect(insertRow(table, text(PAGE_BYTES / 2))).toEqual({ page: 0, slot: 0 });
  expect(insertRow(table, text(PAGE_BYTES / 2))).toEqual({ page: 0, slot: 1 });
  expect(table.pages[0]!.usedBytes).toBe(PAGE_BYTES);
  expect(insertRow(table, ["a"])).toEqual({ page: 1, slot: 0 });
});

test("a row larger than a page is rejected without changing the table", () => {
  const table = notes();
  expect(() => insertRow(table, text(PAGE_BYTES + 1))).toThrow("page holds");
  expect(table).toEqual(notes());
});

test("rows must match the table's columns", () => {
  const table = createTable("t", [{ name: "id", type: "integer" }]);
  expect(() => insertRow(table, [])).toThrow("1 columns but got 0");
  expect(() => insertRow(table, ["1"])).toThrow("t.id must be integer");
  expect(() => insertRow(table, [1.5])).toThrow("t.id must be integer");
  expect(insertRow(table, [null])).toEqual({ page: 0, slot: 0 });
});

test("text is measured in bytes, not characters", () => {
  const sizes = ["a", "é", "अ", "🙂"].map((s) => rowBytes([s]) - rowBytes([""]));
  expect(sizes).toEqual([1, 2, 3, 4]);
});

test("sample tables are complete, repeatable and correctly paged", () => {
  const tables = createSampleTables();
  expect(tables.map((t) => t.rowCount)).toEqual([USER_COUNT, ORDER_COUNT, 5]);
  expect(createSampleTables()).toEqual(tables);

  for (const table of tables) {
    if (table.columns[0]!.name === "id") {
      const ids = table.pages.flatMap((page) => page.rows.map((row) => row[0]));
      expect(ids).toEqual(Array.from({ length: table.rowCount }, (_, i) => i + 1));
    }
    for (const page of table.pages) {
      expect(page.usedBytes).toBe(page.rows.reduce((sum, r) => sum + rowBytes(r), 0));
      expect(page.usedBytes).toBeLessThanOrEqual(PAGE_BYTES);
    }
  }
});
