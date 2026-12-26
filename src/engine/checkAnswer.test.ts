import { describe, expect, it, test } from "vitest";
import { challenges } from "./challenges";
import { createAnswerChecker } from "./checkAnswer";

const isRight = createAnswerChecker();
const sqlOf = (id: string) => challenges.find((challenge) => challenge.id === id)!.sql;
const on = (table: string, ...columns: string[]) => ({ table, columns });
const USER_42 = "SELECT id, amount FROM orders WHERE user_id = 42";

const RIGHT: Record<string, unknown> = {
  login: { sql: sqlOf("login"), indexes: [on("users", "email")] },
  "which-column": { sql: sqlOf("which-column"), indexes: [on("orders", "amount")] },
  "two-conditions": { sql: sqlOf("two-conditions"), indexes: [on("users", "city", "name")] },
  "extra-join": { sql: USER_42, indexes: [] },
  "repeated-condition": {
    sql: `${USER_42} AND (status = 'delivered' OR status = 'shipped')`,
    indexes: [],
  },
};

describe.each(challenges)("$name", ({ id, sql }) => {
  it("accepts a right answer, more than once", () => {
    expect(isRight(id, RIGHT[id])).toBe(true);
    expect(isRight(id, RIGHT[id])).toBe(true);
  });

  it("refuses the original query, also right after a right answer", () => {
    expect(isRight(id, RIGHT[id])).toBe(true);
    expect(isRight(id, { sql, indexes: [] })).toBe(false);
  });

  it("refuses the answers to the other challenges", () => {
    for (const other of challenges) {
      if (other.id !== id) expect(isRight(id, RIGHT[other.id])).toBe(false);
    }
  });
});

test.each<[string, string, unknown]>([
  ["an index on the wrong column", "login", { sql: sqlOf("login"), indexes: [on("users", "name")] }],
  ["two indexes", "login", { sql: sqlOf("login"), indexes: [on("users", "email"), on("users", "age")] }],
  ["an easier query", "login", { sql: "SELECT id, name FROM users WHERE id = 7421", indexes: [] }],
  ["other rows", "extra-join", { sql: "SELECT id, amount FROM orders WHERE user_id = 43", indexes: [] }],
  ["an index where none is allowed", "extra-join", { sql: USER_42, indexes: [on("orders", "amount")] }],
  ["a query that does not parse", "extra-join", { sql: "SELECT FROM WHERE", indexes: [] }],
  ["a table that does not exist", "login", { sql: sqlOf("login"), indexes: [on("nothing", "email")] }],
  ["a column that does not exist", "login", { sql: sqlOf("login"), indexes: [on("users", "nothing")] }],
  ["the same column twice", "login", { sql: sqlOf("login"), indexes: [on("users", "email", "email")] }],
  ["an index with no columns", "login", { sql: sqlOf("login"), indexes: [on("users")] }],
  ["an index that is already there", "two-conditions", { sql: sqlOf("two-conditions"), indexes: [on("users", "city")] }],
  ["a very long query", "extra-join", { sql: USER_42 + " ".repeat(1000), indexes: [] }],
  ["a challenge that does not exist", "made-up", RIGHT.login],
  ["nothing", "login", null],
  ["the wrong shape", "login", { sql: sqlOf("login"), indexes: [null] }],
  ["a shape that lies", "login", { sql: sqlOf("login"), indexes: [{ table: "users", columns: "email" }] }],
])("refuses %s", (_, id, answer) => {
  expect(isRight(id, answer)).toBe(false);
});
