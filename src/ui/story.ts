// The large sentence at the top of each step, written for the query on screen.

import type { BoundQuery, Plan, PlanOption } from "../engine";
import { describeWork } from "./describe";
import { describeJoinEnd } from "./describeJoin";
import { columnNames } from "./describePlan";
import { formatCondition } from "./formatCondition";
import { planId } from "./planNames";
import { verdict } from "./race";
import type { Run } from "./run";

const list = (items: readonly string[]) =>
  items.length < 2 ? items.join() : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** What the query asks for. */
export function storyRead(query: BoundQuery): string {
  const { table, name, join, columns, where, orderBy, limit } = query;
  const names = columnNames(query);
  const everything = columns.length === names.length;
  const wanted = everything
    ? "every column"
    : columns.length > 4
      ? `${columns.length} columns`
      : list(columns.map(({ index }) => names[index]!));

  let text = `You are asking for ${wanted} `;
  if (join) {
    // An alias such as `users u` is not clear on its own.
    const called = (side: { table: { name: string }; name: string }) =>
      side.name === side.table.name ? side.name : `${side.table.name} (called ${side.name})`;
    text += `from ${called({ table, name })} and ${called(join)}, matching rows where ${formatCondition(join.on, names)}.`;
    if (where) text += ` Keep only those where ${formatCondition(where, names)}.`;
  } else {
    text += `from the ${table.name} table, `;
    text += where ? `but only for rows where ${formatCondition(where, names)}.` : "for every row.";
  }
  if (orderBy.length > 0) {
    const keys = orderBy.map(
      ({ index, direction }) => names[index]! + (direction === "desc" ? ", largest first" : ""),
    );
    text += ` Sort them by ${keys.join(", then by ")}.`;
  }
  if (limit !== null) text += ` Stop after ${limit === 1 ? "1 row" : `${limit.toLocaleString("en")} rows`}.`;
  return text;
}

/** A method's name inside a sentence. */
function inSentence(plan: Plan): string {
  if (plan.kind === "scan") {
    return plan.lookup ? `the index on ${plan.lookup.index.columnNames.join(", ")}` : "a full scan";
  }
  return { nestedLoop: "a nested loop", hash: "a hash join", merge: "a merge join" }[plan.method];
}

function sidesOf(plan: Extract<Plan, { kind: "join" }>, query: BoundQuery) {
  const [left, right] = [query.name, query.join!.name];
  return plan.outerSide === "left" ? { outer: left, inner: right } : { outer: right, inner: left };
}

/** How a method works, in one sentence. */
export function howItWorks(plan: Plan, query: BoundQuery): string {
  if (plan.kind === "scan") {
    if (!plan.lookup) return `A full scan reads every page of ${query.table.name} and checks each row.`;
    const columns = plan.lookup.index.columnNames;
    return `The index keeps every ${columns.join(", then ")} in order, so the database can go straight to the rows it needs.`;
  }
  const { outer, inner } = sidesOf(plan, query);
  switch (plan.method) {
    case "nestedLoop":
      return `A nested loop takes the rows of ${outer} one at a time, and compares each with every row of ${inner}.`;
    case "hash":
      return `A hash join first puts the rows of ${inner} into numbered buckets. Then each row of ${outer} has to look in only one bucket.`;
    case "merge":
      return `A merge join sorts ${outer} and ${inner} by the column that must match, then walks down both lists together.`;
  }
}

/** Which method is used and why. `options` has the cheapest first. */
export function storyChoose(
  query: BoundQuery,
  options: readonly PlanOption[],
  selected: PlanOption,
): string {
  const how = howItWorks(selected.plan, query);
  const cheapest = options[0]!;
  if (options.length === 1) return `There is only one way to run this query. ${how}`;

  const name = ({ plan }: PlanOption) => inSentence(plan);
  if (selected !== cheapest) {
    return `You chose ${name(selected)}. The database would pick ${name(cheapest)}, ${compare(cheapest, selected)}. ${how}`;
  }
  // The same join with the tables swapped is a less interesting rival.
  const kind = ({ plan }: PlanOption) => (plan.kind === "join" ? plan.method : planId(plan));
  const rival = options.find((option) => kind(option) !== kind(selected)) ?? options[1]!;
  return `The database picks ${name(selected)}, ${compare(selected, rival)} than ${name(rival)}. ${how}`;
}

function compare(a: PlanOption, b: PlanOption): string {
  const times = b.cost / a.cost;
  return times >= 2
    ? `which should be about ${Math.round(times).toLocaleString("en")} times cheaper`
    : "which should be a little cheaper";
}

/** LIMIT can end a run early, unless all the rows must be sorted first. */
function stopsEarly({ limit, orderBy }: BoundQuery): string {
  if (limit === null || orderBy.length > 0) return "";
  return ` It can stop as soon as it has ${limit === 1 ? "1 row" : `${limit.toLocaleString("en")} rows`}, because of LIMIT.`;
}

/** What to watch for while it runs. */
export function storyRun(run: Run, query: BoundQuery, plan: Plan): string {
  return run.kind === "race"
    ? "Both sides look for the same rows, and read one page at a time. The first to finish wins."
    : howItWorks(plan, query) + stopsEarly(query);
}

export function storyResult(run: Run): string {
  switch (run.kind) {
    case "single": return describeWork(run.result, run.table);
    case "join": return describeJoinEnd(run.result);
    case "race": return verdict(run.indexRun, run.scanRun, run.table);
  }
}
