import { useMemo, type ReactNode } from "react";
import {
  bindQuery,
  costOf,
  countRows,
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
  type BoundQuery,
  type IndexLookup,
  type JoinResult,
  type PlanOption,
  type PlanRun,
  type Query,
  type QueryResult,
  type Table,
} from "../engine";
import { addedIndexes, statisticsOf, tables } from "./database";
import { ErrorMessage } from "./ErrorMessage";
import { EstimatePanel } from "./EstimatePanel";
import { JoinView } from "./JoinView";
import { writeLink } from "./link";
import { planId, planName } from "./planNames";
import { PlanPanel } from "./PlanPanel";
import { PlanTree } from "./PlanTree";
import { QueryStructure } from "./QueryStructure";
import { RaceView } from "./RaceView";
import { RunView } from "./RunView";
import { ShareButton } from "./ShareButton";
import type { Speed } from "./usePlayer";

/** The choice that lets the planner decide, other than a plan's id. */
export const AUTOMATIC = "automatic";

export type Run = { id: number; sql: string } & (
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
export function toPlanRun(run: Run | null): PlanRun | null {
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

/** What someone is working on. Each tab keeps its own, so changing tabs loses nothing. */
export interface Work {
  sql: string;
  /** AUTOMATIC, or the id of a plan. */
  choice: string;
  lastRun?: Run;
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

interface Props {
  work: Work;
  onChange: (change: Partial<Work>) => void;
  speed: Speed;
  onSpeedChange: (speed: Speed) => void;
  /** Goes above the query. It is given the run on screen, if there is one. */
  header: (run: Run | null) => ReactNode;
  /** Shown in place of the animation when nothing has run. */
  idle: ReactNode;
  /** Makes the race the main button. */
  raceFirst?: boolean;
  /** Set during a challenge, which changes what gets shared. */
  challengeId?: string;
  onBrowseTables: () => void;
}

/** A query, the ways to run it, and the animation. */
export function Workspace(props: Props) {
  const { work, onChange, speed, onSpeedChange, raceFirst = false, challengeId } = props;
  const { sql, choice, lastRun } = work;
  const { query, bound, error } = useMemo(() => checkSql(sql), [sql]);
  const options = bound ? planQuery(bound, statisticsOf) : [];
  const selected = choosePlan(options, choice);
  const isAutomatic = !options.some(({ plan }) => planId(plan) === choice);
  const raceIndex = indexToRace(options, selected);
  const id = (lastRun?.id ?? 0) + 1;

  function run(bound: BoundQuery, { plan }: PlanOption) {
    const done = runPlan(bound, plan);
    const shared = { id, sql, planId: planId(plan) };
    onChange({ lastRun:
      done.kind === "join"
        ? { ...shared, ...done }
        : { ...shared, kind: "single", table: bound.table, result: done.result },
    });
  }

  function race(bound?: BoundQuery) {
    if (!bound || !raceIndex) return;
    onChange({
      lastRun: {
        kind: "race",
        id,
        sql,
        table: bound.table,
        indexRun: executeQuery(bound, raceIndex),
        scanRun: executeQuery(bound),
      },
    });
  }

  // A run is hidden once the query, or the method, no longer matches it.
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
  const link = writeLink(
    challengeId
      ? { kind: "challenge", id: challengeId }
      : { kind: "query", sql, indexes: addedIndexes(), plan: isAutomatic ? null : choice },
  );
  const wrongOrder = bound ? findIndexInWrongOrder(bound) : null;

  return (
    <div className="workspace">
      <section>
        {props.header(current)}
          <label htmlFor="sql">Query</label>
          <textarea
            id="sql"
            value={sql}
            onChange={(event) => onChange({ sql: event.target.value })}
            spellCheck={false}
            rows={6}
          />
          <div className="run">
            <button
              className={raceFirst ? "tab" : undefined}
              disabled={!bound || !selected}
              onClick={() => bound && selected && run(bound, selected)}
            >
              Run query
            </button>
            {!bound?.join && (
              <button
                className={raceFirst ? undefined : "tab"}
                disabled={!raceIndex}
                onClick={() => race(bound)}
              >
                Race index against full scan
              </button>
            )}
            {bound && options.length > 1 && (
              <label>
                Method{" "}
                <select
                  value={isAutomatic ? AUTOMATIC : choice}
                  onChange={(event) => onChange({ choice: event.target.value })}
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
              label={challengeId ? "Copy challenge link" : "Copy link"}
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
      </section>
      <div className="output">
          {current?.kind === "single" && (
            <RunView
              key={current.id}
              table={current.table}
              result={current.result}
              speed={speed}
              onSpeedChange={onSpeedChange}
              scrollOnPhone={!challengeId}
              onClose={props.onBrowseTables}
            />
          )}
          {current?.kind === "join" && (
            <JoinView
              key={current.id}
              result={current.result}
              speed={speed}
              onSpeedChange={onSpeedChange}
              scrollOnPhone={!challengeId}
              onClose={props.onBrowseTables}
            />
          )}
          {current?.kind === "race" && (
            <RaceView
              key={current.id}
              table={current.table}
              indexRun={current.indexRun}
              scanRun={current.scanRun}
              onClose={props.onBrowseTables}
            />
          )}
          {!current && props.idle}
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
  );
}
