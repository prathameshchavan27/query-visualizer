import { memo, useEffect, useRef } from "react";
import type { Column, Row } from "../engine";

interface Props {
  label: string;
  columns: readonly Column[];
  rows: readonly Row[];
  /** During a scan: the outcome of each row checked so far. */
  checked?: readonly boolean[];
}

export const RowsTable = memo(function RowsTable({ label, columns, rows, checked }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const current = checked ? checked.length - 1 : null;

  // Keep the current row in view by scrolling this box, never the whole page.
  useEffect(() => {
    if (current === null || !box.current) return;
    const row = box.current.querySelectorAll<HTMLElement>("tbody tr")[Math.max(0, current)];
    if (row) box.current.scrollTop = row.offsetTop - box.current.clientHeight / 2;
  }, [current, rows]);

  return (
    <div ref={box} className="rows" tabIndex={0} role="region" aria-label={label}>
      <table>
        <thead>
          <tr>
            {checked && <th>match</th>}
            {columns.map((column, i) => (
              <th key={i} className={column.type}>{column.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={rowClass(checked?.[i], i === current)}>
              {checked && <td>{outcome(checked[i])}</td>}
              {columns.map((column, j) => (
                <td key={j} className={column.type}>{row[j] ?? "NULL"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

function rowClass(matched: boolean | undefined, current: boolean): string | undefined {
  const names = [matched && "row-match", current && "row-current"].filter(Boolean);
  return names.join(" ") || undefined;
}

function outcome(matched: boolean | undefined): string {
  return matched === undefined ? "" : matched ? "yes" : "no";
}
