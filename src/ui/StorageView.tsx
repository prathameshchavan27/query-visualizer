import { useState } from "react";
import { PAGE_BYTES, type Table } from "../engine";
import { IndexBrowser } from "./IndexBrowser";
import { PageMap } from "./PageMap";
import { RowsTable } from "./RowsTable";
import { TreeLab } from "./TreeLab";

export function StorageView({ tables }: { tables: readonly Table[] }) {
  const [tableName, setTableName] = useState(tables[0]!.name);
  const [indexName, setIndexName] = useState<string | null>(null);
  const [showLab, setShowLab] = useState(false);

  const table = tables.find((t) => t.name === tableName)!;
  const index = table.indexes.find(({ name }) => name === indexName) ?? null;

  return (
    <section>
      <div className="storage-head">
        <h2>Storage</h2>
        <div role="group" aria-label="Table">
          {tables.map((t) => (
            <button
              key={t.name}
              className="tab"
              aria-pressed={!showLab && t.name === tableName}
              onClick={() => {
                setTableName(t.name);
                setIndexName(null);
                setShowLab(false);
              }}
            >
              {t.name}
            </button>
          ))}
          <button className="tab" aria-pressed={showLab} onClick={() => setShowLab(true)}>
            Practice tree
          </button>
        </div>
      </div>

      {showLab ? (
        <TreeLab />
      ) : (
        <>
          <div role="group" aria-label="View">
            <button className="tab" aria-pressed={index === null} onClick={() => setIndexName(null)}>
              Rows
            </button>
            {table.indexes.map(({ name, columnName }) => (
              <button
                key={name}
                className="tab"
                aria-pressed={name === indexName}
                onClick={() => setIndexName(name)}
              >
                Index on {columnName}
              </button>
            ))}
          </div>

          {index ? (
            <IndexBrowser key={index.name} index={index} />
          ) : (
            <TableBrowser key={table.name} table={table} />
          )}
        </>
      )}
    </section>
  );
}

function TableBrowser({ table }: { table: Table }) {
  const [pageId, setPageId] = useState(0);
  const page = table.pages[pageId]!;

  return (
    <>
      <p className="note">
        {table.rowCount.toLocaleString("en")} rows in{" "}
        {table.pages.length.toLocaleString("en")} pages. Each square is one{" "}
        {PAGE_BYTES / 1024} KB page.
      </p>

      {/* Mouse shortcut only: the slider below does the same by keyboard. */}
      <PageMap
        pages={table.pages.map((p) => p.id)}
        classOf={(id) => (id === pageId ? "current" : undefined)}
        onSelect={setPageId}
      />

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

      <RowsTable label="Rows on this page" columns={table.columns} rows={page.rows} />
    </>
  );
}
