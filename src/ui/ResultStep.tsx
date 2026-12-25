import { useMemo } from "react";
import type { BoundQuery, Estimate, PlanNode, PlanOption } from "../engine";
import { countRows } from "../engine";
import { describeEnd } from "./describe";
import { describeJoinEnd } from "./describeJoin";
import { formatCost } from "./formatCost";
import { formatRows } from "./formatEstimate";
import { PlanTree } from "./PlanTree";
import { playbackAt } from "./playback";
import { verdict } from "./race";
import { ResultView } from "./ResultView";
import { actualCost, toPlanRun, type Run } from "./run";

interface Props {
  query: BoundQuery;
  run: Run;
  selected: PlanOption;
  estimate: Estimate;
  tree: PlanNode;
}

/** The rows, and how the guesses compare with what really happened. */
export function ResultStep({ query, run, selected, estimate, tree }: Props) {
  const planRun = useMemo(() => toPlanRun(run), [run]);
  const summary = useMemo(() => describeRun(run), [run]);
  const counts = useMemo(() => planRun && countRows(planRun), [planRun]);
  const { columns, rows } = run.kind === "race" ? run.scanRun : run.result;
  const stopped = run.kind === "join" && run.result.stopped !== null;
  const cost = planRun && actualCost(planRun);

  return (
    <>
      <p>{summary}</p>
      {cost !== null && (
        <div className="rows">
          <table>
            <thead>
              <tr>
                <th />
                <th className="integer">Guessed</th>
                <th className="integer">Really</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Rows returned</td>
                <td className="integer">{formatRows(estimate.returned)}</td>
                <td className="integer">{rows.length.toLocaleString("en")}</td>
              </tr>
              <tr>
                <td>Cost</td>
                <td className="integer">{formatCost(selected.cost)}</td>
                <td className="integer">{formatCost(cost)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <ResultView
        columns={columns}
        rows={rows}
        returned={stopped ? 0 : rows.length}
        emptyNote={
          stopped
            ? "No rows to show, because the join stopped before it was complete."
            : "No rows returned."
        }
      />
      {counts && (
        <details>
          <summary>Show the guesses at each step</summary>
          <PlanTree query={query} tree={tree} counts={counts} />
        </details>
      )}
    </>
  );
}

function describeRun(run: Run): string {
  switch (run.kind) {
    case "single": {
      const { steps } = run.result;
      return describeEnd(playbackAt(steps, steps.length), run.result, run.table);
    }
    case "join": return describeJoinEnd(run.result);
    case "race": return verdict(run.indexRun, run.scanRun, run.table);
  }
}
