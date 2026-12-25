import { useEffect, useMemo, useState } from "react";
import {
  bindQuery,
  challenges,
  collectStatistics,
  costOf,
  countRows,
  createIndex,
  createSampleTables,
  estimateRows,
  executeQuery,
  findIndexInWrongOrder,
  joinMethods,
  judge,
  measureBaseline,
  measureWork,
  parseQuery,
  planQuery,
  planTree,
  QueryError,
  runPlan,
  stages,
  type Baseline,
  type BoundQuery,
  type Challenge,
  type IndexLookup,
  type JoinResult,
  type PlanOption,
  type PlanRun,
  type Query,
  type QueryResult,
  type Table,
} from "../engine";
import { ChallengePanel } from "./ChallengePanel";
import { ErrorMessage } from "./ErrorMessage";
import { EstimatePanel } from "./EstimatePanel";
import { JoinView } from "./JoinView";
import { readLink, writeLink, type IndexSpec } from "./link";
import { planId, planName } from "./planNames";
import { PlanPanel } from "./PlanPanel";
import { PlanTree } from "./PlanTree";
import { QueryStructure } from "./QueryStructure";
import { RaceView } from "./RaceView";
import { RunView } from "./RunView";
import { ShareButton } from "./ShareButton";
import { loadSolved, saveSolved } from "./solvedChallenges";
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

function addedIndexes(): IndexSpec[] {
  return tables.flatMap((table) =>
    table.indexes
      .filter((index) => !builtInIndexes.has(index))
      .map((index) => ({ table: table.name, columns: [...index.columnNames] })),
  );
}

function removeAddedIndexes() {
  for (const table of tables) {
    table.indexes.splice(0, Infinity, ...table.indexes.filter((index) => builtInIndexes.has(index)));
  }
}

function addIndexes(specs: readonly IndexSpec[]) {
  for (const { table, columns } of specs) {
    try {
      createIndex(tables.find(({ name }) => name === table)!, columns, false);
    } catch {
      // A link may name an index that is already there.
    }
  }
}

interface ActiveChallenge {
  challenge: Challenge;
  baseline: Baseline;
}

function openChallenge(id: string): ActiveChallenge {
  const challenge = challenges.find((c) => c.id === id)!;
  return { challenge, baseline: measureBaseline(challenge, tables, statisticsOf) };
}

// What the address asks for. A new link in the same tab reloads the page.
const opened = readLink(location.hash, tables, challenges);
if (opened?.kind === "query") addIndexes(opened.indexes);
const openedChallenge = opened?.kind === "challenge" ? openChallenge(opened.id) : null;
window.addEventListener("hashchange", () => location.reload());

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
  const [sql, setSql] = useState(
    opened?.kind === "query" ? opened.sql : (openedChallenge?.challenge.sql ?? EXAMPLE),
  );
  const [lastRun, setLastRun] = useState<Run>();
  const [choice, setChoice] = useState(
    (opened?.kind === "query" && opened.plan) || AUTOMATIC,
  );
  const [active, setActive] = useState(openedChallenge);
  // Goes up when a challenge starts, so that its panel and Storage start fresh.
  const [starts, setStarts] = useState(0);
  const [solved, setSolved] = useState(loadSolved);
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
    setActive(null);
    const options = planQuery(bound, statisticsOf);
    const selected = choosePlan(options, choice)!;
    if (asRace) race(exampleSql, bound, indexToRace(options, selected));
    else run(exampleSql, bound, selected);
  }

  function startChallenge(id: string) {
    removeAddedIndexes();
    const next = openChallenge(id);
    setActive(next);
    setSql(next.challenge.sql);
    setChoice(AUTOMATIC);
    setLastRun(undefined);
    setStarts((n) => n + 1);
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
  // Indexes cannot change while a run is on screen, so counting them here is safe.
  const verdict = useMemo(
    () =>
      active && planRun && lastRun
        ? judge(active.challenge, active.baseline, {
            sql: lastRun.sql,
            run: planRun,
            indexesAdded: addedIndexes().length,
          })
        : null,
    [active, planRun, lastRun],
  );
  const activeId = active?.challenge.id;
  const isSolved = verdict?.kind === "solved";
  useEffect(() => {
    if (!isSolved || !activeId || solved.has(activeId)) return;
    const next = new Set(solved).add(activeId);
    setSolved(next);
    saveSolved(next);
  }, [isSolved, activeId, solved]);
  const nextChallenge = challenges[challenges.findIndex(({ id }) => id === activeId) + 1];

  const link = writeLink(
    active
      ? { kind: "challenge", id: active.challenge.id }
      : { kind: "query", sql, indexes: addedIndexes(), plan: isAutomatic ? null : choice },
  );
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
          </li>
        ))}
      </ol>

      <div className="workspace">
        <section>
          {active && (
            <ChallengePanel
              key={starts}
              challenge={active.challenge}
              baseline={active.baseline}
              verdict={verdict}
              onStartAgain={() => startChallenge(active.challenge.id)}
              onLeave={() => setActive(null)}
              onNext={nextChallenge ? () => startChallenge(nextChallenge.id) : null}
            />
          )}
          {location.hash.length > 1 && !opened && (
            <p className="form-error">This link could not be opened, so here is an example instead.</p>
          )}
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
            <ShareButton
              key={link}
              hash={link}
              label={active ? "Copy challenge link" : "Copy link"}
            />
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

          <h2>Fix this slow query</h2>
          <div className="examples">
            {challenges.map(({ id, name }) => (
              <button
                key={id}
                className="tab"
                aria-pressed={id === activeId}
                onClick={() => startChallenge(id)}
              >
                {name}{solved.has(id) && " (solved)"}
              </button>
            ))}
          </div>
          <p className="note">Starting a challenge removes any indexes you added.</p>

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
        </section>
        <div className="output">
          {current?.kind === "single" && (
            <RunView
              key={current.id}
              table={current.table}
              result={current.result}
              speed={speed}
              onSpeedChange={setSpeed}
              scrollOnPhone={!active}
              onClose={close}
            />
          )}
          {current?.kind === "join" && (
            <JoinView
              key={current.id}
              result={current.result}
              speed={speed}
              onSpeedChange={setSpeed}
              scrollOnPhone={!active}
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
              key={starts}
              tables={tables}
              statisticsOf={statisticsOf}
              isRemovable={(index) => !builtInIndexes.has(index)}
              onIndexesChanged={() => setIndexChanges((n) => n + 1)}
            />
          )}
        </div>
        {/* After the output, so that a phone shows the animation first. */}
        <section className="analysis">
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
      </div>
    </main>
  );
}
