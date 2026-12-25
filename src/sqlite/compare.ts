// Runs a query in our engine and in SQLite, and explains any difference.

import { DatabaseSync } from "node:sqlite";
import {
  bindQuery,
  collectStatistics,
  parseQuery,
  planQuery,
  runPlan,
  type Plan,
  type Row,
  type Table,
  type TableStatistics,
} from "../engine";

export interface TestQuery {
  sql: string;
  /** The same query with no LIMIT. */
  withoutLimit: string;
  /** Whether the order leaves no ties, so there is only one right answer. */
  exact: boolean;
}

/** Copies our tables into a new SQLite database in memory. */
export function openSqlite(tables: readonly Table[]): DatabaseSync {
  const database = new DatabaseSync(":memory:");
  for (const { name, columns, pages } of tables) {
    database.exec(`CREATE TABLE ${name} (${columns.map((c) => `${c.name} ${c.type}`).join(", ")})`);
    const insert = database.prepare(`INSERT INTO ${name} VALUES (${columns.map(() => "?").join(", ")})`);
    database.exec("BEGIN");
    for (const page of pages) for (const row of page.rows) insert.run(...row);
    database.exec("COMMIT");
  }
  return database;
}

export interface Comparison {
  /** One line for each plan that gave a wrong answer. */
  problems: string[];
  /** The plans that ran to the end. */
  plans: Plan[];
  rowCount: number;
}

// Reading a large table takes a while, and the rows do not change.
const statistics = new WeakMap<Table, TableStatistics>();
function statisticsOf(table: Table): TableStatistics {
  const known = statistics.get(table) ?? collectStatistics(table);
  statistics.set(table, known);
  return known;
}

/** Runs every plan, not only the cheapest, since all must give the same answer. */
export function compareWithSqlite(
  { sql, withoutLimit, exact }: TestQuery,
  tables: readonly Table[],
  database: DatabaseSync,
): Comparison {
  const ask = (text: string) => {
    const statement = database.prepare(text);
    statement.setReturnArrays(true);
    return (statement.all() as Row[]).map((row) => JSON.stringify(row));
  };
  const expected = ask(sql);
  const allowed = exact || sql === withoutLimit ? expected : ask(withoutLimit);

  const query = bindQuery(parseQuery(sql), tables);
  const problems: string[] = [];
  const plans: Plan[] = [];
  for (const { plan } of planQuery(query, statisticsOf)) {
    const run = runPlan(query, plan);
    if (run.kind === "join" && run.result.stopped) continue;
    plans.push(plan);
    const problem = findProblem(run.result.rows.map((row) => JSON.stringify(row)), expected, allowed, exact);
    if (problem) problems.push(`${nameOf(plan)}: ${problem}`);
  }
  return { problems, plans, rowCount: expected.length };
}

function findProblem(
  actual: readonly string[],
  expected: readonly string[],
  allowed: readonly string[],
  exact: boolean,
): string | null {
  if (actual.length !== expected.length) {
    return `${actual.length} rows, but SQLite returns ${expected.length}`;
  }
  if (exact) {
    const i = actual.findIndex((row, i) => row !== expected[i]);
    return i === -1 ? null : `row ${i + 1} is ${actual[i]}, but in SQLite it is ${expected[i]}`;
  }
  // With ties, or no order, LIMIT may keep any of the rows that match. Each
  // one can be used only once, so a repeated row is still noticed.
  const left = new Map<string, number>();
  for (const row of allowed) left.set(row, (left.get(row) ?? 0) + 1);
  for (const row of actual) {
    const count = left.get(row) ?? 0;
    if (count === 0) return `${row} is wrong or repeated`;
    left.set(row, count - 1);
  }
  return null;
}

function nameOf(plan: Plan): string {
  if (plan.kind === "join") return `${plan.method} with ${plan.outerSide} outside`;
  return plan.lookup ? `index ${plan.lookup.index.name}` : "full scan";
}
