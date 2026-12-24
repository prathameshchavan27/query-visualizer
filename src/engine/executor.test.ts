import { expect, test } from "vitest";
import { bindQuery } from "./binder";
import { executeQuery } from "./executor";
import { parseQuery } from "./parser";
import { QueryError } from "./queryError";
import { createSampleTables } from "./sampleData";
import { createTable, insertRow } from "./storage";

const people = createTable("people", [
  { name: "id", type: "integer" },
  { name: "name", type: "text" },
  { name: "age", type: "integer" },
]);
insertRow(people, [1, "Asha", 30]);
insertRow(people, [2, "Ben", null]);
insertRow(people, [3, "Carla", 45]);

const run = (sql: string, tables = [people]) =>
  executeQuery(bindQuery(parseQuery(sql), tables));
const idsWhere = (condition: string) =>
  run(`SELECT id FROM people WHERE ${condition}`).rows.map((row) => row[0]);

function errorFor(sql: string): [string, string | null] {
  try {
    run(sql);
  } catch (error) {
    if (error instanceof QueryError) {
      return [error.message, error.position === null ? null : sql.slice(error.position)];
    }
    throw error;
  }
  throw new Error(`Expected an error for: ${sql}`);
}

test("columns are returned in the order asked for, with aliases", () => {
  const result = run("SELECT p.age AS years, name, p.* FROM people p WHERE id = 1");
  expect(result.columns.map((c) => c.name)).toEqual(["years", "name", "id", "name", "age"]);
  expect(result.rows).toEqual([[30, "Asha", 1, "Asha", 30]]);
});

test.each([
  ["age = 30", [1]],
  ["age != 30", [3]],
  ["age < 45", [1]],
  ["age <= 45", [1, 3]],
  ["age > 30", [3]],
  ["age >= 30.5", [3]],
  ["name > 'Asha'", [2, 3]],
  ["40 < age", [3]],
  ["age = 30 OR name = 'Ben' AND id = 9", [1]],
  ["(age = 30 OR name = 'Ben') AND id = 2", [2]],
])("WHERE %s", (condition, ids) => {
  expect(idsWhere(condition)).toEqual(ids);
});

// Ben's age is NULL, so any comparison with it is unknown.
test.each([
  ["age = NULL", []],
  ["age IS NULL", [2]],
  ["age IS NOT NULL", [1, 3]],
  ["NOT age = 30", [3]],
  ["age = 30 OR NOT age = 30", [1, 3]],
  ["age > 0 OR id = 2", [1, 2, 3]],
  ["NOT (age > 0 AND id = 9)", [1, 2, 3]],
])("NULL handling: WHERE %s", (condition, ids) => {
  expect(idsWhere(condition)).toEqual(ids);
});

test("each page read is followed by its row checks", () => {
  expect(run("SELECT id FROM people WHERE age > 40").steps).toEqual([
    { kind: "readPage", table: "people", page: 0 },
    { kind: "checkRow", page: 0, slot: 0, matched: false },
    { kind: "checkRow", page: 0, slot: 1, matched: false },
    { kind: "checkRow", page: 0, slot: 2, matched: true },
  ]);
});

test("a full scan reads the whole table, even to find one row", () => {
  const tables = createSampleTables();
  const users = tables[0]!;
  const result = run("SELECT id FROM users WHERE id = 5", tables);
  expect(result.rows).toEqual([[5]]);
  expect(result.pagesRead).toBe(users.pages.length);
  expect(result.rowsChecked).toBe(users.rowCount);
});

test("an empty table returns no rows", () => {
  const empty = createTable("empty", people.columns);
  expect(run("SELECT * FROM empty", [empty])).toMatchObject({ rows: [], steps: [] });
});

test.each([
  ["SELECT id FROM peple", "There is no table called peple. Try: people", "peple"],
  ["SELECT salary FROM people", "people has no column called salary. Try: id, name, age", "salary FROM people"],
  ["SELECT id FROM people WHERE x = 1", "people has no column called x. Try: id, name, age", "x = 1"],
  ["SELECT people.id FROM people p", "Use p instead of people here", "people.id FROM people p"],
  ["SELECT q.* FROM people", "Use people instead of q here", "q.* FROM people"],
  ["SELECT id FROM people WHERE age = 'x'", "Cannot compare a number with a text value", "age = 'x'"],
  ["SELECT id FROM people WHERE 1 = 'x'", "Cannot compare a number with a text value", null],
  ["SELECT id FROM people LIMIT 1", "LIMIT cannot run yet", null],
  ["SELECT id FROM people ORDER BY id", "ORDER BY cannot run yet", "id"],
])("error: %s", (sql, message, at) => {
  expect(errorFor(sql)).toEqual([message, at]);
});
