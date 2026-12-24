import { expect, test } from "vitest";
import { bindQuery } from "./binder";
import { parseQuery } from "./parser";
import { planQuery, runPlan, type Plan } from "./planner";
import { countRows, planTree, type PlanNode } from "./planTree";
import { createSampleTables } from "./sampleData";
import { collectStatistics } from "./statistics";
import type { Table } from "./storage";

const tables = createSampleTables();
const statistics = new Map(tables.map((table) => [table, collectStatistics(table)]));
const statisticsOf = (table: Table) => statistics.get(table)!;

const isJoin = (method: string) => (plan: Plan) => plan.kind === "join" && plan.method === method;

function build(sql: string, wanted: (plan: Plan) => boolean = () => true) {
  const query = bindQuery(parseQuery(sql), tables);
  const { plan } = planQuery(query, statisticsOf).find((option) => wanted(option.plan))!;
  const tree = planTree(query, plan, statisticsOf);
  return { tree, counts: countRows(runPlan(query, plan)) };
}

/** Writes a tree as `parent(child, child)`. */
const shape = ({ id, children }: PlanNode): string =>
  children.length === 0 ? id : `${id}(${children.map(shape).join(", ")})`;
const all = (node: PlanNode): PlanNode[] => [node, ...node.children.flatMap(all)];
const find = (tree: PlanNode, id: string) => all(tree).find((node) => node.id === id)!;

const JOIN = "SELECT users.id FROM users JOIN orders ON orders.user_id = users.id";

test.each<[string, string | null, string]>([
  ["SELECT id FROM users", null, "scan"],
  ["SELECT id FROM users LIMIT 3", null, "limit(scan)"],
  ["SELECT id FROM users ORDER BY age LIMIT 3", null, "limit(sort(scan))"],
  [`${JOIN} WHERE users.id = 1`, "nestedLoop", "join(outer, inner)"],
  [JOIN, "hash", "join(outer, hash(inner))"],
  [`${JOIN} ORDER BY orders.amount`, "merge", "sort(join(sortOuter(outer), sortInner(inner)))"],
])("%s with %s has the tree %s", (sql, method, expected) => {
  const { tree, counts } = build(sql, method ? isJoin(method) : undefined);
  expect(shape(tree)).toBe(expected);
  for (const node of all(tree)) expect(counts!.has(node.id), node.id).toBe(true);
});

test("each condition appears once, at the step that tests it", () => {
  const sql = `${JOIN} WHERE users.city = 'Goa' AND orders.amount > 100 AND users.id = 7`;
  for (const [method, outer, inner, join] of [
    ["nestedLoop", 2, 0, 2],
    ["hash", 2, 1, 1],
    ["merge", 2, 1, 1],
  ] as const) {
    const { tree } = build(sql, (plan) => isJoin(method)(plan) && plan.kind === "join" && plan.outerSide === "left");
    expect(find(tree, "outer").conditions).toHaveLength(outer);
    expect(find(tree, "inner").conditions).toHaveLength(inner);
    expect(find(tree, "join").conditions).toHaveLength(join);
  }
});

test("an index search shows what it looks for apart from what it checks", () => {
  const { tree } = build("SELECT id FROM users WHERE age > 30 AND id = 7");
  expect(tree.step).toMatchObject({ kind: "indexSearch", index: "users.id" });
  expect(tree.step.kind === "indexSearch" && tree.step.lookFor).toHaveLength(1);
  expect(tree.conditions).toHaveLength(1);
});

test("real rows at each step", () => {
  const rows = (sql: string, method?: string) =>
    Object.fromEntries(build(sql, method ? isJoin(method) : undefined).counts!);
  expect(rows("SELECT id FROM users WHERE city = 'Goa' ORDER BY age LIMIT 3")).toEqual({
    scan: { rows: 996 }, sort: { rows: 996 }, limit: { rows: 3 },
  });
  expect(rows(`${JOIN} WHERE users.id = 42`, "nestedLoop")).toMatchObject({
    outer: { rows: 1 }, inner: { rows: 50_000, passes: 1 }, join: { rows: 9 },
  });
  expect(rows(`${JOIN} WHERE users.id = 42`, "hash")).toMatchObject({ join: { rows: 9 } });
  expect(rows(`${JOIN} WHERE users.id = 42`, "merge")).toMatchObject({
    outer: { rows: 1 }, sortInner: { rows: 50_000 }, join: { rows: 9 },
  });
});

test("the estimates show where a guess goes wrong", () => {
  const { tree, counts } = build(
    "SELECT users.id FROM cities JOIN users ON users.city = cities.name WHERE cities.name = 'Mumbai'",
    isJoin("nestedLoop"),
  );
  // Right about both tables, but wrong about how many rows match.
  expect(find(tree, "outer").estimate.rows).toBeCloseTo(counts!.get("outer")!.rows);
  expect(find(tree, "inner").estimate).toMatchObject({ rows: 10_000 });
  expect(find(tree, "join").estimate.rows).toBeCloseTo(2000);
  expect(counts!.get("join")).toEqual({ rows: 3964 });
});

test("LIMIT lowers the estimates below it, unless there is a sort between", () => {
  expect(find(build("SELECT id FROM users LIMIT 3").tree, "scan").estimate.rows).toBe(3);
  expect(find(build("SELECT id FROM users ORDER BY id LIMIT 3").tree, "scan").estimate.rows).toBe(10_000);
});

test("a nested loop that stops during its first pass counts as one short pass", () => {
  const { tree, counts } = build(
    "SELECT users.id FROM cities JOIN users ON users.city = cities.name LIMIT 3",
    isJoin("nestedLoop"),
  );
  const { rows, passes } = find(tree, "inner").estimate;
  expect(passes).toBe(1);
  expect(rows).toBeLessThan(100);
  expect(counts!.get("inner")!.passes).toBe(1);
});

test("a join that was stopped has no real counts", () => {
  expect(build(JOIN, isJoin("nestedLoop")).counts).toBeNull();
});
