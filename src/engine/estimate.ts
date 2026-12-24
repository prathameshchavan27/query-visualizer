// Guesses how many rows a query will find, using only statistics. A share is a
// number from 0 to 1: the part of all rows, or pairs of rows, that is kept.

import type { BoundCondition, BoundOperand, BoundQuery } from "./binder";
import { conditionsOf } from "./conditions";
import { evaluate } from "./executor";
import type { ComparisonOperator } from "./query";
import type { ColumnStatistics, TableStatistics } from "./statistics";
import type { Table } from "./storage";
import type { Value } from "./values";

export interface Estimate {
  /** Rows in the table, or pairs of rows in a join. */
  candidates: number;
  /** Conditions joined by AND, each with the share of rows it keeps. */
  parts: EstimatePart[];
  /** Rows that meet every condition. */
  matching: number;
  /** The same, but no more than LIMIT. */
  returned: number;
}

export interface EstimatePart {
  /** Usually one. Two limits on the same column are judged together. */
  conditions: BoundCondition[];
  share: number;
}

/** Used when statistics cannot help, such as for `a.x < b.y`. */
const UNKNOWN_SHARE = 1 / 3;

export function estimateRows(
  query: BoundQuery,
  statisticsOf: (table: Table) => TableStatistics,
): Estimate {
  const tables = [query.table, ...(query.join ? [query.join.table] : [])].map(statisticsOf);
  const columns = tables.flatMap((table) => table.columns);
  const candidates = tables.reduce((product, table) => product * table.rowCount, 1);

  // Treat the conditions as unrelated, so their shares multiply. When they are
  // related, as city and state would be, the result is too low.
  const parts = estimateParts(conditionsOf(query), columns);
  const matching = parts.reduce((rows, { share }) => rows * share, candidates);
  return {
    candidates,
    parts,
    matching,
    returned: query.limit === null ? matching : Math.min(matching, query.limit),
  };
}

function estimateParts(
  conditions: BoundCondition[],
  columns: ColumnStatistics[],
): EstimatePart[] {
  return groupRanges(conditions).map((group) => ({
    conditions: group,
    share: shareOfRange(group, columns),
  }));
}

/** The share of rows, or pairs, that meet all of the conditions. */
export function shareOfAll(conditions: BoundCondition[], columns: ColumnStatistics[]): number {
  return estimateParts(conditions, columns).reduce((product, { share }) => product * share, 1);
}

/** Puts conditions such as `age > 20` and `age < 30` together. */
function groupRanges(conditions: BoundCondition[]): BoundCondition[][] {
  const groups: BoundCondition[][] = [];
  const byColumn = new Map<number, BoundCondition[]>();
  for (const condition of conditions) {
    const limit = condition.kind === "compare" ? toLimit(condition) : null;
    const isRange = limit !== null && limit.operator !== "=" && limit.operator !== "!=";
    const group = isRange ? byColumn.get(limit.column) : undefined;
    if (group) {
      group.push(condition);
      continue;
    }
    const newGroup = [condition];
    groups.push(newGroup);
    if (isRange) byColumn.set(limit.column, newGroup);
  }
  return groups;
}

/**
 * If 70% of rows pass one limit and 50% pass the other, then at least 20% pass
 * both. For limits on opposite ends of one column, it is exactly that.
 */
function shareOfRange(conditions: BoundCondition[], columns: ColumnStatistics[]): number {
  const [first, ...others] = conditions;
  if (others.length === 0) return shareOf(first!, columns);

  const above: number[] = [];
  const below: number[] = [];
  let known = 1;
  for (const condition of conditions) {
    const limit = condition.kind === "compare" ? toLimit(condition)! : null;
    if (!limit) continue;
    known = 1 - nullShare(columns[limit.column]!);
    (limit.operator.startsWith(">") ? above : below).push(shareOf(condition, columns));
  }
  // Among limits in the same direction, only the strictest one matters.
  return clamp(Math.min(known, ...above) + Math.min(known, ...below) - known);
}

/** `negated` means the share for which the condition is false, not unknown. */
function shareOf(
  condition: BoundCondition,
  columns: ColumnStatistics[],
  negated = false,
): number {
  switch (condition.kind) {
    case "not":
      return shareOf(condition.condition, columns, !negated);
    case "and":
    case "or": {
      const left = shareOf(condition.left, columns, negated);
      const right = shareOf(condition.right, columns, negated);
      // NOT (a AND b) is the same as NOT a OR NOT b, and the other way round.
      const needsBoth = (condition.kind === "and") !== negated;
      return needsBoth ? left * right : left + right - left * right;
    }
    case "isNull": {
      if (condition.operand.kind === "literal") {
        return (evaluate(condition, []) === true) !== negated ? 1 : 0;
      }
      const nulls = nullShare(columns[condition.operand.index]!);
      return condition.negated !== negated ? 1 - nulls : nulls;
    }
    case "compare": {
      const operator = negated ? OPPOSITE[condition.operator] : condition.operator;
      return shareOfComparison({ ...condition, operator }, columns);
    }
  }
}

