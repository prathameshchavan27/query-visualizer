import { useState } from "react";
import { PAGE_BYTES, type Index, type Table, type TableStatistics } from "../engine";
import { IndexBrowser } from "./IndexBrowser";
import { IndexBuilder } from "./IndexBuilder";
import { PageMap } from "./PageMap";
import { RowsTable } from "./RowsTable";
import { StatisticsView } from "./StatisticsView";
import { TreeLab } from "./TreeLab";

interface Props {
  tables: readonly Table[];
  statisticsOf: (table: Table) => TableStatistics;
  /** Whether the user added this index, and so may remove it. */
  isRemovable: (index: Index) => boolean;
  /** Called after an index is added or removed. */
  onIndexesChanged: () => void;
}

// Views other than the rows. They cannot clash with an index name, since those
// contain the table's name.
const BUILDER = "add";
const STATISTICS = "statistics";

export function StorageView({ tables, statisticsOf, isRemovable, onIndexesChanged }: Props) {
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
          <div role="group" className="examples" aria-label="View">
            <button className="tab" aria-pressed={indexName === null} onClick={() => setIndexName(null)}>
              Rows
            </button>
            <button
              className="tab"
              aria-pressed={indexName === STATISTICS}
              onClick={() => setIndexName(STATISTICS)}
            >
              Statistics
            </button>
            {table.indexes.map(({ name, columnNames }) => (
              <button
                key={name}
                className="tab"
                aria-pressed={name === indexName}
                onClick={() => setIndexName(name)}
              >
                Index on {columnNames.join(", ")}
              </button>
            ))}
            <button
              className="tab"
              aria-pressed={indexName === BUILDER}
              onClick={() => setIndexName(BUILDER)}
            >
              + Add index
            </button>
          </div>

          {index && isRemovable(index) && (
            <button
              className="tab"
              onClick={() => {
                table.indexes.splice(table.indexes.indexOf(index), 1);
                setIndexName(null);
                onIndexesChanged();
              }}
            >
              Remove this index
            </button>
          )}
          {index ? (
            <IndexBrowser key={index.name} index={index} />
          ) : indexName === STATISTICS ? (
            <StatisticsView key={table.name} statistics={statisticsOf(table)} />
          ) : indexName === BUILDER ? (
            <IndexBuilder
              key={table.name}
              table={table}
              onCreated={({ name }) => {
                setIndexName(name);
                onIndexesChanged();
              }}
            />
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
        {table.pages.length.toLocaleString("en")}{" "}
        {table.pages.length === 1 ? "page" : "pages"}. Each square is one{" "}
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
