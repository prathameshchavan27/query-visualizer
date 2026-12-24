// The words shown in each box of the plan tree.

import type { BoundQuery, PlanNode, RowCount } from "../engine";
import { formatCondition } from "./formatCondition";
import { formatRows } from "./formatEstimate";

/** The name of each column position, with its table's name in a join. */
export function columnNames({ table, name, join }: BoundQuery): string[] {
  if (!join) return table.columns.map((column) => column.name);
  return [{ table, name }, join].flatMap((side) =>
    side.table.columns.map((column) => `${side.name}.${column.name}`),
  );
}

export function describeStep({ step }: PlanNode, names: readonly string[]): string {
  switch (step.kind) {
    case "fullScan": return `Full scan of ${step.table}`;
    case "indexSearch": return `Index search on ${step.index}`;
    case "hash": return "Build a hash table";
    case "sortByKey": return `Sort ${step.table} by the join column`;
    case "join": return { nestedLoop: "Nested loop join", hash: "Hash join", merge: "Merge join" }[step.method];
    case "sort": {
      const keys = step.keys.map(({ index, direction }) =>
        direction === "desc" ? `${names[index]} DESC` : names[index],
      );
      return `Sort by ${keys.join(", ")}`;
    }
    case "limit": return `Stop after ${step.count.toLocaleString("en")} ${step.count === 1 ? "row" : "rows"}`;
  }
}

/** The conditions a step uses, one line each. */
export function describeConditions({ step, conditions }: PlanNode, names: readonly string[]): string[] {
  const text = (list: PlanNode["conditions"]) =>
    list.map((condition) => formatCondition(condition, names)).join(" AND ");
  const lines: string[] = [];
  if (step.kind === "indexSearch") lines.push(`Look for ${text(step.lookFor)}`);
  if (conditions.length > 0) lines.push(`${step.kind === "join" ? "Match" : "Keep"} ${text(conditions)}`);
  return lines;
}

export function describeCount({ rows, passes }: RowCount): string {
  const number = `${formatRows(rows)} ${rows > 0 && Math.round(rows) <= 1 ? "row" : "rows"}`;
  if (passes === undefined) return number;
  return `${number} × ${formatRows(passes)} ${passes > 0 && Math.round(passes) <= 1 ? "pass" : "passes"}`;
}

const total = ({ rows, passes = 1 }: RowCount) => rows * passes;

/**
 * Says how far off a guess was, or null if it was close enough. Small counts
 * are left out, because being wrong by a few rows changes nothing.
 */
export function describeMiss(estimate: RowCount, actual: RowCount): string | null {
  const [guess, real] = [total(estimate), total(actual)];
  if (Math.abs(guess - real) < 20) return null;
  const [low, high] = guess < real ? [guess, real] : [real, guess];
  if (high < low * 1.95) return null;
  const direction = guess < real ? "low" : "high";
  if (low < 1) return `Guess far too ${direction}`;
  const times = (high / low).toLocaleString("en", { maximumSignificantDigits: 2 });
  return `Guess ${times} times too ${direction}`;
}
