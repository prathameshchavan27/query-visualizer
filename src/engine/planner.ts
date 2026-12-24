// Lists every way to run a query, guesses what each would cost, and puts the
// cheapest first. It uses only statistics, so it can choose without running.

import { findIndexLookups, type IndexLookup } from "./access";
import type { BoundCondition, BoundQuery } from "./binder";
import { indexLevels } from "./btree";
import { columnsIn, conditionsOf } from "./conditions";
import { estimateRows, shareOfAll } from "./estimate";
import { executeQuery, type QueryResult } from "./executor";
import { createBuckets } from "./hashJoin";
import { executeJoin, findKey, joinMethods, type JoinMethod, type JoinResult, type TableSide } from "./join";
import type { TableStatistics } from "./statistics";
import type { Table } from "./storage";

export type Plan =
  | { kind: "scan"; lookup: IndexLookup | null }
  | { kind: "join"; method: JoinMethod; outerSide: TableSide };

/** The work a plan does, or is expected to do. */
export interface Work {
  /** Pages read one after another. */
  pages: number;
  /** Pages that an index points to, which means jumping around. */
  jumps: number;
  /**
   * Rows checked and comparisons between rows. A row stored in a hash table
   * counts twice, so building from the smaller table is cheaper.
   */
  rows: number;
}

export interface PlanOption extends Work {
  plan: Plan;
  cost: number;
}

/** The same as PostgreSQL's default settings. Only the ratios matter. */
export const COSTS = { page: 1, jump: 4, row: 0.01 };

export const costOf = ({ pages, jumps, rows }: Work) =>
  pages * COSTS.page + jumps * COSTS.jump + rows * COSTS.row;

export function planQuery(
  query: BoundQuery,
  statisticsOf: (table: Table) => TableStatistics,
): PlanOption[] {
  const { matching } = estimateRows(query, statisticsOf);
  const sorts = query.orderBy.length > 0;
  const part = partNeeded(query, matching);

  const options = query.join
    ? joinPlans(query, statisticsOf, part)
    : scanPlans(query, statisticsOf, part);
  const sorting = sorts ? sortComparisons(matching) : 0;
  return options
    .map(([plan, work]) => {
      const total = { ...work, rows: work.rows + sorting };
      return { plan, ...total, cost: costOf(total) };
    })
    .sort((a, b) => a.cost - b.cost);
}

/**
 * How much of the work is expected to be done, from 0 to 1. LIMIT can stop it
 * early, unless every match must be sorted first.
 */
export function partNeeded({ limit, orderBy }: BoundQuery, matching: number): number {
  return limit === null || orderBy.length > 0 || matching <= limit ? 1 : limit / matching;
}

type Option = [Plan, Work];

function scanPlans(
  query: BoundQuery,
  statisticsOf: (table: Table) => TableStatistics,
  part: number,
): Option[] {
  const { table } = query;
  const { columns } = statisticsOf(table);
  const fullScan: Option = [
    { kind: "scan", lookup: null },
    { pages: someOf(table.pages.length, part), jumps: 0, rows: table.rowCount * part },
  ];

  const searches = findIndexLookups(query).map((lookup): Option => {
    const { index, key } = lookup;
    const conditions = key.map((value, i): BoundCondition => ({
      kind: "compare",
      operator: "=",
      left: { kind: "column", index: index.columns[i]! },
      right: { kind: "literal", value },
    }));
    const rows = table.rowCount * shareOfAll(conditions, columns) * part;
    const levels = indexLevels(index);
    const leaves = levels.at(-1)!.length;
    const leavesRead = Math.max(1, Math.ceil((leaves * rows) / Math.max(1, table.rowCount)));
    const indexPages = levels.length - 1 + leavesRead;
    const jumps = part === 0 ? 0 : indexPages + pagesHolding(rows, table.pages.length);
    return [{ kind: "scan", lookup }, { pages: 0, jumps, rows }];
  });
  return [fullScan, ...searches];
}

function joinPlans(
  query: BoundQuery,
  statisticsOf: (table: Table) => TableStatistics,
  part: number,
): Option[] {
  const sides = joinSides(query, statisticsOf);
  const columns = [sides.left, sides.right].flatMap(({ table }) => statisticsOf(table).columns);
  const leftWidth = query.table.columns.length;

  const key = findKey(query, "left");
  const sameKey = key
    ? sides.left.kept *
      sides.right.kept *
      shareOfAll([{
        kind: "compare",
        operator: "=",
        left: { kind: "column", index: key.outer },
        right: { kind: "column", index: leftWidth + key.inner },
      }], columns)
    : 0;

  return joinMethods(query).flatMap((method) =>
    // A merge join does the same work either way round.
    (method === "merge" ? (["left"] as const) : (["left", "right"] as const)).map(
      (outerSide): Option => {
        const outer = sides[outerSide];
        const inner = sides[outerSide === "left" ? "right" : "left"];
        return [{ kind: "join", method, outerSide }, joinWork(method, outer, inner, sameKey, part)];
      },
    ),
  );
}

