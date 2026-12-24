import { expect, test } from "vitest";
import {
  createIndex,
  indexLevels,
  keyOf,
  searchIndex,
  type Index,
  type InsertStep,
} from "./btree";
import { createSampleTables } from "./sampleData";
import { createTable, insertRow, type Table } from "./storage";
import { compareKeys, rowBytes, type Key, type Value } from "./values";

const SMALL_PAGE = 64; // Room for four integers.

function emptyTable(unique: boolean, type: "integer" | "text" = "integer", pageBytes = SMALL_PAGE) {
  const table = createTable("t", [{ name: "v", type }]);
  return { table, index: createIndex(table, ["v"], unique, pageBytes) };
}

/** Checks every rule that makes a B-tree work. */
function checkTree(table: Table, index: Index) {
  const levels = indexLevels(index);
  const reached = levels.flat();
  expect(new Set(reached).size).toBe(reached.length);
  expect(reached.length).toBe(index.pages.length);

  // Every page fits, is sorted, and stays within the limits set above it.
  const visit = (id: number, above: Key | undefined, limit: Key | undefined) => {
    const page = index.pages[id]!;
    const used = page.keys.reduce<number>((sum, key) => sum + rowBytes(key), 0);
    expect(used + (page.kind === "inner" ? 8 : 0)).toBeLessThanOrEqual(index.pageBytes);
    page.keys.forEach((key, i) => {
      if (i > 0) expect(compareKeys(page.keys[i - 1]!, key)).toBeLessThanOrEqual(0);
      if (above !== undefined) expect(compareKeys(above, key)).toBeLessThanOrEqual(0);
      if (limit !== undefined) expect(compareKeys(key, limit)).toBeLessThanOrEqual(0);
    });
    if (page.kind === "inner") {
      expect(page.children).toHaveLength(page.keys.length + 1);
      page.children.forEach((child, i) =>
        visit(child, i > 0 ? page.keys[i - 1] : above, i < page.keys.length ? page.keys[i] : limit),
      );
    }
  };
  visit(index.root, undefined, undefined);

  // All leaves are on the bottom level, linked from left to right.
  const leaves = levels.at(-1)!.map((id) => index.pages[id]!);
  const entries = leaves.flatMap((leaf, i) => {
    if (leaf.kind !== "leaf") throw new Error("Found an inner page on the bottom level");
    expect(leaf.next).toBe(leaves[i + 1]?.id ?? null);
    return leaf.keys.map((key, j) => ({ key, rowId: leaf.rowIds[j]! }));
  });

  // The index holds exactly the table's rows, with equal keys in table order.
  const expected = table.pages
    .flatMap((page) =>
      page.rows.map((row, slot) => ({ key: keyOf(index, row), rowId: { page: page.id, slot } })),
    )
    .sort((a, b) => compareKeys(a.key, b.key));
  expect(entries).toEqual(expected);
}

function findAll(index: Index, key: Value) {
  return [...searchIndex(index, [key], [])];
}

/** The numbers 0 to n-1 in a scrambled but repeatable order. */
const scrambled = (n: number) => Array.from({ length: n }, (_, i) => (i * 7919) % n);

test.each([
  ["increasing", Array.from({ length: 300 }, (_, i) => i)],
  ["decreasing", Array.from({ length: 300 }, (_, i) => 300 - i)],
  ["scrambled", scrambled(300)],
])("the tree is correct after every insert: %s keys", (_, keys) => {
  const { table, index } = emptyTable(true);
  for (const key of keys) {
    insertRow(table, [key]);
    checkTree(table, index);
  }
  expect(indexLevels(index).length).toBeGreaterThan(3);
  for (const key of keys) expect(findAll(index, key)).toHaveLength(1);
  expect(findAll(index, -1)).toEqual([]);
});

test("repeated keys and NULLs are all kept and found", () => {
  const { table, index } = emptyTable(false);
  const values = scrambled(500).map((n) => (n % 9 === 0 ? null : n % 6));
  for (const value of values) {
    insertRow(table, [value]);
    checkTree(table, index);
  }
  for (const key of [null, 0, 1, 2, 3, 4, 5, 6]) {
    expect(findAll(index, key)).toHaveLength(values.filter((value) => value === key).length);
  }
});

test("text keys of very different lengths split correctly", () => {
  const { table, index } = emptyTable(false, "text", 400);
  for (const n of scrambled(400)) {
    insertRow(table, [`${n % 97}`.padEnd(1 + ((n * 31) % 90), "x")]);
    checkTree(table, index);
  }
});

test("inserting into an index built from existing rows", () => {
  const table = createTable("t", [{ name: "v", type: "integer" }]);
  for (const n of scrambled(100)) insertRow(table, [n * 10]);
  const index = createIndex(table, ["v"], true, SMALL_PAGE);
  checkTree(table, index);
  for (const n of scrambled(100)) insertRow(table, [n * 10 + 5]);
  checkTree(table, index);
});

test("a full leaf splits, and a new root joins the halves", () => {
  const { table, index } = emptyTable(true);
  for (const key of [10, 20, 30, 40]) insertRow(table, [key]);
  expect(indexLevels(index)).toHaveLength(1);

  const steps: InsertStep[] = [];
  insertRow(table, [25], (step) => steps.push(step));
  expect(steps).toEqual([
    { kind: "addToLeaf", page: 0, tooFull: true },
    {
      kind: "splitPage", page: 0, newPage: 1, separator: [25],
      parent: 2, parentIsNew: true, parentTooFull: false,
    },
  ]);
  expect(index.pages.map((page) => page.keys)).toEqual([[[10], [20], [25]], [[30], [40]], [[25]]]);

  steps.length = 0;
  insertRow(table, [50], (step) => steps.push(step));
  expect(steps).toEqual([
    { kind: "followEntry", page: 2, entry: 1 },
    { kind: "addToLeaf", page: 1, tooFull: false },
  ]);
});

test("a rejected row changes nothing", () => {
  const { table, index } = emptyTable(true);
  insertRow(table, [1]);
  const before = structuredClone(table);
  expect(() => insertRow(table, [1])).toThrow("t.v must be unique, and 1 is already there");
  expect(table).toEqual(before);
  expect(index.pages[0]!.keys).toEqual([[1]]);
});

test("a new user can be added to the sample table and found", () => {
  const users = createSampleTables()[0]!;
  insertRow(users, [10_001, "Mira Das", "mira.das@example.com", "Pune", 31]);
  const [rowId] = findAll(users.indexes[0]!, 10_001);
  expect(users.pages[rowId!.page]!.rows[rowId!.slot]![1]).toBe("Mira Das");
  checkTree(users, users.indexes[0]!);
});

test("a composite index stays correct after every insert", () => {
  const table = createTable("t", [{ name: "a", type: "text" }, { name: "b", type: "integer" }]);
  const index = createIndex(table, ["b", "a"], false, 120);
  for (const n of scrambled(300)) {
    insertRow(table, [n % 10 === 0 ? null : `k${n % 13}`, n % 7]);
    checkTree(table, index);
  }
  expect(indexLevels(index).length).toBeGreaterThan(2);
});
