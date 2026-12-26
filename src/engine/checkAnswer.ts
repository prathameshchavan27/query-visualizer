// Runs a saved answer again, to find out whether it really solves its challenge.
// Answers come from people's browsers, so nothing about them can be trusted.

import { bindQuery } from "./binder";
import { createIndex } from "./btree";
import { challenges, judge, measureBaseline, sameSql, type Baseline } from "./challenges";
import { parseQuery } from "./parser";
import { planQuery, runPlan } from "./planner";
import { QueryError } from "./queryError";
import { createSampleTables } from "./sampleData";
import { collectStatistics } from "./statistics";
import type { Table } from "./storage";

/** Far more than any solution needs, and little enough to run quickly. */
const MAX_SQL = 1000;

interface SavedAnswer {
  sql: string;
  indexes: { table: string; columns: string[] }[];
}

/** Makes its own sample tables, which takes a moment, so keep it for more than one answer. */
export function createAnswerChecker(): (challengeId: string, answer: unknown) => boolean {
  const tables = createSampleTables();
  const statistics = new Map(tables.map((table) => [table, collectStatistics(table)]));
  const statisticsOf = (table: Table) => statistics.get(table)!;
  const baselines = new Map<string, Baseline>();

  return (challengeId, answer) => {
    const challenge = challenges.find(({ id }) => id === challengeId);
    if (!challenge || !isSavedAnswer(answer)) return false;
    const { sql, indexes } = answer;
    if (sql.length > MAX_SQL || indexes.length > 1) return false;
    // `judge` checks this too, but only after running the query.
    if (challenge.fix === "index" && !sameSql(sql, challenge.sql)) return false;

    // Measured before the answer's index is added, which could make it cheaper.
    const baseline = baselines.get(challengeId) ?? measureBaseline(challenge, tables, statisticsOf);
    baselines.set(challengeId, baseline);

    const [spec] = indexes;
    const table = tables.find(({ name }) => name === spec?.table);
    if (spec && !(table && canIndex(table, spec.columns))) return false;
    const before = table && [...table.indexes];
    try {
      if (spec) createIndex(table!, spec.columns, false);
      const query = bindQuery(parseQuery(sql), tables);
      // People may choose any method, so any of them may be the one that solved it.
      return planQuery(query, statisticsOf).some(({ plan }) => {
        const run = runPlan(query, plan);
        return judge(challenge, baseline, { sql, run, indexesAdded: indexes.length }).kind === "solved";
      });
    } catch (error) {
      if (error instanceof QueryError) return false;
      throw error;
    } finally {
      if (table) table.indexes.splice(0, Infinity, ...before!);
    }
  };
}

function canIndex(table: Table, columns: readonly string[]): boolean {
  return (
    columns.length > 0 &&
    new Set(columns).size === columns.length &&
    columns.every((column) => table.columns.some(({ name }) => name === column)) &&
    !table.indexes.some(({ columnNames }) => columnNames.join() === columns.join())
  );
}

function isSavedAnswer(value: unknown): value is SavedAnswer {
  const { sql, indexes } = (value ?? {}) as Partial<SavedAnswer>;
  return (
    typeof sql === "string" &&
    Array.isArray(indexes) &&
    indexes.every(
      (index) =>
        typeof index?.table === "string" &&
        Array.isArray(index.columns) &&
        index.columns.every((column) => typeof column === "string"),
    )
  );
}
