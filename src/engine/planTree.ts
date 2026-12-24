// Shows a plan as a tree of steps. Rows start at the leaves, which read the
// tables, and each step passes what it keeps up to the one above it.

import type { BoundCondition, BoundQuery, BoundSortKey } from "./binder";
import { conditionsOf } from "./conditions";
import { estimateRows } from "./estimate";
import type { JoinMethod } from "./join";
import { joinSides, partNeeded, type Plan, type PlanRun } from "./planner";
import type { TableStatistics } from "./statistics";
import type { Table } from "./storage";

export interface RowCount {
  /** Rows passed up to the next step. In a repeated step, rows per pass. */
  rows: number;
  /** Set for the inner side of a nested loop, which is read again and again. */
  passes?: number;
}

export interface PlanNode {
  /** Unique within the tree. */
  id: string;
  step:
    | { kind: "fullScan"; table: string }
    | { kind: "indexSearch"; index: string; lookFor: BoundCondition[] }
    | { kind: "hash" }
    | { kind: "sortByKey"; table: string }
    | { kind: "join"; method: JoinMethod }
    | { kind: "sort"; keys: BoundSortKey[] }
    | { kind: "limit"; count: number };
  /** Conditions that rows must meet to get past this step. */
  conditions: BoundCondition[];
  estimate: RowCount;
  children: PlanNode[];
}

export function planTree(
  query: BoundQuery,
  plan: Plan,
  statisticsOf: (table: Table) => TableStatistics,
): PlanNode {
  const { matching, returned } = estimateRows(query, statisticsOf);
  const sorts = query.orderBy.length > 0;
  // Without a sort, LIMIT stops the steps below it once it has enough.
  const found = sorts ? matching : returned;

  let root =
    plan.kind === "scan"
      ? scanNode(query, plan, found)
      : joinNode(query, plan, found, partNeeded(query, matching), statisticsOf);
  if (sorts) {
    root = {
      id: "sort",
      step: { kind: "sort", keys: query.orderBy },
      conditions: [],
      estimate: { rows: matching },
      children: [root],
    };
  }
  if (query.limit !== null) {
    root = {
      id: "limit",
      step: { kind: "limit", count: query.limit },
      conditions: [],
      estimate: { rows: returned },
      children: [root],
    };
  }
  return root;
}

function scanNode(
  query: BoundQuery,
  { lookup }: Extract<Plan, { kind: "scan" }>,
  rows: number,
): PlanNode {
  const conditions = conditionsOf(query);
  const lookFor = conditions.filter((condition) => {
    if (!lookup || condition.kind !== "compare" || condition.operator !== "=") return false;
    const { left, right } = condition;
    const [column, literal] = left.kind === "column" ? [left, right] : [right, left];
    return (
      column.kind === "column" &&
      literal.kind === "literal" &&
      lookup.key.some((value, i) => lookup.index.columns[i] === column.index && value === literal.value)
    );
  });
  return {
    id: "scan",
    step: lookup
      ? { kind: "indexSearch", index: lookup.index.name, lookFor }
      : { kind: "fullScan", table: query.name },
    conditions: conditions.filter((condition) => !lookFor.includes(condition)),
    estimate: { rows },
    children: [],
  };
}

function joinNode(
  query: BoundQuery,
  { method, outerSide }: Extract<Plan, { kind: "join" }>,
  rows: number,
  part: number,
  statisticsOf: (table: Table) => TableStatistics,
): PlanNode {
  const sides = joinSides(query, statisticsOf);
  const outer = sides[outerSide];
  const inner = sides[outerSide === "left" ? "right" : "left"];
  const nested = method === "nestedLoop";

  const scan = (side: typeof outer, id: string, estimate: RowCount, filters = true): PlanNode => ({
    id,
    step: { kind: "fullScan", table: side.name },
    conditions: filters ? side.conditions : [],
    estimate,
    children: [],
  });
  const above = (node: PlanNode, id: string, step: PlanNode["step"]): PlanNode => ({
    id,
    step,
    conditions: [],
    estimate: node.estimate,
    children: [node],
  });

  // Merge must read and sort everything, but the others can stop early.
  const outerRows = outer.kept * (method === "merge" ? 1 : part);
  let outerNode = scan(outer, "outer", { rows: outerRows });
  // A nested loop tests the inner table's own conditions on each pair.
  let innerNode = nested
    ? scan(inner, "inner", passesOver(inner.table, outerRows), false)
    : scan(inner, "inner", { rows: inner.kept });
  if (method === "hash") innerNode = above(innerNode, "hash", { kind: "hash" });
  if (method === "merge") {
    outerNode = above(outerNode, "sortOuter", { kind: "sortByKey", table: outer.name });
    innerNode = above(innerNode, "sortInner", { kind: "sortByKey", table: inner.name });
  }

  const own = [...sides.left.conditions, ...sides.right.conditions];
  return {
    id: "join",
    step: { kind: "join", method },
    conditions: [
      ...conditionsOf(query).filter((condition) => !own.includes(condition)),
      ...(nested ? inner.conditions : []),
    ],
    estimate: { rows },
    children: [outerNode, innerNode],
  };
}

/** Less than one outer row means that LIMIT ends the first pass early. */
function passesOver({ rowCount }: Table, outerRows: number): RowCount {
  return { rows: rowCount * Math.min(1, outerRows), passes: Math.max(1, outerRows) };
}

/**
 * What each step really passed up, by node id. Null if the run stopped before
 * the end, because its counts would mean nothing.
 */
export function countRows(run: PlanRun): Map<string, RowCount> | null {
  const counts = new Map<string, RowCount>();
  const { result } = run;
  counts.set("limit", { rows: result.rows.length });
  for (const step of result.steps) {
    if (step.kind === "sort") counts.set("sort", { rows: step.rowCount });
  }

  if (run.kind === "scan") {
    const matched = run.result.steps.filter((step) => step.kind === "checkRow" && step.matched);
    counts.set("scan", { rows: matched.length });
    return counts;
  }

  const { stopped, detail, outerRowsKept, comparisons, steps } = run.result;
  if (stopped) return null;
  let pairs = 0;
  let hashed = 0;
  for (const step of steps) {
    if ("matched" in step && step.matched) pairs += 1;
    if (step.kind === "hashInnerRow" && step.place) hashed += 1;
    if (step.kind === "sortSide") {
      const isOuter = step.side === "outer";
      counts.set(isOuter ? "outer" : "inner", { rows: step.rowCount });
      counts.set(isOuter ? "sortOuter" : "sortInner", { rows: step.rowCount });
    }
  }
  counts.set("join", { rows: pairs });
  if (detail.method !== "merge") counts.set("outer", { rows: outerRowsKept });
  if (detail.method === "nestedLoop") {
    // LIMIT can cut the last pass short, so this is an average.
    counts.set("inner", { rows: comparisons / Math.max(1, outerRowsKept), passes: outerRowsKept });
  }
  if (detail.method === "hash") {
    counts.set("inner", { rows: hashed });
    counts.set("hash", { rows: hashed });
  }
  return counts;
}