export interface Side {
  table: Table;
  name: string;
  /** Conditions on this table alone. */
  conditions: BoundCondition[];
  /** Rows expected to meet them. */
  kept: number;
}

export function joinSides(
  query: BoundQuery,
  statisticsOf: (table: Table) => TableStatistics,
): Record<TableSide, Side> {
  const join = query.join!;
  const columns = [query.table, join.table].flatMap((table) => statisticsOf(table).columns);
  const leftWidth = query.table.columns.length;
  const side = ({ table, name }: { table: Table; name: string }, isLeft: boolean): Side => {
    const conditions = conditionsOf(query).filter((condition) => {
      const used = columnsIn(condition);
      return used.length > 0 && used.every((i) => i < leftWidth === isLeft);
    });
    return { table, name, conditions, kept: table.rowCount * shareOfAll(conditions, columns) };
  };
  return { left: side(query, true), right: side(join, false) };
}

function joinWork(
  method: JoinMethod,
  outer: Side,
  inner: Side,
  sameKey: number,
  part: number,
): Work {
  const [outerPages, innerPages] = [outer.table.pages.length, inner.table.pages.length];
  const [outerRows, innerRows] = [outer.table.rowCount, inner.table.rowCount];
  switch (method) {
    case "nestedLoop":
      return {
        // The inner pages stay in memory after the first pass.
        pages: someOf(outerPages, part) + someOf(innerPages, Math.min(1, outer.kept * part)),
        jumps: 0,
        rows: (outerRows + outer.kept * innerRows) * part,
      };
    case "hash": {
      const perBucket = inner.kept / createBuckets(innerRows).length;
      const comparisons = sameKey + outer.kept * perBucket;
      return {
        pages: innerPages + someOf(outerPages, part),
        jumps: 0,
        rows: innerRows + inner.kept + (outerRows + comparisons) * part,
      };
    }
    case "merge":
      return {
        pages: outerPages + innerPages,
        jumps: 0,
        rows:
          outerRows + innerRows +
          sortComparisons(outer.kept) + sortComparisons(inner.kept) +
          (outer.kept + inner.kept + sameKey) * part,
      };
  }
}

/** Part of a number of pages. A page cannot be read in part. */
const someOf = (pages: number, part: number) => Math.min(pages, Math.ceil(pages * part));

const sortComparisons = (rows: number) => rows * Math.log2(Math.max(1, rows));

/**
 * How many pages hold at least one of some rows spread at random. Each row has
 * a chance of `1 / pages` to be on a given page, so a few rows need about a
 * page each, and many rows need nearly every page.
 */
function pagesHolding(rows: number, pages: number): number {
  return pages === 0 ? 0 : pages * (1 - (1 - 1 / pages) ** rows);
}

export type PlanRun =
  | { kind: "scan"; result: QueryResult }
  | { kind: "join"; result: JoinResult };

export function runPlan(query: BoundQuery, plan: Plan): PlanRun {
  return plan.kind === "scan"
    ? { kind: "scan", result: executeQuery(query, plan.lookup) }
    : { kind: "join", result: executeJoin(query, plan) };
}

/** What a finished run really cost. */
export function measureWork(run: PlanRun): Work {
  const work: Work = { pages: 0, jumps: 0, rows: 0 };
  const { result } = run;
  for (const step of result.steps) {
    switch (step.kind) {
      case "readPage":
        if (run.kind === "scan" && run.result.lookup) work.jumps += 1;
        else work.pages += 1;
        break;
      case "readIndexPage":
        work.jumps += 1;
        break;
      case "readOuterPage":
      case "readInnerPage":
        work.pages += 1;
        break;
      case "sort":
      case "sortSide":
        work.rows += step.comparisons;
        break;
      case "hashInnerRow":
        work.rows += step.place ? 2 : 1;
        break;
      case "startProbe":
      case "returnRow":
        break;
      default:
        work.rows += 1;
    }
  }
  if (run.kind === "join" && run.result.detail.method === "merge") {
    // Its steps record pages, not each row checked while reading them.
    work.rows += run.result.outer.table.rowCount + run.result.inner.table.rowCount;
  }
  return work;
}
