import { useMemo } from "react";
import type { Column, Row } from "../engine";
import { RowsTable } from "./RowsTable";

// Drawing tens of thousands of rows would freeze the page.
const MAX_SHOWN = 100;

interface Props {
  columns: readonly Column[];
  rows: readonly Row[];
  /** How many of the rows the animation has reached. */
  returned: number;
  emptyNote: string;
}

export function ResultView({ columns, rows, returned, emptyNote }: Props) {
  // Keeping the same array lets RowsTable skip redrawing on every frame.
  const shownCount = Math.min(returned, MAX_SHOWN);
  const shown = useMemo(() => rows.slice(0, shownCount), [rows, shownCount]);

  return (
    <section>
      <h2>Result</h2>
      {returned > 0 ? (
        <RowsTable label="Result rows" columns={columns} rows={shown} />
      ) : (
        <p className="note">{emptyNote}</p>
      )}
      {returned > MAX_SHOWN && (
        <p className="note">
          Showing the first {MAX_SHOWN} of {returned.toLocaleString("en")} rows.
        </p>
      )}
    </section>
  );
}
