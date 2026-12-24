// Joins two tables, using one of three methods.

import type { BoundCondition, BoundQuery } from "./binder";
import { evaluate, limit, sort } from "./executor";
import { createBuckets, hashJoin, type Bucket } from "./hashJoin";
import type { FoundPair, JoinKey, JoinSide, JoinStep, JoinWork } from "./joinWork";
import { mergeJoin, type SortedSides } from "./mergeJoin";
import { nestedLoopJoin } from "./nestedLoopJoin";
import type { Column } from "./storage";
import type { Row } from "./values";

export type JoinMethod = "nestedLoop" | "hash" | "merge";
export type TableSide = "left" | "right";

export interface JoinOptions {
  method?: JoinMethod;
  /** Which table is the outer one. The FROM table is on the left. */
  outerSide?: TableSide;
  maxComparisons?: number;
}

export interface JoinResult {
  columns: Column[];
  rows: Row[];
  steps: JoinStep[];
  outer: JoinSide;
  inner: JoinSide;
  /** Outer rows that were looked up in the inner table. */
  outerRowsKept: number;
  /** Comparisons between the two tables, not those used for sorting. */
  comparisons: number;
  stopped: JoinWork["stopped"];
  /** False if LIMIT, or a stop, ended the join before its last row. */
  complete: boolean;
  /** What a full nested loop needs, with the better table outside. */
  nestedLoopComparisons: number;
  /** What the method built along the way. */
  detail:
    | { method: "nestedLoop" }
    | { method: "hash"; buckets: Bucket[]; keyNames: KeyNames }
    | { method: "merge"; sorted: SortedSides; keyNames: KeyNames };
}

export interface KeyNames {
  outer: string;
  inner: string;
}

/** Every comparison is recorded, so a huge join would fill the memory. */
export const MAX_COMPARISONS = 200_000;

/** Hash and merge joins need a condition that two columns are equal. */
export function joinMethods(query: BoundQuery): JoinMethod[] {
  return findKey(query, "left") ? ["nestedLoop", "hash", "merge"] : ["nestedLoop"];
}

export function executeJoin(query: BoundQuery, options: JoinOptions = {}): JoinResult {
  const { method = "nestedLoop", outerSide = "left", maxComparisons = MAX_COMPARISONS } = options;
  const work = prepare(query, outerSide, maxComparisons);
  const { outer, inner, steps } = work;
  const [found, detail] = start(query, work, method, outerSide);

  let complete = false;
  function* tracked() {
    yield* found;
    complete = work.stopped === null;
  }
  let pairs: Generator<FoundPair> = tracked();
  // Sorting only some of the matches would put the wrong rows first.
  if (query.orderBy.length > 0) {
    pairs = sort(pairs, query.orderBy, steps, () => work.stopped === null);
  }
  if (query.limit !== null) pairs = limit(pairs, query.limit);

  const rows: Row[] = [];
  for (const { outer, inner, row } of pairs) {
    steps.push({ kind: "returnRow", outer, inner });
    rows.push(query.columns.map((column) => row[column.index]!));
  }

  return {
    columns: query.columns.map(({ name, type }) => ({ name, type })),
    rows,
    steps,
    outer,
    inner,
    outerRowsKept: work.outerRowsKept,
    comparisons: work.comparisons,
    stopped: work.stopped,
    complete,
    nestedLoopComparisons: nestedLoopCost(work),
    detail,
  };
}

function nestedLoopCost({ outer, inner, keepsOuter, keepsInner }: JoinWork): number {
  const kept = ({ table }: JoinSide, keeps: (row: Row) => boolean) =>
    table.pages.reduce((sum, page) => sum + page.rows.filter(keeps).length, 0);
  return Math.min(
    kept(outer, keepsOuter) * inner.table.rowCount,
    kept(inner, keepsInner) * outer.table.rowCount,
  );
}