const OPPOSITE: Record<ComparisonOperator, ComparisonOperator> = {
  "=": "!=", "!=": "=", "<": ">=", ">=": "<", ">": "<=", "<=": ">",
};
const SWAPPED: Record<ComparisonOperator, ComparisonOperator> = {
  "=": "=", "!=": "!=", "<": ">", ">": "<", "<=": ">=", ">=": "<=",
};

type Comparison = Extract<BoundCondition, { kind: "compare" }>;

/** Reads `30 < age` as `age > 30`. Null if it is not a column and a value. */
function toLimit({ left, right, operator }: Comparison) {
  const limit = (column: BoundOperand, value: BoundOperand, operator: ComparisonOperator) =>
    column.kind === "column" && value.kind === "literal"
      ? { column: column.index, value: value.value, operator }
      : null;
  return limit(left, right, operator) ?? limit(right, left, SWAPPED[operator]);
}

function shareOfComparison(condition: Comparison, columns: ColumnStatistics[]): number {
  const limit = toLimit(condition);
  if (limit) return shareOfLimit(columns[limit.column]!, limit.operator, limit.value);

  const { left, right, operator } = condition;
  if (left.kind !== "column" || right.kind !== "column") {
    return evaluate(condition, []) === true ? 1 : 0; // Two values, as in 1 = 1.
  }
  const [a, b] = [columns[left.index]!, columns[right.index]!];
  const known = (1 - nullShare(a)) * (1 - nullShare(b));
  if (left.index === right.index) {
    return ["=", "<=", ">="].includes(operator) ? 1 - nullShare(a) : 0;
  }
  // Suppose each value on the side with fewer finds a partner on the other,
  // and that every value there is equally common.
  const equal = known / Math.max(1, a.distinctCount, b.distinctCount);
  if (operator === "=") return equal;
  return operator === "!=" ? known - equal : known * UNKNOWN_SHARE;
}

function shareOfLimit(stats: ColumnStatistics, operator: ComparisonOperator, value: Value): number {
  if (value === null || rowsIn(stats) === 0) return 0;
  const known = 1 - nullShare(stats);
  const equal = shareEqual(stats, value);
  const below = Math.min(shareBelow(stats, value), known - equal);
  switch (operator) {
    case "=": return equal;
    case "!=": return clamp(known - equal);
    case "<": return clamp(below);
    case "<=": return clamp(below + equal);
    case ">": return clamp(known - below - equal);
    case ">=": return clamp(known - below);
  }
}

function shareEqual(stats: ColumnStatistics, value: Exclude<Value, null>): number {
  const { common, rest } = stats;
  const known = common.find((entry) => entry.value === value);
  if (known) return known.rowCount / rowsIn(stats);
  if (rest.bounds.length === 0 || value < rest.bounds[0]! || value > rest.bounds.at(-1)!) return 0;
  // Suppose the other values are equally common.
  return rest.rowCount / rest.distinctCount / rowsIn(stats);
}

function shareBelow(stats: ColumnStatistics, value: Exclude<Value, null>): number {
  const { common, rest } = stats;
  const inCommon = common.reduce((sum, c) => sum + (c.value < value ? c.rowCount : 0), 0);
  return (inCommon + rest.rowCount * partBelow(rest.bounds, value)) / rowsIn(stats);
}

/** Finds the range that holds the value, and how far into it the value is. */
function partBelow(bounds: readonly Exclude<Value, null>[], value: Exclude<Value, null>): number {
  const ranges = bounds.length - 1;
  const i = bounds.findIndex((bound) => bound >= value);
  if (bounds.length === 0 || i === 0) return 0;
  if (i === -1) return 1;
  const [from, to] = [bounds[i - 1]!, bounds[i]!];
  const inside =
    typeof value === "number" && typeof from === "number" && typeof to === "number"
      ? (value - from) / (to - from)
      : value === to ? 1 : 0.5; // Text has no distances, so guess the middle.
  return (i - 1 + inside) / ranges;
}

const rowsIn = (stats: ColumnStatistics) =>
  stats.nullCount + stats.rest.rowCount + stats.common.reduce((sum, c) => sum + c.rowCount, 0);
const nullShare = (stats: ColumnStatistics) => stats.nullCount / Math.max(1, rowsIn(stats));
const clamp = (share: number) => Math.min(1, Math.max(0, share));
