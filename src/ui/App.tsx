import { useMemo, useState } from "react";
import {
  bindQuery,
  collectStatistics,
  costOf,
  countRows,
  createSampleTables,
  estimateRows,
  executeQuery,
  findIndexInWrongOrder,
  joinMethods,
  measureWork,
  parseQuery,
  planQuery,
  planTree,
  QueryError,
  runPlan,
  stages,
  type BoundQuery,
  type IndexLookup,
  type JoinResult,
  type PlanOption,
  type PlanRun,
  type Query,
  type QueryResult,
  type Table,
} from "../engine";
import { ErrorMessage } from "./ErrorMessage";
import { EstimatePanel } from "./EstimatePanel";
import { JoinView } from "./JoinView";
import { planId, planName } from "./planNames";
import { PlanPanel } from "./PlanPanel";
import { PlanTree } from "./PlanTree";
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

/** The choice that lets the planner decide, other than a plan's id. */
const AUTOMATIC = "automatic";

type Run = { id: number; sql: string } & (
  | { kind: "single"; table: Table; planId: string; result: QueryResult }
  | { kind: "join"; planId: string; result: JoinResult }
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

/** The run as the planner sees it. Null for a race, which runs two plans. */
function toPlanRun(run: Run | null): PlanRun | null {
  if (!run || run.kind === "race") return null;
  return run.kind === "join"
    ? { kind: "join", result: run.result }
    : { kind: "scan", result: run.result };
}

/** Null if the run stopped early, because its cost would mean nothing. */
function actualCost(run: PlanRun): number | null {
  if (run.kind === "join" && run.result.stopped) return null;
  return costOf(measureWork(run));
}

/** The plan with this id if it fits the query, or else the cheapest. */
function choosePlan(options: readonly PlanOption[], id: string): PlanOption | undefined {
  return options.find(({ plan }) => planId(plan) === id) ?? options[0];
}

/** The index to race: the chosen one, or else the cheapest one that fits. */
function indexToRace(options: readonly PlanOption[], chosen?: PlanOption): IndexLookup | null {
  for (const option of [chosen, ...options]) {
    if (option?.plan.kind === "scan" && option.plan.lookup) return option.plan.lookup;
  }
  return null;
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
  const [choice, setChoice] = useState(AUTOMATIC);
  // Kept here because each run gets a new player, which would forget it.
  const [speed, setSpeed] = useState<Speed>("normal");
  const [, setIndexChanges] = useState(0);
  const { query, bound, error } = useMemo(() => checkSql(sql), [sql]);
  const options = bound ? planQuery(bound, statisticsOf) : [];
  const selected = choosePlan(options, choice);
  const isAutomatic = !options.some(({ plan }) => planId(plan) === choice);
  const raceIndex = indexToRace(options, selected);
  const id = (lastRun?.id ?? 0) + 1;

  function run(runSql: string, bound: BoundQuery, { plan }: PlanOption) {
    const done = runPlan(bound, plan);
    const shared = { id, sql: runSql, planId: planId(plan) };
    setLastRun(
      done.kind === "join"
        ? { ...shared, ...done }
        : { ...shared, kind: "single", table: bound.table, result: done.result },
    );
  }

  /** Puts an example in the box and starts it. */
  function tryExample(exampleSql: string, asRace: boolean) {
    const { bound } = checkSql(exampleSql);
    if (!bound) return;
    setSql(exampleSql);
    const options = planQuery(bound, statisticsOf);
    const selected = choosePlan(options, choice)!;
    if (asRace) race(exampleSql, bound, indexToRace(options, selected));
    else run(exampleSql, bound, selected);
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

  // A run is hidden once the query, or the plan, no longer matches it.
  const upToDate =
    lastRun?.sql === sql &&
    (lastRun.kind === "race" || (selected && lastRun.planId === planId(selected.plan)));
  const current = upToDate ? lastRun : null;
  const planRun = useMemo(() => toPlanRun(current), [current]);
  const actual = useMemo(
    () => planRun && { cost: actualCost(planRun), counts: countRows(planRun) },
    [planRun],
  );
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
            <button
              disabled={!bound || !selected}
              onClick={() => bound && selected && run(sql, bound, selected)}
            >
              Run query
            </button>
            {!bound?.join && (
              <button
                className="tab"
                disabled={!raceIndex}
                onClick={() => race(sql, bound, raceIndex)}
              >
                Race index against full scan
              </button>
            )}
            {bound && options.length > 1 && (
              <label>
                Plan{" "}
                <select
                  value={isAutomatic ? AUTOMATIC : choice}
                  onChange={(event) => setChoice(event.target.value)}
                >
                  <option value={AUTOMATIC}>
                    Automatic: {planName(options[0]!.plan, bound)}
                  </option>
                  {options.map(({ plan }) => (
                    <option key={planId(plan)} value={planId(plan)}>{planName(plan, bound)}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {bound?.join && joinMethods(bound).length === 1 && (
            <p className="note">
              Only a nested loop can run this join. The other methods need two columns that
              must be equal, such as users.id = orders.user_id.
            </p>
          )}
          {bound?.where && !bound.join && !raceIndex && (
            <p className="note">
              No index fits this query, so it needs a full scan.{" "}
              {wrongOrder
                ? `The index on ${wrongOrder.name} is sorted by ${wrongOrder.columnNames[0]} first, and this query gives no value for ${wrongOrder.columnNames[0]}.`
                : "An index needs a condition like id = 5 that every result must meet."}
            </p>
          )}
          {error && <ErrorMessage sql={sql} error={error} />}

          <h2>Joins to try</h2>
          <div className="examples">
            {JOINS.map(({ name, sql }) => (
              <button key={name} className="tab" onClick={() => tryExample(sql, false)}>{name}</button>
            ))}
          </div>

          <h2>Races to try</h2>
          <div className="examples">
            {RACES.map(({ name, sql }) => (
              <button key={name} className="tab" onClick={() => tryExample(sql, true)}>{name}</button>
            ))}
          </div>

          {bound && estimate && (
            <EstimatePanel query={bound} estimate={estimate} actual={current && rowsReturned(current)} />
          )}
          {bound && selected && (
            <>
              <PlanPanel
                query={bound}
                options={options}
                selected={selected}
                actualCost={actual && actual.cost}
              />
              <PlanTree
                query={bound}
                tree={planTree(bound, selected.plan, statisticsOf)}
                counts={actual && actual.counts}
              />
            </>
          )}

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