function start(
  query: BoundQuery,
  work: JoinWork,
  method: JoinMethod,
  outerSide: TableSide,
): [Generator<FoundPair>, JoinResult["detail"]] {
  if (method === "nestedLoop") return [nestedLoopJoin(work), { method }];

  const key = findKey(query, outerSide);
  if (!key) throw new Error(`A ${method} join needs two columns that must be equal`);
  const keyNames = {
    outer: work.outer.table.columns[key.outer]!.name,
    inner: work.inner.table.columns[key.inner]!.name,
  };
  if (method === "hash") {
    const buckets = createBuckets(work.inner.table.rowCount);
    return [hashJoin(work, key, buckets), { method, buckets, keyNames }];
  }
  const sorted: SortedSides = { outer: [], inner: [] };
  return [mergeJoin(work, key, sorted), { method, sorted, keyNames }];
}

/** Sorts the conditions by which table's row is needed to test them. */
function prepare(query: BoundQuery, outerSide: TableSide, maxComparisons: number): JoinWork {
  if (!query.join) throw new Error("This query has no JOIN");
  const left: JoinSide = { table: query.table, name: query.name };
  const right: JoinSide = { table: query.join.table, name: query.join.name };
  const [outer, inner] = outerSide === "left" ? [left, right] : [right, left];

  const nulls = (side: JoinSide): Row => side.table.columns.map(() => null);
  const [noOuterRow, noInnerRow] = [nulls(outer), nulls(inner)];
  const combine = (outerRow: Row, innerRow: Row): Row =>
    outerSide === "left" ? [...outerRow, ...innerRow] : [...innerRow, ...outerRow];

  const leftWidth = left.table.columns.length;
  const outerOnly: BoundCondition[] = [];
  const innerOnly: BoundCondition[] = [];
  const both: BoundCondition[] = [];
  for (const condition of conditionsOf(query)) {
    const sides = columnsIn(condition).map((i) => (i < leftWidth ? "left" : "right"));
    if (sides.every((side) => side === outerSide)) outerOnly.push(condition);
    else if (sides.every((side) => side !== outerSide)) innerOnly.push(condition);
    else both.push(condition);
  }
  const allTrue = (conditions: BoundCondition[], row: Row) =>
    conditions.every((condition) => evaluate(condition, row) === true);
  const afterOuter = [...innerOnly, ...both];

  return {
    outer,
    inner,
    keepsOuter: (row) => allTrue(outerOnly, combine(row, noInnerRow)),
    keepsInner: (row) => allTrue(innerOnly, combine(noOuterRow, row)),
    join(outerRow, innerRow) {
      const row = combine(outerRow, innerRow);
      return allTrue(afterOuter, row) ? row : null;
    },
    steps: [],
    outerRowsKept: 0,
    comparisons: 0,
    maxComparisons,
    stopped: null,
  };
}

/** The first condition of the form `a.x = b.y`, with a column from each table. */
function findKey(query: BoundQuery, outerSide: TableSide): JoinKey | null {
  const leftWidth = query.table.columns.length;
  for (const condition of query.join ? conditionsOf(query) : []) {
    if (condition.kind !== "compare" || condition.operator !== "=") continue;
    const { left: a, right: b } = condition;
    if (a.kind !== "column" || b.kind !== "column") continue;
    const first = Math.min(a.index, b.index);
    const second = Math.max(a.index, b.index);
    if (first >= leftWidth || second < leftWidth) continue; // Both from one table.
    return outerSide === "left"
      ? { outer: first, inner: second - leftWidth }
      : { outer: second - leftWidth, inner: first };
  }
  return null;
}

/** An inner join treats ON and WHERE alike: a pair must meet all of both. */
function conditionsOf(query: BoundQuery): BoundCondition[] {
  return [query.join!.on, ...(query.where ? [query.where] : [])].flatMap(parts);
}

/** Splits `a AND b AND c`, since each part must be true on its own. */
function parts(condition: BoundCondition): BoundCondition[] {
  return condition.kind === "and"
    ? [...parts(condition.left), ...parts(condition.right)]
    : [condition];
}

function columnsIn(condition: BoundCondition): number[] {
  switch (condition.kind) {
    case "compare":
      return [condition.left, condition.right].flatMap((side) =>
        side.kind === "column" ? [side.index] : [],
      );
    case "isNull":
      return condition.operand.kind === "column" ? [condition.operand.index] : [];
    case "not":
      return columnsIn(condition.condition);
    case "and":
    case "or":
      return [...columnsIn(condition.left), ...columnsIn(condition.right)];
  }
}
