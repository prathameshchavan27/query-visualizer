// Ideas for what to do after a run.

import { findIndexLookups, fixedColumns, type BoundQuery, type PlanOption } from "../engine";
import { rivalOf } from "./compareMethods";
import { inSentence, planId } from "./planNames";
import type { Run } from "./run";

export type Idea =
  | { kind: "method"; planId: string; text: string }
  | { kind: "race"; text: string }
  | { kind: "index"; columns: string[]; text: string };

export function ideasFor(
  query: BoundQuery,
  options: readonly PlanOption[],
  selected: PlanOption,
  run: Run,
): Idea[] {
  const ideas: Idea[] = [];
  const rival = run.kind === "race" ? null : rivalOf(options, selected);
  if (rival) {
    ideas.push({ kind: "method", planId: planId(rival.plan), text: `Watch ${inSentence(rival.plan)} do it` });
  }
  if (!query.join && run.kind !== "race" && options.length > 1) {
    ideas.push({ kind: "race", text: "Race the index against a full scan" });
  }
  const columns = fixedColumns(query);
  if (columns.length > 0 && findIndexLookups(query).length === 0) {
    ideas.push({
      kind: "index",
      columns,
      text: `Add an index on ${columns.join(", ")}, and see if the database picks it`,
    });
  }
  return ideas;
}
