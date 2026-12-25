// The engine's public entry point. The UI imports only from this file.

export interface Stage {
  name: string;
  job: string;
  ready: boolean;
}

/** The stages a query passes through, in order. */
export const stages: readonly Stage[] = [
  { name: "Parser", job: "Turns SQL text into structured data", ready: true },
  { name: "Planner", job: "Picks the cheapest way to run it", ready: true },
  { name: "Engine", job: "Runs it and records every step", ready: true },
  { name: "Animation", job: "Plays the steps back", ready: true },
];

export { findIndexInWrongOrder, findIndexLookups, type IndexLookup } from "./access";
export {
  createIndex,
  indexLevels,
  type Index,
  type IndexPage,
  type InsertStep,
} from "./btree";
export {
  bindQuery,
  type BoundCondition,
  type BoundOperand,
  type BoundQuery,
} from "./binder";
export {
  challenges,
  judge,
  measureBaseline,
  type Baseline,
  type Challenge,
  type Verdict,
} from "./challenges";
export { estimateRows, type Estimate } from "./estimate";
export { executeQuery, type QueryResult, type Step } from "./executor";
export {
  executeJoin,
  joinMethods,
  type JoinMethod,
  type JoinResult,
  type TableSide,
} from "./join";
export type { JoinSide, JoinStep, KeyedRow } from "./joinWork";
export { parseQuery } from "./parser";
export {
  COSTS,
  costOf,
  measureWork,
  planQuery,
  runPlan,
  type Plan,
  type PlanOption,
  type PlanRun,
} from "./planner";
export { countRows, planTree, type PlanNode, type RowCount } from "./planTree";
export { QueryError } from "./queryError";
export type { Condition, Operand, Query } from "./query";
export { createSampleTables } from "./sampleData";
export {
  collectStatistics,
  type ColumnStatistics,
  type TableStatistics,
} from "./statistics";
export {
  createTable,
  insertRow,
  type Column,
  type Page,
  type RowId,
  type Table,
} from "./storage";
export { formatKey, PAGE_BYTES, type Key, type Row, type Value } from "./values";
