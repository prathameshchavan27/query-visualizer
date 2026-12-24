import { useMemo, useState } from "react";
import {
  bindQuery,
  collectStatistics,
  createSampleTables,
  estimateRows,
  executeJoin,
  executeQuery,
  findIndexInWrongOrder,
  findIndexLookups,
  joinMethods,
  parseQuery,
  QueryError,
  stages,
  type BoundQuery,
  type IndexLookup,
  type JoinMethod,
  type JoinResult,
  type Query,
  type QueryResult,
  type Table,
  type TableSide,
} from "../engine";
import { ErrorMessage } from "./ErrorMessage";
import { EstimatePanel } from "./EstimatePanel";
import { JoinView } from "./JoinView";
import { QueryStructure } from "./QueryStructure";
import { RaceView } from "./RaceView";
import { RunView } from "./RunView";
import { StorageView } from "./StorageView";
import type { Speed } from "./usePlayer";

const EXAMPLE = "SELECT name, city\nFROM users\nWHERE city = 'Pune';";
const RACES = [
  { name: "One user", sql: "SELECT id, name\nFROM users\nWHERE id = 6250" },
  { name: "One user's orders", sql: "SELECT id, amount\nFROM orders\nWHERE user_id = 42" },
  { name: "A common city", sql: "SELECT name, city\nFROM users\nWHERE city = 'Mumbai'" },
  { name: "Just one from Mumbai", sql: "SELECT name, city\nFROM users\nWHERE city = 'Mumbai'\nLIMIT 1" },
];
const JOINS = [
  { name: "Three users", sql: "SELECT users.name, users.city, cities.state\nFROM users\nJOIN cities ON cities.name = users.city\nLIMIT 3" },
  { name: "Everyone in each city", sql: "SELECT cities.state, users.name\nFROM cities\nJOIN users ON users.city = cities.name" },
  { name: "One user with orders", sql: "SELECT users.name, orders.amount\nFROM users\nJOIN orders ON orders.user_id = users.id\nWHERE users.id = 42" },
  { name: "Every order", sql: "SELECT users.name, orders.amount\nFROM users\nJOIN orders ON orders.user_id = users.id" },
];
const tables = createSampleTables();
// The tables never change, so their statistics are never out of date.
const statistics = new Map(tables.map((table) => [table, collectStatistics(table)]));
const statisticsOf = (table: Table) => statistics.get(table)!;
const builtInIndexes = new Set(tables.flatMap((table) => table.indexes));

/** The choice in the "Find rows with" list, other than an index name. */
const FULL_SCAN = "full scan";

const METHOD_NAMES: Record<JoinMethod, string> = {
  nestedLoop: "Nested loop",
  hash: "Hash join",
  merge: "Merge join",
};

/**
 * A hash join builds its table from the inner side, so the smaller one goes
 * there. The other methods start with the FROM table outside.
 */
function defaultOuterSide({ table, join }: BoundQuery, method: JoinMethod): TableSide {
  return method === "hash" && join && table.rowCount < join.table.rowCount ? "right" : "left";
}

type Run = { id: number; sql: string } & (
  | { kind: "single"; table: Table; method: string; result: QueryResult }
  | { kind: "join"; joinMethod: JoinMethod; outerSide: TableSide; result: JoinResult }
  | { kind: "race"; table: Table; indexRun: QueryResult; scanRun: QueryResult }
);

