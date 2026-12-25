import type { BoundQuery } from "../engine";
import { describeComparison, type Measured } from "./compareMethods";
import { formatCost } from "./formatCost";
import { formatRows } from "./formatEstimate";
import { planId, planName } from "./planNames";

interface Props {
  query: BoundQuery;
  mine: Measured;
  other: Measured;
}

/** Real numbers for two methods, side by side. */
export function ComparisonTable({ query, mine, other }: Props) {
  const finished = [mine, other].flatMap(({ cost }) => (cost === null ? [] : [cost]));
  const best = Math.min(...finished);
  return (
    <section>
      <h2>Compared with another method</h2>
      <p>{describeComparison(mine, other)}</p>
      <div className="rows compared">
        <table>
          <thead>
            <tr>
              <th>Method</th>
              <th className="integer">Pages read</th>
              <th className="integer">Rows handled</th>
              <th className="integer">Cost</th>
            </tr>
          </thead>
          <tbody>
            {[mine, other].map(({ plan, pages, rows, cost }) => (
              <tr key={planId(plan)} className={cost === best ? "row-match" : undefined}>
                <td className="wrap">{planName(plan, query)}</td>
                <td className="integer">{cost === null ? "–" : formatRows(pages)}</td>
                <td className="integer">{cost === null ? "–" : formatRows(rows)}</td>
                <td className="integer">{cost === null ? "too much" : formatCost(cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
