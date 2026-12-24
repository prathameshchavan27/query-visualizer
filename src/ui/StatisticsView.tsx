import { useState } from "react";
import type { ColumnStatistics, TableStatistics } from "../engine";
import { formatShare } from "./formatEstimate";

export function StatisticsView({ statistics }: { statistics: TableStatistics }) {
  const [selected, setSelected] = useState(0);
  const { rowCount, columns } = statistics;

  return (
    <>
      <p className="note">
        Collected once by reading all {rowCount.toLocaleString("en")} rows. They let the
        database guess how many rows a query will find, without running it.
      </p>
      <div role="group" className="examples" aria-label="Column">
        {columns.map(({ column }, i) => (
          <button key={column.name} className="tab" aria-pressed={i === selected} onClick={() => setSelected(i)}>
            {column.name}
          </button>
        ))}
      </div>
      <ColumnFacts stats={columns[selected]!} rowCount={rowCount} />
    </>
  );
}

function ColumnFacts({ stats, rowCount }: { stats: ColumnStatistics; rowCount: number }) {
  const { column, nullCount, distinctCount, min, max, common, rest } = stats;
  const most = common[0]?.rowCount ?? 0;
  const perRange = rest.rowCount / Math.max(1, rest.bounds.length - 1);

  return (
    <>
      <dl className="facts">
        <div><dt>Different values</dt><dd>{distinctCount.toLocaleString("en")}</dd></div>
        <div><dt>NULLs</dt><dd>{nullCount.toLocaleString("en")}</dd></div>
        <div><dt>Smallest</dt><dd>{min ?? "None"}</dd></div>
        <div><dt>Largest</dt><dd>{max ?? "None"}</dd></div>
      </dl>

      {common.length > 0 && (
        <>
          <h3>{rest.rowCount === 0 ? "Every value" : "Most common values"}</h3>
          <ul className="shares">
            {common.map(({ value, rowCount: rows }) => (
              <li key={value}>
                <span>{value}</span>
                <span className="bar" aria-hidden="true">
                  <span style={{ width: `${(rows / most) * 100}%` }} />
                </span>
                <span className="integer">
                  {rows.toLocaleString("en")} {rows === 1 ? "row" : "rows"} ({formatShare(rows / rowCount)})
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {rest.rowCount > 0 && (
        <>
          <h3>{common.length > 0 ? "The other values" : "Values"}, in equal groups</h3>
          <p className="note">
            Each range holds about {Math.round(perRange).toLocaleString("en")} rows. A single{" "}
            {common.length > 0 ? "other " : ""}value is taken to have about{" "}
            {Math.max(1, Math.round(rest.rowCount / rest.distinctCount)).toLocaleString("en")}.
          </p>
          <div className="rows">
            <table>
              <thead>
                <tr><th className={column.type}>From</th><th className={column.type}>To</th></tr>
              </thead>
              <tbody>
                {rest.bounds.slice(1).map((to, i) => (
                  <tr key={i}>
                    <td className={column.type}>{rest.bounds[i]}</td>
                    <td className={column.type}>{to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
