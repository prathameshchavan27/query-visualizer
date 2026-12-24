import { useState } from "react";
import { PAGE_BYTES, type Table } from "../engine";

export function StorageView({ tables }: { tables: readonly Table[] }) {
  const [tableName, setTableName] = useState(tables[0]!.name);
  const [pageId, setPageId] = useState(0);

  const table = tables.find((t) => t.name === tableName)!;
  const page = table.pages[pageId]!;

  return (
    <section>
      <div className="storage-head">
        <h2>Storage</h2>
        <div role="group" aria-label="Table">
          {tables.map((t) => (
            <button
              key={t.name}
              className="tab"
              aria-pressed={t.name === tableName}
              onClick={() => {
                setTableName(t.name);
                setPageId(0);
              }}
            >
              {t.name}
            </button>
          ))}
        </div>
      </div>

      <p className="note">
        {table.rowCount.toLocaleString("en")} rows in{" "}
        {table.pages.length.toLocaleString("en")} pages. Each square is one{" "}
        {PAGE_BYTES / 1024} KB page.
      </p>

      {/* Mouse shortcut only: the slider below does the same by keyboard. */}
      <div className="page-map" aria-hidden="true">
        {table.pages.map((p) => (
          <span
            key={p.id}
            className={p.id === pageId ? "selected" : undefined}
            title={`Page ${p.id}`}
            onClick={() => setPageId(p.id)}
          />
        ))}
      </div>

      <label className="page-slider">
        Page {pageId}
        <input
          type="range"
          min={0}
          max={table.pages.length - 1}
          value={pageId}
          onChange={(event) => setPageId(Number(event.target.value))}
        />
      </label>

      <p className="note">
        Reading any row here loads all {page.rows.length} rows on the page (
        {page.usedBytes.toLocaleString("en")} of{" "}
        {PAGE_BYTES.toLocaleString("en")} bytes used).
      </p>

      <div className="rows" tabIndex={0} role="region" aria-label="Rows on this page">
        <table>
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column.name} className={column.type}>{column.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row, slot) => (
              <tr key={slot}>
                {table.columns.map((column, i) => (
                  <td key={column.name} className={column.type}>{row[i] ?? "NULL"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
