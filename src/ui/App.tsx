import { useMemo, useState } from "react";
import {
  bindQuery,
  createSampleTables,
  executeQuery,
  findIndexInWrongOrder,
  findIndexLookups,
  parseQuery,
  QueryError,
  stages,
  type BoundQuery,
  type IndexLookup,
  type Query,
  type QueryResult,
  type Table,
} from "../engine";
import { ErrorMessage } from "./ErrorMessage";
import { QueryStructure } from "./QueryStructure";
import { RaceView } from "./RaceView";
import { RunView } from "./RunView";
import { StorageView } from "./StorageView";

const EXAMPLE = "SELECT name, city\nFROM users\nWHERE city = 'Pune';";
const RACES = [
  { name: "One user", sql: "SELECT id, name\nFROM users\nWHERE id = 6250" },
  { name: "One user's orders", sql: "SELECT id, amount\nFROM orders\nWHERE user_id = 42" },
  { name: "A common city", sql: "SELECT name, city\nFROM users\nWHERE city = 'Mumbai'" },
  { name: "Just one from Mumbai", sql: "SELECT name, city\nFROM users\nWHERE city = 'Mumbai'\nLIMIT 1" },
];
const tables = createSampleTables();
const builtInIndexes = new Set(tables.flatMap((table) => table.indexes));

/** The choice in the "Find rows with" list, other than an index name. */
const FULL_SCAN = "full scan";

type Run = { id: number; sql: string; table: Table } & (
  | { kind: "single"; method: string; result: QueryResult }
  | { kind: "race"; indexRun: QueryResult; scanRun: QueryResult }
);

interface Check {
  query?: Query;
  bound?: BoundQuery;
  error?: QueryError;
}

/** Goes as far as it can, so a query with a wrong name still shows its structure. */
function checkSql(sql: string): Check {
  const check: Check = {};
  try {
    check.query = parseQuery(sql);
    check.bound = bindQuery(check.query, tables);
  } catch (error) {
    if (!(error instanceof QueryError)) throw error;
    check.error = error;
  }
  return check;
}

export function App() {
  const [sql, setSql] = useState(EXAMPLE);
  const [lastRun, setLastRun] = useState<Run>();
  const [chosen, setChosen] = useState<string | null>(null);
  const [, setIndexChanges] = useState(0);
  const { query, bound, error } = useMemo(() => checkSql(sql), [sql]);
  const lookups = bound ? findIndexLookups(bound) : [];
  // Without a choice that fits this query, use the best index.
  const lookup = lookups.find(({ index }) => index.name === chosen) ?? lookups[0] ?? null;
  const method = lookup && chosen !== FULL_SCAN ? lookup.index.name : FULL_SCAN;
  const id = (lastRun?.id ?? 0) + 1;

  function run() {
    if (!bound) return;
    const result = executeQuery(bound, method === FULL_SCAN ? null : lookup);
    setLastRun({ kind: "single", id, sql, method, table: bound.table, result });
  }

  function raceExample(exampleSql: string) {
    const { bound } = checkSql(exampleSql);
    setSql(exampleSql);
    race(exampleSql, bound, bound && findIndexLookups(bound)[0]);
  }

  function race(raceSql: string, bound?: BoundQuery, lookup?: IndexLookup | null) {
    if (!bound || !lookup) return;
    setLastRun({
      kind: "race",
      id,
      sql: raceSql,
      table: bound.table,
      indexRun: executeQuery(bound, lookup),
      scanRun: executeQuery(bound),
    });
  }

  // A run is hidden once the query, or the way to find rows, no longer matches it.
  const current =
    lastRun?.sql === sql && (lastRun.kind === "race" || lastRun.method === method)
      ? lastRun
      : null;
  const wrongOrder = bound ? findIndexInWrongOrder(bound) : null;
  const close = () => setLastRun(undefined);

  return (
    <main>
      <header>
        <h1>Query Visualizer</h1>
        <p>See what a database does to answer your query.</p>
      </header>

      <ol className="stages" aria-label="Query stages">
        {stages.map((stage) => (
          <li key={stage.name}>
            <strong>{stage.name}</strong>
            <span>{stage.job}</span>
            <small>{stage.ready ? "Ready" : "Not built yet"}</small>
          </li>
        ))}
      </ol>

      <div className="workspace">
        <section>
          <label htmlFor="sql">Query</label>
          <textarea
            id="sql"
            value={sql}
            onChange={(event) => setSql(event.target.value)}
            spellCheck={false}
            rows={6}
          />
          <div className="run">
            <button disabled={!bound} onClick={run}>Run query</button>
            <button className="tab" disabled={!lookup} onClick={() => race(sql, bound, lookup)}>
              Race index against full scan
            </button>
            {lookup && (
              <label>
                Find rows with{" "}
                <select value={method} onChange={(event) => setChosen(event.target.value)}>
                  {lookups.map(({ index }) => (
                    <option key={index.name} value={index.name}>Index on {index.name}</option>
                  ))}
                  <option value={FULL_SCAN}>Full scan</option>
                </select>
              </label>
            )}
          </div>
          {bound?.where && !lookup && (
            <p className="note">
              No index fits this query, so it needs a full scan.{" "}
              {wrongOrder
                ? `The index on ${wrongOrder.name} is sorted by ${wrongOrder.columnNames[0]} first, and this query gives no value for ${wrongOrder.columnNames[0]}.`
                : "An index needs a condition like id = 5 that every result must meet."}
            </p>
          )}
          {error && <ErrorMessage sql={sql} error={error} />}

          <h2>Races to try</h2>
          <div className="examples">
            {RACES.map(({ name, sql }) => (
              <button key={name} className="tab" onClick={() => raceExample(sql)}>{name}</button>
            ))}
          </div>

          {query && (
            <>
              <h2>Query structure</h2>
              <QueryStructure query={query} />
            </>
          )}
        </section>
        <div className="output">
          {current?.kind === "single" && (
            <RunView key={current.id} table={current.table} result={current.result} onClose={close} />
          )}
          {current?.kind === "race" && (
            <RaceView
              key={current.id}
              table={current.table}
              indexRun={current.indexRun}
              scanRun={current.scanRun}
              onClose={close}
            />
          )}
          {!current && (
            <StorageView
              tables={tables}
              isRemovable={(index) => !builtInIndexes.has(index)}
              onIndexesChanged={() => setIndexChanges((n) => n + 1)}
            />
          )}
        </div>
      </div>
    </main>
  );
}
