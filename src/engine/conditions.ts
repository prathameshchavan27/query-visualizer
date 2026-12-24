// Helpers for taking conditions apart.

import type { BoundCondition, BoundQuery } from "./binder";

/**
 * The conditions that must all be true for a result row. An inner join treats
 * ON and WHERE alike: a pair must meet all of both.
 */
export function conditionsOf(query: BoundQuery): BoundCondition[] {
  return [query.join?.on, query.where].flatMap((condition) => (condition ? parts(condition) : []));
}

/** Splits `a AND b AND c`, since each part must be true on its own. */
function parts(condition: BoundCondition): BoundCondition[] {
  return condition.kind === "and"
    ? [...parts(condition.left), ...parts(condition.right)]
    : [condition];
}

/** Positions of the columns that a condition uses. */
export function columnsIn(condition: BoundCondition): number[] {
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
