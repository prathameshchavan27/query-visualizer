import { expect, test } from "vitest";
import {
  bindQuery,
  collectStatistics,
  createSampleTables,
  parseQuery,
  planQuery,
  planTree,
  type PlanNode,
} from "../engine";
import { columnNames, describeConditions, describeCount, describeMiss, describeStep } from "./describePlan";

const tables = createSampleTables();
const statistics = new Map(tables.map((table) => [table, collectStatistics(table)]));

function lines(sql: string): string[] {
  const query = bindQuery(parseQuery(sql), tables);
  const statisticsOf = (table: (typeof tables)[number]) => statistics.get(table)!;
  const names = columnNames(query);
  const walk = (node: PlanNode): string[] => [
    [describeStep(node, names), ...describeConditions(node, names)].join(" / "),
    ...node.children.flatMap(walk),
  ];
  return walk(planTree(query, planQuery(query, statisticsOf)[0]!.plan, statisticsOf));
}

test("one table", () => {
  expect(lines("SELECT id FROM users WHERE id = 7 AND age > 30 ORDER BY name, age DESC LIMIT 1")).toEqual([
    "Stop after 1 row",
    "Sort by name, age DESC",
    "Index search on users.id / Look for id = 7 / Keep age > 30",
  ]);
});

test("a join", () => {
  expect(lines("SELECT u.id FROM users u JOIN orders o ON o.user_id = u.id WHERE u.age > 30")).toEqual([
    "Hash join / Match o.user_id = u.id",
    "Full scan of o",
    "Build a hash table",
    "Full scan of u / Keep u.age > 30",
  ]);
});

test("row counts", () => {
  expect(describeCount({ rows: 1 })).toBe("1 row");
  expect(describeCount({ rows: 0.1 })).toBe("less than 1 row");
  expect(describeCount({ rows: 10_000, passes: 5 })).toBe("10,000 rows × 5 passes");
});

test.each([
  [2000, 3964, "Guess 2 times too low"],
  [2000, 0, "Guess far too high"],
  [500, 50, "Guess 10 times too high"],
  [1975, 1975, null],
  [16, 12, null],
  [1, 9, null],
])("a guess of %i for %i: %s", (guess, real, expected) => {
  expect(describeMiss({ rows: guess }, { rows: real })).toBe(expected);
});
