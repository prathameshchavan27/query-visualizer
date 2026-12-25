import type { BoundQuery, Plan } from "../engine";

/** Identifies a plan, so that a choice can carry over to the next query. */
export function planId(plan: Plan): string {
  if (plan.kind === "join") return `${plan.method} ${plan.outerSide}`;
  return plan.lookup ? `index ${plan.lookup.index.name}` : "full scan";
}

export function planName(plan: Plan, query: BoundQuery): string {
  if (plan.kind === "scan") {
    return plan.lookup ? `Index on ${plan.lookup.index.name}` : "Full scan";
  }
  const [left, right] = [query.name, query.join!.name];
  const [outer, inner] = plan.outerSide === "left" ? [left, right] : [right, left];
  switch (plan.method) {
    case "nestedLoop": return `Nested loop, ${outer} outside`;
    case "hash": return `Hash join, built from ${inner}`;
    case "merge": return "Merge join";
  }
}

/** A method's name inside a sentence. */
export function inSentence(plan: Plan): string {
  if (plan.kind === "scan") {
    return plan.lookup ? `the index on ${plan.lookup.index.columnNames.join(", ")}` : "a full scan";
  }
  return { nestedLoop: "a nested loop", hash: "a hash join", merge: "a merge join" }[plan.method];
}
