import type { BoundQuery, Estimate } from "../engine";
import { formatCondition } from "./formatCondition";
import { formatRows, formatShare } from "./formatEstimate";

interface Props {
  query: BoundQuery;
  estimate: Estimate;
  /** Rows the query really returned, once it has run to the end. */
  actual: number | null;
}

/** Shows the guess made from statistics, one condition at a time. */
export function EstimatePanel({ query, estimate, actual }: Props) {
  const { candidates, parts, returned } = estimate;
  const { join } = query;
  const names = join
    ? [query, join].flatMap(({ table, name }) => table.columns.map((c) => `${name}.${c.name}`))
    : query.table.columns.map((column) => column.name);

  let left = candidates;
  return (
    <>
      <h2>Estimate before running</h2>
      <div className="rows">
        <table>
          <thead>
            <tr>
              <th>Step</th>
              <th className="integer">Keeps</th>
              <th className="integer">Rows left</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{join ? `Every ${query.name} and ${join.name} pair` : `All of ${query.name}`}</td>
              <td />
              <td className="integer">{formatRows(candidates)}</td>
            </tr>
            {parts.map(({ conditions, share }, i) => {
              left *= share;
              return (
                <tr key={i}>
                  <td className="wrap">
                    <code>{conditions.map((c) => formatCondition(c, names)).join(" AND ")}</code>
                  </td>
                  <td className="integer">{formatShare(share)}</td>
                  <td className="integer">{formatRows(left)}</td>
                </tr>
              );
            })}
            {query.limit !== null && (
              <tr>
                <td><code>LIMIT {query.limit}</code></td>
                <td />
                <td className="integer">{formatRows(returned)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p aria-live="polite">
        Estimated: <strong>{formatRows(returned)}</strong>
        {actual !== null && <>. Actual: <strong>{actual.toLocaleString("en")}</strong></>}
      </p>
    </>
  );
}
