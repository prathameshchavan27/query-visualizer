// "Fix this slow query" challenges. Each one is solved either by adding one
// index or by rewriting the query, and an answer is judged on what it really did.

import { bindQuery } from "./binder";
import { parseQuery } from "./parser";
import { costOf, measureWork, planQuery, runPlan, type PlanRun } from "./planner";
import type { TableStatistics } from "./statistics";
import type { Table } from "./storage";
import type { Row } from "./values";

export interface Challenge {
  id: string;
  name: string;
  story: string;
  sql: string;
  /** What may be changed. The other one must stay as it was. */
  fix: "index" | "query";
  /** The most that a solution may cost. */
  goal: number;
  /** From a small push to nearly the answer. */
  hints: string[];
}

export const challenges: readonly Challenge[] = [
  {
    id: "login",
    name: "Slow login",
    story: "Every login looks up one user by email, and it takes far too long.",
    sql: "SELECT id, name\nFROM users\nWHERE email = 'farah.silva.7421@example.com'",
    fix: "index",
    goal: 20,
    hints: [
      "The query wants one row but reads every page. What would let it jump straight there?",
      "An index helps when it is sorted by the column that the query searches.",
    ],
  },
  {
    id: "which-column",
    name: "Pick the right column",
    story: "Support searches for delivered orders of an exact amount. One index can fix it, but not on just any column.",
    sql: "SELECT id, user_id\nFROM orders\nWHERE status = 'delivered' AND amount = 1200",
    fix: "index",
    goal: 70,
    hints: [
      "Open Statistics for the orders table. How common is each value?",
      "About 9 in 10 orders are delivered, so searching by status rules out very little.",
    ],
  },
  {
    id: "two-conditions",
    name: "Two conditions",
    story: "Finding a person by city and name reads the whole table, even though there is an index on city.",
    sql: "SELECT id, email\nFROM users\nWHERE city = 'Pune' AND name = 'Hana Petrov'",
    fix: "index",
    goal: 80,
    hints: [
      "Look at the steps of this method. How many rows does each condition keep on its own?",
      "Neither column is enough alone, but one index can hold more than one column.",
    ],
  },
  {
    id: "extra-join",
    name: "A table too many",
    story: "The order history page joins two tables to show the orders of one user.",
    sql: "SELECT orders.id, orders.amount\nFROM users\nJOIN orders ON orders.user_id = users.id\nWHERE users.id = 42",
    fix: "query",
    goal: 60,
    hints: [
      "Which columns of users end up in the result?",
      "orders.user_id already holds the user's id, so the query can ask orders directly.",
    ],
  },
  {
    id: "repeated-condition",
    name: "Said twice",
    story: "There is an index on user_id, but this query does not use it.",
    sql: "SELECT id, amount\nFROM orders\nWHERE (user_id = 42 AND status = 'delivered')\n   OR (user_id = 42 AND status = 'shipped')",
    fix: "query",
    goal: 60,
    hints: [
      "An index needs a condition that every result must meet. Here, each one sits inside an OR.",
      "Both sides of the OR ask for the same user. Say it once, outside the brackets.",
    ],
  },
];

/** The most indexes that a solution may add. */
const indexesAllowed = ({ fix }: Challenge) => (fix === "index" ? 1 : 0);

/** What the original query returns and costs, before anything is fixed. */
export interface Baseline {
  rows: Row[];
  cost: number;
}

export function measureBaseline(
  { sql }: Challenge,
  tables: readonly Table[],
  statisticsOf: (table: Table) => TableStatistics,
): Baseline {
  const query = bindQuery(parseQuery(sql), tables);
  const run = runPlan(query, planQuery(query, statisticsOf)[0]!.plan);
  return { rows: run.result.rows, cost: costOf(measureWork(run)) };
}

export interface Attempt {
  sql: string;
  run: PlanRun;
  /** How many indexes were added to the sample tables. */
  indexesAdded: number;
}

export type Verdict =
  | { kind: "solved" | "tooSlow"; cost: number }
  | { kind: "stopped" | "wrongRows" | "queryChanged" | "tooManyIndexes" };

export function judge(challenge: Challenge, baseline: Baseline, attempt: Attempt): Verdict {
  const { sql, run, indexesAdded } = attempt;
  if (challenge.fix === "index" && !sameSql(sql, challenge.sql)) return { kind: "queryChanged" };
  if (indexesAdded > indexesAllowed(challenge)) return { kind: "tooManyIndexes" };
  if (run.kind === "join" && run.result.stopped) return { kind: "stopped" };
  if (!sameRows(run.result.rows, baseline.rows)) return { kind: "wrongRows" };
  const cost = costOf(measureWork(run));
  return { kind: cost <= challenge.goal ? "solved" : "tooSlow", cost };
}

/** Ignores spacing and a final semicolon. */
export function sameSql(a: string, b: string): boolean {
  const tidy = (sql: string) => sql.replace(/\s+/g, " ").replace(/[\s;]+$/, "").trim();
  return tidy(a) === tidy(b);
}

/** Ignores the order, because no challenge asks for one. */
function sameRows(a: readonly Row[], b: readonly Row[]): boolean {
  const sorted = (rows: readonly Row[]) => rows.map((row) => JSON.stringify(row)).sort();
  const [left, right] = [sorted(a), sorted(b)];
  return left.length === right.length && left.every((row, i) => row === right[i]);
}
