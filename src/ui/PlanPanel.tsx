import { COSTS, type BoundQuery, type PlanOption } from "../engine";
import { formatRows } from "./formatEstimate";
import { planId, planName } from "./planNames";

interface Props {
  query: BoundQuery;
  /** Cheapest first. */
  options: readonly PlanOption[];
  selected: PlanOption;
  /** What the selected plan really cost, once it has run to the end. */
  actualCost: number | null;
}

/** Lists every way to run the query, with what each is expected to cost. */
export function PlanPanel({ query, options, selected, actualCost }: Props) {
  return (
    <>
      <h2>Plans compared</h2>
      <div className="rows plans">
        <table>
          <thead>
            <tr>
              <th>Plan</th>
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
                    {formatRows(option.pages + option.jumps)} pages, {formatRows(option.rows)} rows handled
                  </small>
                </td>
                <td className="integer">{format(option.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p aria-live="polite">
        Estimated cost: <strong>{format(selected.cost)}</strong>
        {actualCost !== null && <>. Actual: <strong>{format(actualCost)}</strong></>}
      </p>
      <p className="note">
        A page read in order costs {COSTS.page}. A page found through an index costs{" "}
        {COSTS.jump}, because it means jumping around. Each row handled costs {COSTS.row}.
      </p>
    </>
  );
}

/** Small costs keep a decimal, so that close plans can be told apart. */
function format(value: number): string {
  return value.toLocaleString("en", { maximumFractionDigits: value < 100 ? 1 : 0 });
}
