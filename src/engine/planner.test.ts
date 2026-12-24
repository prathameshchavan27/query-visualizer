import { expect, test } from "vitest";
import { bindQuery } from "./binder";
import { createIndex } from "./btree";
import { parseQuery } from "./parser";
import { costOf, measureWork, planQuery, runPlan, type Plan } from "./planner";
import { createSampleTables } from "./sampleData";
import { collectStatistics } from "./statistics";
import type { Table } from "./storage";

const tables = createSampleTables();
createIndex(tables[0]!, ["city", "name"], false);
const statistics = new Map(tables.map((table) => [table, collectStatistics(table)]));
const statisticsOf = (table: Table) => statistics.get(table)!;
const bind = (sql: string) => bindQuery(parseQuery(sql), tables);

const nameOf = (plan: Plan) =>
  plan.kind === "scan"
    ? (plan.lookup?.index.name ?? "full scan")
    : `${plan.method}${plan.method === "merge" ? "" : ` ${plan.outerSide}`}`;

const USERS_ORDERS = "SELECT users.id FROM users JOIN orders ON orders.user_id = users.id";
const CITIES_USERS = "SELECT users.id FROM cities JOIN users ON users.city = cities.name";

const CASES: [sql: string, choice: string][] = [
  ["SELECT id FROM users", "full scan"],
  ["SELECT id FROM users WHERE id = 42", "users.id"],
  ["SELECT id FROM users WHERE id = 42 AND city = 'Goa'", "users.id"],
  ["SELECT id FROM users WHERE age = 42", "full scan"],
  ["SELECT id FROM users WHERE city = 'Mumbai'", "full scan"],
  ["SELECT id FROM users WHERE city = 'Goa'", "full scan"],
  ["SELECT id FROM users WHERE city = 'Jaipur'", "users.city"],
  ["SELECT id FROM users WHERE city = 'Pune' AND name = 'Hana Petrov'", "users(city, name)"],
  ["SELECT id FROM users WHERE city = 'Mumbai' LIMIT 1", "full scan"],
  ["SELECT id FROM users WHERE city = 'Goa' ORDER BY age LIMIT 3", "full scan"],
  ["SELECT id FROM orders WHERE user_id = 42", "orders.user_id"],
  ["SELECT id FROM orders WHERE user_id = 42 AND status = 'shipped' ORDER BY amount", "orders.user_id"],
  [USERS_ORDERS, "hash right"],
  [`${USERS_ORDERS} LIMIT 3`, "hash right"],
  [`${USERS_ORDERS} WHERE users.id = 42`, "nestedLoop left"],
  [CITIES_USERS, "hash right"],
  [`${CITIES_USERS} ORDER BY users.age LIMIT 5`, "hash right"],
  ["SELECT a.name FROM cities a JOIN cities b ON a.state = b.state WHERE a.name = 'Goa'", "nestedLoop left"],
];

test.each(CASES)("%s runs with: %s", (sql, choice) => {
  expect(nameOf(planQuery(bind(sql), statisticsOf)[0]!.plan)).toBe(choice);
});

// A planner is good if its choice is close to the best one in hindsight.
test.each(CASES)("the choice for %s costs little more than the best plan", (sql) => {
  const query = bind(sql);
  const costs = planQuery(query, statisticsOf).map(({ plan }) => {
    const run = runPlan(query, plan);
    const stopped = run.kind === "join" && run.result.stopped !== null;
    return stopped ? Infinity : costOf(measureWork(run));
  });
  expect(costs[0]).toBeLessThanOrEqual(Math.min(...costs) * 1.25 + 1);
});

// LIMIT is left out, because where the first matches lie is luck.
test.each(CASES.filter(([sql]) => !sql.endsWith("LIMIT 3") && !sql.endsWith("LIMIT 1")))(
  "estimated costs are close to real ones: %s",
  (sql) => {
    const query = bind(sql);
    for (const { plan, cost } of planQuery(query, statisticsOf)) {
      const run = runPlan(query, plan);
      if (run.kind === "join" && run.result.stopped) continue;
      const actual = costOf(measureWork(run));
      const label = `${nameOf(plan)}: guessed ${cost.toFixed(1)}, was ${actual.toFixed(1)}`;
      expect(cost, label).toBeLessThanOrEqual(actual * 2 + 25);
      expect(cost, label).toBeGreaterThanOrEqual(actual / 2 - 25);
    }
  },
);

test("every plan is offered, cheapest first", () => {
  const options = planQuery(bind(USERS_ORDERS), statisticsOf);
  expect(options.map(({ plan }) => nameOf(plan)).sort()).toEqual([
    "hash left", "hash right", "merge", "nestedLoop left", "nestedLoop right",
  ]);
  const costs = options.map(({ cost }) => cost);
  expect(costs).toEqual([...costs].sort((a, b) => a - b));
  const unequal = planQuery(bind("SELECT a.name FROM cities a JOIN cities b ON a.name < b.name"), statisticsOf);
  expect(unequal.map(({ plan }) => nameOf(plan))).toEqual(["nestedLoop left", "nestedLoop right"]);
});

test("LIMIT 0 costs nothing in a full scan", () => {
  const [best] = planQuery(bind("SELECT id FROM users LIMIT 0"), statisticsOf);
  expect(best).toMatchObject({ cost: 0, pages: 0, rows: 0 });
});

test("a guess can be wrong: common keys make a join bigger than expected", () => {
  const query = bind(`${CITIES_USERS} WHERE cities.name = 'Mumbai'`);
  const hash = planQuery(query, statisticsOf).find(({ plan }) => nameOf(plan) === "hash right")!;
  const actual = costOf(measureWork(runPlan(query, hash.plan)));
  expect(actual - hash.cost).toBeGreaterThan(5);
});
