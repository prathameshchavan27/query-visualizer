import { expect, test } from "vitest";
import { parseQuery } from "./parser";
import { QueryError } from "./queryError";

const column = (name: string, table: string | null = null) => ({ kind: "column", table, name });
const literal = (value: unknown) => ({ kind: "literal", value });

/** Returns the error message and the text that the error points to. */
function errorFor(sql: string): [string, string] {
  try {
    parseQuery(sql);
  } catch (error) {
    if (error instanceof QueryError) return [error.message, sql.slice(error.position ?? 0)];
    throw error;
  }
  throw new Error(`Expected an error for: ${sql}`);
}

test("a query with every supported clause", () => {
  const sql = `SELECT u.name, amount AS total FROM users u
    JOIN orders ON u.id = orders.user_id
    WHERE amount >= 100 ORDER BY amount DESC, name LIMIT 5;`;
  expect(parseQuery(sql)).toMatchObject({
    columns: [
      { kind: "column", column: column("name", "u"), alias: null },
      { kind: "column", column: column("amount"), alias: "total" },
    ],
    from: { name: "users", alias: "u" },
    joins: [
      {
        table: { name: "orders", alias: null },
        on: { kind: "compare", operator: "=", left: column("id", "u"), right: column("user_id", "orders") },
      },
    ],
    where: { kind: "compare", operator: ">=", left: column("amount"), right: literal(100) },
    orderBy: [
      { column: column("amount"), direction: "desc" },
      { column: column("name"), direction: "asc" },
    ],
    limit: 5,
  });
});

test("optional clauses can be left out", () => {
  expect(parseQuery("select * from users")).toMatchObject({
    columns: [{ kind: "all", table: null }],
    from: { name: "users", alias: null },
    joins: [],
    where: null,
    orderBy: [],
    limit: null,
  });
});

test("AND groups more tightly than OR", () => {
  const { where } = parseQuery("SELECT * FROM t WHERE a = 1 OR b = 2 AND NOT c IS NULL");
  expect(where).toMatchObject({
    kind: "or",
    left: { kind: "compare", left: column("a") },
    right: {
      kind: "and",
      left: { kind: "compare", left: column("b") },
      right: { kind: "not", condition: { kind: "isNull", negated: false } },
    },
  });
});

test("brackets change the grouping", () => {
  const { where } = parseQuery("SELECT * FROM t WHERE (a = 1 OR b = 2) AND c <> -3");
  expect(where).toMatchObject({
    kind: "and",
    left: { kind: "or" },
    right: { operator: "!=", right: literal(-3) },
  });
});

test.each([
  ["", "Type a query to begin", ""],
  ["-- just a comment", "Type a query to begin", "-- just a comment"],
  ["SELEC name FROM users", "A query must start with SELECT", "SELEC name FROM users"],
  ["SELECT name FROM users WHERE city =", "The query ends too early", ""],
  ["SELECT name\nFROM users\nWHERE city = 'Pune", "This quote is never closed", "'Pune"],
  ["SELECT name FROM users WHERE WHERE", 'Unexpected "WHERE"', "WHERE"],
])("syntax error: %j", (sql, message, at) => {
  expect(errorFor(sql)).toEqual([message, at]);
});

test.each([
  ["DELETE FROM users", "Only SELECT queries are supported"],
  ["SELECT a FROM t; SELECT b FROM t", "Only one query can run at a time"],
  ["SELECT a", "Add FROM and a table name"],
  ["SELECT count(*) FROM t", "Only column names are supported in SELECT"],
  ["SELECT DISTINCT a FROM t", "DISTINCT is not supported"],
  ["SELECT a FROM t GROUP BY a", "GROUP BY is not supported"],
  ["SELECT a FROM t FOR UPDATE", "FOR is not supported"],
  ["SELECT a FROM s.t", "A schema name before the table is not supported"],
  ["SELECT a FROM (SELECT a FROM t) x", "Only table names are supported in FROM"],
  ["SELECT a FROM t, u", "Use JOIN ... ON to combine tables"],
  ["SELECT a FROM t LEFT JOIN u ON a = b", "LEFT JOIN is not supported, only JOIN"],
  ["SELECT a FROM t JOIN u USING (a)", "Add ON and a condition to the JOIN"],
  ["SELECT a FROM t WHERE a", "Expected a condition, such as age > 30"],
  ["SELECT a FROM t WHERE a LIKE 'x'", "LIKE is not supported"],
  ["SELECT a FROM t WHERE a IN (1, 2)", "IN is not supported"],
  ["SELECT a FROM t WHERE a BETWEEN 1 AND 2", "BETWEEN is not supported"],
  ["SELECT a FROM t WHERE a + 1 = 2", "Only columns, numbers, text and NULL can be compared"],
  ["SELECT a FROM t ORDER BY 1", "Only column names are supported in ORDER BY"],
  ["SELECT a FROM t ORDER BY a NULLS FIRST", "NULLS FIRST/LAST is not supported"],
  ["SELECT a FROM t LIMIT 5 OFFSET 2", "OFFSET is not supported"],
  ["SELECT a FROM t LIMIT -1", "LIMIT must be a whole number, 0 or more"],
])("unsupported: %s", (sql, message) => {
  expect(errorFor(sql)[0]).toBe(message);
});
