// Checks our answers against SQLite, a real database, on random queries.

import { afterAll, describe, expect, test } from "vitest";
import { challenges, createSampleTables } from "../engine";
import { compareWithSqlite, openSqlite, type TestQuery } from "./compare";
import { Random, randomQuery, randomTables } from "./randomQueries";

const SEEDS = 150;
const QUERIES_PER_SEED = 20;

describe("random tables", () => {
  const ran = new Map<string, number>();
  let queries = 0;
  let withRows = 0;

  // One test for each group of seeds, so that a failure names a seed.
  test.each(Array.from({ length: SEEDS }, (_, i) => i + 1))("seed %i", (seed) => {
    const random = new Random(seed);
    const tables = randomTables(random);
    const database = openSqlite(tables);
    for (let i = 0; i < QUERIES_PER_SEED; i++) {
      const query = randomQuery(random, tables, i % 2 === 1);
      const { problems, plans, rowCount } = compareWithSqlite(query, tables, database);
      expect(problems, `${query.sql}\n`).toEqual([]);
      queries += 1;
      if (rowCount > 0) withRows += 1;
      for (const plan of plans) {
        const kind = plan.kind === "join" ? plan.method : plan.lookup ? "index" : "fullScan";
        ran.set(kind, (ran.get(kind) ?? 0) + 1);
      }
    }
    database.close();
  });

  // Without this, queries that never match anything would pass unnoticed.
  test("the queries were worth running", () => {
    expect(queries).toBe(SEEDS * QUERIES_PER_SEED);
    expect(withRows).toBeGreaterThan(queries / 2);
    for (const kind of ["fullScan", "index", "nestedLoop", "hash", "merge"]) {
      expect(ran.get(kind), kind).toBeGreaterThan(300);
    }
  });
});

describe("the sample tables", () => {
  const tables = createSampleTables();
  const database = openSqlite(tables);
  afterAll(() => database.close());

  // Random joins stay on the small tables, because two large ones can match in
  // millions of ways. These cover the large tables instead.
  test.each([
    ...challenges.map(({ sql }) => sql),
    "SELECT * FROM users JOIN orders ON orders.user_id = users.id",
    "SELECT * FROM cities JOIN users ON users.city = cities.name",
    "SELECT * FROM users JOIN orders ON orders.user_id = users.id WHERE users.city = 'Goa' AND orders.amount > 4000",
    "SELECT * FROM users a JOIN users b ON a.id = b.age WHERE b.city != 'Mumbai'",
  ])("%s", (sql) => {
    const query: TestQuery = { sql, withoutLimit: sql, exact: false };
    const { problems, plans } = compareWithSqlite(query, tables, database);
    expect(problems).toEqual([]);
    expect(plans.length).toBeGreaterThan(0);
  });

  test("random queries on one table", () => {
    const random = new Random(1);
    for (let i = 0; i < 60; i++) {
      const query = randomQuery(random, tables, false);
      expect(compareWithSqlite(query, tables, database).problems, `${query.sql}\n`).toEqual([]);
    }
  });
});
