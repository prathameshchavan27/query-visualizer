import { expect, test } from "vitest";
import { findIndexLookups } from "./access";
import { bindQuery } from "./binder";
import { executeQuery } from "./executor";
import { bucketFor } from "./hashJoin";
import { executeJoin, joinMethods, type JoinMethod } from "./join";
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
  executeJoin(bind(sql), { outerSide: side, maxComparisons: max });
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

// Hash and merge joins must give the same rows as the nested loop.

const inAnyOrder = (rows: readonly unknown[]) => rows.map((row) => JSON.stringify(row)).sort();

test.each([
  JOIN,
  `${JOIN} WHERE p.id > 1 AND t.id < 8`,
  "FROM people p JOIN towns t ON t.town = p.town AND p.id < t.id",
  "FROM people p JOIN towns t ON 1 = 1 WHERE p.town = t.town",
  "FROM people p JOIN people t ON p.town = t.town",
  "FROM people p JOIN people t ON p.town = t.town AND p.id != t.id",
  "FROM people p JOIN empty t ON p.id = t.id",
  "FROM empty p JOIN people t ON p.id = t.id",
])("all three methods agree, with either table outside: %s", (rest) => {
  const query = bind(`SELECT * ${rest}`);
  expect(joinMethods(query)).toEqual(["nestedLoop", "hash", "merge"]);
  const expected = inAnyOrder(executeJoin(query).rows);
  for (const outerSide of ["left", "right"] as const) {
    const loop = executeJoin(query, { outerSide });
    const hash = executeJoin(query, { outerSide, method: "hash" });
    expect(hash.rows).toEqual(loop.rows); // Even the order is the same.
    const merge = executeJoin(query, { outerSide, method: "merge" });
    expect(inAnyOrder(merge.rows)).toEqual(expected);
  }
});

test.each([
  "p.id < t.id",
  "p.town = t.town OR p.id = t.id",
  "NOT p.id = t.id",
  "p.id = 1 AND t.id = 7",
])("ON %s has no pair of equal columns, so only a nested loop can run", (on) => {
  const query = bind(`SELECT p.id FROM people p JOIN towns t ON ${on}`);
  expect(joinMethods(query)).toEqual(["nestedLoop"]);
  expect(() => executeJoin(query, { method: "hash" })).toThrow("must be equal");
});

test("the hash join files each inner row, then looks in one bucket per outer row", () => {
  const result = executeJoin(bind(`SELECT name ${JOIN} WHERE p.id != 3`), { method: "hash" });
  const goa = bucketFor("Goa", 8);
  const pune = bucketFor("Pune", 8);
  expect(goa).not.toBe(pune);
  expect(result.steps.filter((step) => step.kind !== "returnRow")).toEqual([
    { kind: "readInnerPage", page: 0 },
    { kind: "hashInnerRow", page: 0, slot: 0, place: { bucket: goa, entry: 0 } },
    { kind: "hashInnerRow", page: 0, slot: 1, place: { bucket: pune, entry: 0 } },
    { kind: "hashInnerRow", page: 0, slot: 2, place: null }, // NULL town.
    { kind: "startProbe" },
    { kind: "readOuterPage", page: 0 },
    { kind: "probeOuterRow", page: 0, slot: 0, bucket: pune },
    { kind: "compareEntry", entry: 0, matched: true },
    { kind: "probeOuterRow", page: 0, slot: 1, bucket: null }, // NULL town.
    { kind: "probeOuterRow", page: 0, slot: 2, bucket: null }, // Fails WHERE.
    { kind: "probeOuterRow", page: 0, slot: 3, bucket: pune },
    { kind: "compareEntry", entry: 0, matched: true },
  ]);
});

test("hashing spreads keys evenly over the buckets", () => {
  for (const keyOf of [(i: number) => i, (i: number) => i * 64, (i: number) => `user${i}`]) {
    const used = new Set(Array.from({ length: 4096 }, (_, i) => bucketFor(keyOf(i), 4096)));
    // Throwing 4,096 balls at random into 4,096 bins fills about 63% of them.
    expect(used.size).toBeGreaterThan(4096 * 0.55);
  }
});

test("the merge join moves whichever side is behind", () => {
  const result = executeJoin(bind("SELECT p.name FROM people p JOIN people q ON p.id = q.id WHERE q.id > 2"), { method: "merge" });
  expect(result.rows).toEqual([["Carla"], ["Dev"]]);
  const moves = result.steps.flatMap((step) =>
    step.kind === "compareSorted" ? [[step.outer, step.inner, step.order]] : [],
  );
  expect(moves).toEqual([
    [0, 0, -1], [1, 0, -1], [2, 0, 0], [2, 1, -1], [3, 0, 1], [3, 1, 0],
  ]);
});

test.each<[JoinMethod, number]>([["nestedLoop", 500_000_000], ["hash", 100_000], ["merge", 130_000]])(
  "every user with every order: a %s join needs at most %i comparisons",
  (method, most) => {
    const query = bind("SELECT o.id FROM users u JOIN orders o ON o.user_id = u.id", sample);
    for (const outerSide of ["left", "right"] as const) {
      const result = executeJoin(query, { method, outerSide });
      if (method === "nestedLoop") {
        expect(result.stopped?.comparisons).toBe(most);
      } else {
        expect(result.stopped).toBeNull();
        expect(result.rows).toHaveLength(50_000);
        expect(result.comparisons).toBeLessThanOrEqual(most);
      }
    }
  },
);

test("many equal keys are slow for every method, and stop too", () => {
  const query = bind("SELECT a.id FROM users a JOIN users b ON a.city = b.city", sample);
  const perCity = new Map<unknown, number>();
  for (const [, , , city] of sample[0]!.pages.flatMap((page) => page.rows)) {
    perCity.set(city, (perCity.get(city) ?? 0) + 1);
  }
  const pairs = [...perCity.values()].reduce((sum, n) => sum + n * n, 0);
  for (const method of ["hash", "merge"] as const) {
    const { stopped, comparisons } = executeJoin(query, { method });
    expect(comparisons).toBe(200_000);
    expect(stopped!.outerRows).toBe(10_000);
    expect(stopped!.comparisons).toBeGreaterThanOrEqual(pairs);
  }
});

test("the nested loop cost puts the better table outside, and matches a real run", () => {
  const query = bind(`SELECT name ${JOIN} WHERE t.id = 7`);
  const hash = executeJoin(query, { method: "hash" });
  expect(hash).toMatchObject({ nestedLoopComparisons: 4, complete: true });
  expect(executeJoin(query, { outerSide: "right" }).comparisons).toBe(4);
  expect(join(`SELECT name ${JOIN} LIMIT 1`).complete).toBe(false);
  expect(join(`SELECT name ${JOIN}`, "left", 5).complete).toBe(false);
});
