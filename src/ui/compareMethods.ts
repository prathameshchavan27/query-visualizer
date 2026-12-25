// Runs the other method too, so that the last step can show real numbers for both.

import { costOf, measureWork, runPlan, type BoundQuery, type Plan, type PlanOption, type PlanRun } from "../engine";
import { count } from "./describe";
import { formatCost } from "./formatCost";
import { inSentence, planId } from "./planNames";
import { toPlanRun, type Run } from "./run";

export interface Measured {
  plan: Plan;
  pages: number;
  rows: number;
  /** Null if the run was too big to finish. */
  cost: number | null;
  /** The comparisons a run that was too big would have needed. */
  needed: number | null;
}

/**
 * The most interesting method to compare with: the cheapest one, or if that is
 * the one in use, the next that works differently. The same join with its
 * tables swapped is less interesting.
 */
export function rivalOf(options: readonly PlanOption[], selected: PlanOption): PlanOption | null {
  if (selected !== options[0]) return options[0] ?? null;
  const kind = ({ plan }: PlanOption) => (plan.kind === "join" ? plan.method : planId(plan));
  return options.find((option) => kind(option) !== kind(selected)) ?? options[1] ?? null;
}

function measure(plan: Plan, run: PlanRun): Measured {
  const work = measureWork(run);
  const stopped = run.kind === "join" ? run.result.stopped : null;
  return {
    plan,
    pages: work.pages + work.jumps,
    rows: work.rows,
    cost: stopped ? null : costOf(work),
    needed: stopped?.comparisons ?? null,
  };
}

/** What this run did, then what the other method does. A race has both already. */
export function compareMethods(
  query: BoundQuery,
  options: readonly PlanOption[],
  selected: PlanOption,
  run: Run,
): Measured[] {
  if (run.kind === "race") {
    return [run.indexRun, run.scanRun].map((result) =>
      measure({ kind: "scan", lookup: result.lookup }, { kind: "scan", result }),
    );
  }
  const mine = measure(selected.plan, toPlanRun(run)!);
  const rival = rivalOf(options, selected);
  return rival ? [mine, measure(rival.plan, runPlan(query, rival.plan))] : [mine];
}

const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** One sentence on how the two compare. */
export function describeComparison(mine: Measured, other: Measured): string {
  const [name, otherName] = [inSentence(mine.plan), capital(inSentence(other.plan))];
  if (other.cost === null) {
    return mine.cost === null
      ? "Both methods are too much work to finish here."
      : `${otherName} is too much work to finish here. It needs ${count(other.needed!, "comparison")}.`;
  }
  if (mine.cost === null) return `${otherName} can finish this, at a cost of ${formatCost(other.cost)}.`;

  const [low, high] = [mine, other].sort((a, b) => a.cost! - b.cost!) as [Measured, Measured];
  if (high.cost! < low.cost! * 1.05) return `${otherName} costs about the same as ${name}.`;
  const times = high.cost! / low.cost!;
  const size = low.cost === 0 || times < 1.95 ? "more" : `about ${Math.round(times).toLocaleString("en")} times as much`;
  const text = `${capital(inSentence(high.plan))} costs ${size}${size === "more" ? " than" : " as"} ${inSentence(low.plan)}.`;
  // The pages alone would point to the other method.
  return high.pages < low.pages
    ? `${text} It reads fewer pages, but it has to jump between them, and a jump costs more than reading the next page.`
    : text;
}
