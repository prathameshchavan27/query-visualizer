import { memo, useEffect, useRef } from "react";
import type { Column, Row } from "../engine";

interface Props {
  label: string;
  columns: readonly Column[];
  rows: readonly Row[];
  /** During a scan: the outcome of each row checked so far. */
  checked?: readonly boolean[];
  /** Heading for those outcomes. */
  checkedLabel?: string;
  /** The row to outline and keep in view. */
  highlighted?: number;
  /** Adds a button to each row. */
  onOpen?: (row: number) => void;
}

export const RowsTable = memo(function RowsTable({ label, columns, rows, checked, checkedLabel = "match", highlighted, onOpen }: Props) {
  const box = useRef<HTMLDivElement>(null);

  // Keep the highlighted row in view by scrolling this box, never the whole page.
  useEffect(() => {
    if (!box.current) return;
    if (highlighted === undefined) {
      if (checked) box.current.scrollTop = 0; // A new page has just been read.
      return;
    }
    const row = box.current.querySelectorAll<HTMLElement>("tbody tr")[highlighted];
    if (row) box.current.scrollTop = row.offsetTop - box.current.clientHeight / 2;
  }, [highlighted, rows]);

  return (
    <div ref={box} className="rows" tabIndex={0} role="region" aria-label={label}>
      <table>
        <thead>
          <tr>
            {checked && <th>{checkedLabel}</th>}
            {columns.map((column, i) => (
              <th key={i} className={column.type}>{column.name}</th>
            ))}
            {onOpen && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={rowClass(checked?.[i], i === highlighted)}>
              {checked && <td>{outcome(checked[i])}</td>}
              {columns.map((column, j) => (
                <td key={j} className={column.type}>{row[j] ?? "NULL"}</td>
              ))}
              {onOpen && (
                <td>
                  <button className="tab" aria-label={`Open: ${row.join(", page ")}`} onClick={() => onOpen(i)}>
                    Open
                  </button>
                </td>
              )}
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
