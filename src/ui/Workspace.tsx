import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  bindQuery,
  estimateRows,
  executeQuery,
  findIndexInWrongOrder,
  joinMethods,
  parseQuery,
  planQuery,
  planTree,
  QueryError,
  runPlan,
  type BoundQuery,
  type IndexLookup,
  type PlanOption,
  type Query,
} from "../engine";
import { addedIndexes, addIndexes, statisticsOf, tables } from "./database";
import { ErrorMessage } from "./ErrorMessage";
import { EstimatePanel } from "./EstimatePanel";
import { JoinView } from "./JoinView";
import { writeLink } from "./link";
import { planId, planName } from "./planNames";
import { PlanPanel } from "./PlanPanel";
import { PlanTree } from "./PlanTree";
import { QueryStructure } from "./QueryStructure";
import { RaceView } from "./RaceView";
import { ResultStep } from "./ResultStep";
import type { Run } from "./run";
import { RunView } from "./RunView";
import { ShareButton } from "./ShareButton";
import { StepNav } from "./StepNav";
import { STEPS, type StepId } from "./steps";
import { WordHelp } from "./WordHelp";
import { wordsFor } from "./words";
import { isPhone } from "./isPhone";
import { storyChoose, storyRead, storyResult, storyRun } from "./story";
import { TryNext } from "./TryNext";
import { ideasFor, type Idea } from "./ideas";
import type { Speed } from "./usePlayer";

/** The choice that lets the planner decide, other than a plan's id. */
export const AUTOMATIC = "automatic";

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
  step: StepId;
  lastRun?: Run;
}

export function newWork(sql: string, step: StepId = "read", choice = AUTOMATIC): Work {
  return { sql, step, choice };
}

/** A race that is ready to play, for a query that has an index to use. */
export function raceWork(sql: string): Work {
  const query = bindQuery(parseQuery(sql), tables);
  const lookup = indexToRace(planQuery(query, statisticsOf));
  return { ...newWork(sql, "run"), lastRun: { id: 1, sql, ...race(query, lookup!) } };
}

function race(query: BoundQuery, lookup: IndexLookup) {
  return {
    kind: "race" as const,
    table: query.table,
    indexRun: executeQuery(query, lookup),
    scanRun: executeQuery(query),
  };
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
  steps: readonly StepId[];
  /** Goes above the query. It is given the run on screen, if there is one. */
  header: (run: Run | null) => ReactNode;
  /** What the "tables" step shows, if there is one. */
  tableBrowser?: ReactNode;
  /** Makes the race the main button. */
  raceFirst?: boolean;
  /** Set to suggest what to do after a run. A challenge must not give its answer away. */
  tryNext?: {
    next: { label: string; open: () => void } | null;
    onIndexesChanged: () => void;
  };
  /** Set during a challenge, which changes what gets shared. */
  challengeId?: string;
}

