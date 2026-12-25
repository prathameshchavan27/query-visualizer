import { useMemo, type ReactNode } from "react";
import type { BoundQuery, Estimate, PlanNode, PlanOption } from "../engine";
import { countRows } from "../engine";
import { compareMethods } from "./compareMethods";
import { ComparisonTable } from "./ComparisonTable";
import { formatCost } from "./formatCost";
import { formatRows } from "./formatEstimate";
import { PlanTree } from "./PlanTree";
import { ResultView } from "./ResultView";
import { actualCost, toPlanRun, type Run } from "./run";

interface Props {
  query: BoundQuery;
  run: Run;
  /** Cheapest first. */
  options: readonly PlanOption[];
  selected: PlanOption;
  estimate: Estimate;
  tree: PlanNode;
  /** Goes before the rows. */
  children?: ReactNode;
}

/** How this method did against another, the rows, and how good the guesses were. */
export function ResultStep({ query, run, options, selected, estimate, tree, children }: Props) {
  const planRun = useMemo(() => toPlanRun(run), [run]);
  const counts = useMemo(() => planRun && countRows(planRun), [planRun]);
  const { columns, rows } = run.kind === "race" ? run.scanRun : run.result;
  const stopped = run.kind === "join" && run.result.stopped !== null;
  // A new run is made whenever the query, the method or the indexes change.
  const [mine, other] = useMemo(() => compareMethods(query, options, selected, run), [run]);
  const cost = planRun && actualCost(planRun);

  return (
    <>
      {other && <ComparisonTable query={query} mine={mine!} other={other} />}
      {children}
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
          <summary>Show how good the guesses were</summary>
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
          <PlanTree query={query} tree={tree} counts={counts} />
        </details>
      )}
    </>
  );
}
