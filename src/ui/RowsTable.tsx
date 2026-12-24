import type { Column, Row } from "../engine";

interface Props {
  label: string;
  columns: readonly Column[];
  rows: readonly Row[];
}

export function RowsTable({ label, columns, rows }: Props) {
  return (
    <div className="rows" tabIndex={0} role="region" aria-label={label}>
      <table>
        <thead>
          <tr>
            {columns.map((column, i) => (
              <th key={i} className={column.type}>{column.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((column, j) => (
                <td key={j} className={column.type}>{row[j] ?? "NULL"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
