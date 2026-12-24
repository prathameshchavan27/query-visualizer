import type { QueryResult } from "../engine";
import { RowsTable } from "./RowsTable";

// Drawing tens of thousands of rows would freeze the page.
const MAX_SHOWN = 100;

const count = (n: number, noun: string) =>
  `${n.toLocaleString("en")} ${noun}${n === 1 ? "" : "s"}`;

export function ResultView({ result }: { result: QueryResult }) {
  const total = result.rows.length;

  return (
    <section>
      <h2>Result</h2>
      <p role="status">
        Read <strong>{count(result.pagesRead, "page")}</strong> and checked{" "}
        <strong>{count(result.rowsChecked, "row")}</strong> to find{" "}
        <strong>{count(total, "row")}</strong>.
      </p>
      {total > 0 && (
        <RowsTable
          label="Result rows"
          columns={result.columns}
          rows={result.rows.slice(0, MAX_SHOWN)}
        />
      )}
      {total > MAX_SHOWN && (
        <p className="note">Showing the first {MAX_SHOWN} rows.</p>
      )}
    </section>
  );
}
