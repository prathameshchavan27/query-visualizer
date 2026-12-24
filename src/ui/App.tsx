import { useMemo, useState } from "react";
import {
  bindQuery,
  createSampleTables,
  executeQuery,
  findIndexLookup,
  parseQuery,
  QueryError,
  stages,
  type BoundQuery,
  type Query,
  type QueryResult,
  type Table,
} from "../engine";
import { ErrorMessage } from "./ErrorMessage";
import { QueryStructure } from "./QueryStructure";
import { RunView } from "./RunView";
import { StorageView } from "./StorageView";

const EXAMPLE = "SELECT name, city\nFROM users\nWHERE city = 'Pune';";
const tables = createSampleTables();

interface Run {
  id: number;
  sql: string;
  useIndex: boolean;
  table: Table;
  result: QueryResult;
}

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
  const [useIndex, setUseIndex] = useState(true);
  const { query, bound, error } = useMemo(() => checkSql(sql), [sql]);
  const lookup = bound ? findIndexLookup(bound) : null;

  function run() {
    if (!bound) return;
    const id = (lastRun?.id ?? 0) + 1;
    const result = executeQuery(bound, useIndex ? lookup : null);
    setLastRun({ id, sql, useIndex, table: bound.table, result });
  }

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
            {lookup && (
              <label>
                <input
                  type="checkbox"
                  checked={useIndex}
                  onChange={(event) => setUseIndex(event.target.checked)}
                />{" "}
                Use the index on {lookup.index.name}
              </label>
            )}
          </div>
          {error && <ErrorMessage sql={sql} error={error} />}
          {query && (
            <>
              <h2>Query structure</h2>
              <QueryStructure query={query} />
            </>
          )}
        </section>
        <div className="output">
          {/* A run is hidden once the query or the choice of index changes. */}
          {lastRun?.sql === sql && lastRun.useIndex === useIndex ? (
            <RunView
              key={lastRun.id}
              table={lastRun.table}
              result={lastRun.result}
              onClose={() => setLastRun(undefined)}
            />
          ) : (
            <StorageView tables={tables} />
          )}
        </div>
      </div>
    </main>
  );
}
