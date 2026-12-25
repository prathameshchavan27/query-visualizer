import { COSTS, type BoundQuery, type PlanOption } from "../engine";
import { describeCount } from "./describePlan";
import { formatCost } from "./formatCost";
import { formatRows } from "./formatEstimate";
import { planId, planName } from "./planNames";

interface Props {
  query: BoundQuery;
  /** Cheapest first. */
  options: readonly PlanOption[];
  selected: PlanOption;
}

/** Lists every way to run the query, with what each is expected to cost. */
export function PlanPanel({ query, options, selected }: Props) {
  return (
    <>
      <h2>Methods compared</h2>
      <div className="rows plans">
        <table>
          <thead>
            <tr>
              <th>Method</th>
              <th className="integer">Cost</th>
            </tr>
          </thead>
          <tbody>
            {options.map((option, i) => (
              <tr key={planId(option.plan)} className={option === selected ? "row-match" : undefined}>
                <td className="wrap">
                  {planName(option.plan, query)}
                  {i === 0 && options.length > 1 && <strong> (cheapest)</strong>}
                  <small>
                    Reads {formatRows(option.pages + option.jumps)} pages and handles {describeCount({ rows: option.rows })}
                  </small>
                </td>
                <td className="integer">{formatCost(option.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        Databases call each method a query plan. Cost measures work, not time. A page read in order costs {COSTS.page}. A page found through an index costs{" "}
        {COSTS.jump}, because it means jumping around. Each row handled costs {COSTS.row}.
      </p>
    </>
  );
}
