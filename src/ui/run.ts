// A finished run, as the screen keeps it.

import {
  costOf,
  measureWork,
  type JoinResult,
  type PlanRun,
  type QueryResult,
  type Table,
} from "../engine";

export type Run = { id: number; sql: string } & (
  | { kind: "single"; table: Table; planId: string; result: QueryResult }
  | { kind: "join"; planId: string; result: JoinResult }
  | { kind: "race"; table: Table; indexRun: QueryResult; scanRun: QueryResult }
);

/** The run as the planner sees it. Null for a race, which runs two plans. */
export function toPlanRun(run: Run | null): PlanRun | null {
  if (!run || run.kind === "race") return null;
  return run.kind === "join"
    ? { kind: "join", result: run.result }
    : { kind: "scan", result: run.result };
}

/** Null if the run stopped early, because its cost would mean nothing. */
export function actualCost(run: PlanRun): number | null {
  if (run.kind === "join" && run.result.stopped) return null;
  return costOf(measureWork(run));
}