/** A query, and the steps it goes through. */
export function Workspace(props: Props) {
  const { work, onChange, speed, onSpeedChange, steps, raceFirst = false, challengeId } = props;
  const { sql, choice, step, lastRun } = work;
  const { query, bound, error } = useMemo(() => checkSql(sql), [sql]);
  const options = bound ? planQuery(bound, statisticsOf) : [];
  const selected = choosePlan(options, choice);
  const isAutomatic = !options.some(({ plan }) => planId(plan) === choice);
  const raceIndex = indexToRace(options, selected);
  const estimate = useMemo(() => bound && estimateRows(bound, statisticsOf), [bound]);

  // A run is hidden once the query, or the method, no longer matches it.
  const upToDate =
    lastRun?.sql === sql &&
    (lastRun.kind === "race" || (selected && lastRun.planId === planId(selected.plan)));
  const current = upToDate ? lastRun : null;

  /** Runs the query, or a race, and goes to a step that shows it. */
  function start(asRace: boolean, step: StepId = "run", method = selected) {
    if (!bound || !method) return;
    const shared = { id: (lastRun?.id ?? 0) + 1, sql };
    if (asRace && raceIndex) {
      onChange({ step, lastRun: { ...shared, ...race(bound, raceIndex) } });
      return;
    }
    const done = runPlan(bound, method.plan);
    const run = { ...shared, planId: planId(method.plan) };
    onChange({
      step,
      // Picking the cheapest is the same as leaving it to the database.
      ...(method !== selected && { choice: method === options[0] ? AUTOMATIC : run.planId }),
      lastRun:
        done.kind === "join"
          ? { ...run, ...done }
          : { ...run, kind: "single", table: bound.table, result: done.result },
    });
  }

  function tryIdea(idea: Idea) {
    if (idea.kind === "race") start(true);
    else if (idea.kind === "method") {
      start(false, "run", options.find(({ plan }) => planId(plan) === idea.planId));
    } else {
      addIndexes([{ table: bound!.table.name, columns: idea.columns }]);
      props.tryNext!.onIndexesChanged();
      // The new method is best seen where the methods are compared.
      onChange({ step: "choose", choice: AUTOMATIC });
    }
  }

  function go(step: StepId) {
    // The last two steps need a run, so make one if there is none.
    if ((step === "run" || step === "result") && !current) start(raceFirst, step);
    else onChange({ step });
  }

  // Bring the steps into view when they are out of sight. On a phone they sit
  // below the query, but in a challenge the verdict above matters more.
  const output = useRef<HTMLDivElement>(null);
  const shown = `${step} ${lastRun?.id}`;
  const lastShown = useRef(shown);
  useEffect(() => {
    if (shown === lastShown.current || !output.current) return;
    lastShown.current = shown;
    const isAbove = output.current.getBoundingClientRect().top < 0;
    if (isAbove || (isPhone() && !challengeId && step !== "read")) output.current.scrollIntoView();
  }, [shown, step, challengeId]);

  const link = writeLink(
    challengeId
      ? { kind: "challenge", id: challengeId }
      : { kind: "query", sql, indexes: addedIndexes(), plan: isAutomatic ? null : choice },
  );
  const tree = bound && selected && planTree(bound, selected.plan, statisticsOf);
  /** What this step does for this query, or null if there is nothing to tell yet. */
  function tellStory(): string | null {
    if (!bound || !selected) return null;
    if (step === "read") return storyRead(bound);
    if (step === "choose") return storyChoose(bound, options, selected);
    if (step === "run" && current) return storyRun(current, bound, selected.plan);
    if (step === "result" && current) return storyResult(current);
    return null;
  }
  const story = tellStory();
  const at = steps.indexOf(step);
  const [previous, next] = [steps[at - 1], steps[at + 1]];

  return (
    <div className="workspace">
      <section>
        {props.header(current)}
        <label htmlFor="sql">Query</label>
        <textarea
          id="sql"
          value={sql}
          onChange={({ target }) =>
            // An old run says nothing about a new query, so go back to reading it.
            onChange({ sql: target.value, step: step === "tables" ? step : "read" })
          }
          spellCheck={false}
          rows={6}
        />
        {error && <ErrorMessage sql={sql} error={error} />}
        <div className="run">
          <button className={raceFirst ? "tab" : undefined} disabled={!bound} onClick={() => start(false)}>
            Run query
          </button>
          {!bound?.join && (
            <button
              className={raceFirst ? undefined : "tab"}
              disabled={!raceIndex}
              onClick={() => start(true)}
            >
              Race index against full scan
            </button>
          )}
          <ShareButton
            key={link}
            hash={link}
            label={challengeId ? "Copy challenge link" : "Copy link"}
          />
        </div>
      </section>

      <div className="output" ref={output}>
        <StepNav steps={steps} current={step} canRun={bound !== undefined} onGo={go} />
        <div className="about">
          <p>{story ?? STEPS[step].about}</p>
          {story && (step === "read" || step === "choose") && <p className="note">{STEPS[step].about}</p>}
          {bound && selected && (
            <WordHelp
              key={step}
              words={wordsFor(
                step,
                bound,
                step === "choose" ? options.map(({ plan }) => plan) : [selected.plan],
                current,
              )}
            />
          )}
        </div>

        {step === "tables" && props.tableBrowser}

        {step === "read" &&
          (query ? <QueryStructure query={query} /> : <p>Fix the mistake in the query to go on.</p>)}

        {step === "choose" && bound && estimate && selected && tree && (
          <section>
            <PlanPanel query={bound} options={options} selected={selected} />
            {options.length > 1 && (
              <label className="method">
                Use this method{" "}
                <select
                  value={isAutomatic ? AUTOMATIC : choice}
                  onChange={(event) => onChange({ choice: event.target.value })}
                >
                  <option value={AUTOMATIC}>Automatic: {planName(options[0]!.plan, bound)}</option>
                  {options.map(({ plan }) => (
                    <option key={planId(plan)} value={planId(plan)}>{planName(plan, bound)}</option>
                  ))}
                </select>
              </label>
            )}
            <MethodNote query={bound} hasIndex={raceIndex !== null} />
            <details>
              <summary>Show how it guessed the number of rows</summary>
              <EstimatePanel query={bound} estimate={estimate} />
            </details>
            <details>
              <summary>Show the steps of this method</summary>
              <PlanTree query={bound} tree={tree} counts={null} />
            </details>
          </section>
        )}

        {(step === "run" || step === "result") && !current && (
          <p>Something has changed since the last run. Press Run query to see it again.</p>
        )}
        {step === "run" && current?.kind === "single" && (
          <RunView
            key={current.id}
            query={bound!}
            result={current.result}
            speed={speed}
            onSpeedChange={onSpeedChange}
          />
        )}
        {step === "run" && current?.kind === "join" && (
          <JoinView
            key={current.id}
            result={current.result}
            speed={speed}
            onSpeedChange={onSpeedChange}
          />
        )}
        {step === "run" && current?.kind === "race" && (
          <RaceView
            key={current.id}
            table={current.table}
            indexRun={current.indexRun}
            scanRun={current.scanRun}
          />
        )}
        {step === "result" && current && bound && selected && estimate && tree && (
          <ResultStep query={bound} run={current} options={options} selected={selected} estimate={estimate} tree={tree}>
            {props.tryNext && (
              <TryNext
                ideas={ideasFor(bound, options, selected, current)}
                onTry={tryIdea}
                next={props.tryNext.next}
              />
            )}
          </ResultStep>
        )}

        <div className="step-buttons">
          {previous && <button className="tab" onClick={() => go(previous)}>Back</button>}
          {next && (
            <button disabled={!bound && next !== "read"} onClick={() => go(next)}>
              Next: {STEPS[next].name}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Says why there is only one method, when that may be a surprise. */
function MethodNote({ query, hasIndex }: { query: BoundQuery; hasIndex: boolean }) {
  if (query.join) {
    return joinMethods(query).length > 1 ? null : (
      <p className="note">
        Only a nested loop can run this join. The other methods need two columns that must be
        equal, such as users.id = orders.user_id.
      </p>
    );
  }
  if (!query.where || hasIndex) return null;
  const wrongOrder = findIndexInWrongOrder(query);
  return (
    <p className="note">
      No index fits this query, so it needs a full scan.{" "}
      {wrongOrder
        ? `The index on ${wrongOrder.name} is sorted by ${wrongOrder.columnNames[0]} first, and this query gives no value for ${wrongOrder.columnNames[0]}.`
        : "An index needs a condition like id = 5 that every result must meet."}
    </p>
  );
}
