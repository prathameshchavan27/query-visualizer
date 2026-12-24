import { expect, test } from "vitest";
import { bindQuery, createTable, parseQuery } from "../engine";
import { formatCondition } from "./formatCondition";
import { formatRows, formatShare } from "./formatEstimate";

const table = createTable("t", [{ name: "a", type: "integer" }, { name: "s", type: "text" }]);

test.each([
  "a > 5",
  "s = 'it''s'",
  "a IS NULL",
  "a IS NOT NULL",
  "NOT (a = 1)",
  "(a = 1 OR a = 2) AND s != 'x'",
  "a = NULL",
])("writes %s back as it was", (where) => {
  const { where: condition } = bindQuery(parseQuery(`SELECT a FROM t WHERE ${where}`), [table]);
  expect(formatCondition(condition!, ["a", "s"])).toBe(where);
});

test("estimates are rounded, without hiding small ones", () => {
  expect([14.02, 1, 0.2, 0, 50_000].map(formatRows)).toEqual(["14", "1", "less than 1", "0", "50,000"]);
  expect([0.1975, 0.0001, 1, 0].map(formatShare)).toEqual(["19.8%", "0.01%", "100%", "0%"]);
});