/** Null if the run stopped before it had found every row. */
function rowsReturned(run: Run): number | null {
  switch (run.kind) {
    case "single": return run.result.rows.length;
    case "race": return run.scanRun.rows.length;
    case "join": return run.result.stopped ? null : run.result.rows.length;
  }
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
  const [chosen, setChosen] = useState<string | null>(null);
  const [chosenJoin, setChosenJoin] = useState<JoinMethod>("nestedLoop");
  const [chosenSide, setChosenSide] = useState<TableSide | null>(null);
  // Kept here because each run gets a new player, which would forget it.
  const [speed, setSpeed] = useState<Speed>("normal");
  const [, setIndexChanges] = useState(0);
  const { query, bound, error } = useMemo(() => checkSql(sql), [sql]);
  const lookups = bound ? findIndexLookups(bound) : [];
  // Without a choice that fits this query, use the best index.
  const lookup = lookups.find(({ index }) => index.name === chosen) ?? lookups[0] ?? null;
  const method = lookup && chosen !== FULL_SCAN ? lookup.index.name : FULL_SCAN;
  const joins = bound?.join ? joinMethods(bound) : [];
  const joinMethod = joins.includes(chosenJoin) ? chosenJoin : "nestedLoop";
  const outerSide = chosenSide ?? (bound ? defaultOuterSide(bound, joinMethod) : "left");
  const id = (lastRun?.id ?? 0) + 1;

  function run() {
    if (!bound) return;
    if (bound.join) return join(sql, bound, joinMethod, outerSide);
    const result = executeQuery(bound, method === FULL_SCAN ? null : lookup);
    setLastRun({ kind: "single", id, sql, method, table: bound.table, result });
  }

  function join(joinSql: string, bound: BoundQuery, method: JoinMethod, side: TableSide) {
    const result = executeJoin(bound, { method, outerSide: side });
    setLastRun({ kind: "join", id, sql: joinSql, joinMethod: method, outerSide: side, result });
  }

  function joinExample(exampleSql: string) {
    const { bound } = checkSql(exampleSql);
    if (!bound) return;
    setSql(exampleSql);
    setChosenSide(null);
    join(exampleSql, bound, chosenJoin, defaultOuterSide(bound, chosenJoin));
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
  const upToDate =
    lastRun?.sql === sql &&
    (lastRun.kind === "race" ||
      (lastRun.kind === "join"
        ? lastRun.joinMethod === joinMethod && lastRun.outerSide === outerSide
        : lastRun.method === method));
  const current = upToDate ? lastRun : null;
  const estimate = useMemo(() => bound && estimateRows(bound, statisticsOf), [bound]);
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
            {bound?.join ? (
              <>
                <label>
                  Join method{" "}
                  <select
                    value={joinMethod}
                    onChange={(event) => {
                      setChosenJoin(event.target.value as JoinMethod);
                      setChosenSide(null);
                    }}
                  >
                    {joins.map((method) => (
                      <option key={method} value={method}>{METHOD_NAMES[method]}</option>
                    ))}
                  </select>
                </label>
                {joinMethod === "nestedLoop" && (
                  <label>
                    Outer loop{" "}
                    <select
                      value={outerSide}
                      onChange={(event) => setChosenSide(event.target.value as TableSide)}
                    >
                      <option value="left">{bound.name}</option>
                      <option value="right">{bound.join.name}</option>
                    </select>
                  </label>
                )}
                {joinMethod === "hash" && (
                  <label>
                    Build from{" "}
                    <select
                      value={outerSide}
                      onChange={(event) => setChosenSide(event.target.value as TableSide)}
                    >
                      {/* The table that is not outside is the one to build from. */}
                      <option value="right">{bound.name}</option>
                      <option value="left">{bound.join.name}</option>
                    </select>
                  </label>
                )}
              </>
            ) : (
              <button className="tab" disabled={!lookup} onClick={() => race(sql, bound, lookup)}>
                Race index against full scan
              </button>
            )}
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
          {joins.length === 1 && (
            <p className="note">
              Only a nested loop can run this join. The other methods need two columns that
              must be equal, such as users.id = orders.user_id.
            </p>
          )}
          {bound?.where && !bound.join && !lookup && (
            <p className="note">
              No index fits this query, so it needs a full scan.{" "}
              {wrongOrder
                ? `The index on ${wrongOrder.name} is sorted by ${wrongOrder.columnNames[0]} first, and this query gives no value for ${wrongOrder.columnNames[0]}.`
                : "An index needs a condition like id = 5 that every result must meet."}
            </p>
          )}
          {error && <ErrorMessage sql={sql} error={error} />}

          {bound && estimate && (
            <EstimatePanel query={bound} estimate={estimate} actual={current && rowsReturned(current)} />
          )}

          <h2>Joins to try</h2>
          <div className="examples">
            {JOINS.map(({ name, sql }) => (
              <button key={name} className="tab" onClick={() => joinExample(sql)}>{name}</button>
            ))}
          </div>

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
            <RunView
              key={current.id}
              table={current.table}
              result={current.result}
              speed={speed}
              onSpeedChange={setSpeed}
              onClose={close}
            />
          )}
          {current?.kind === "join" && (
            <JoinView
              key={current.id}
              result={current.result}
              speed={speed}
              onSpeedChange={setSpeed}
              onClose={close}
            />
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
              statisticsOf={statisticsOf}
              isRemovable={(index) => !builtInIndexes.has(index)}
              onIndexesChanged={() => setIndexChanges((n) => n + 1)}
            />
          )}
        </div>
      </div>
    </main>
  );
}
