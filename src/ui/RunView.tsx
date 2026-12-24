import { useEffect, useMemo, useRef, useState } from "react";
import type { QueryResult, Table } from "../engine";
import { describe, describeEnd } from "./describe";
import { IndexPageView } from "./IndexPageView";
import { IndexTree } from "./IndexTree";
import { PageMap } from "./PageMap";
import { nextPagePosition, playbackAt } from "./playback";
import { ResultView } from "./ResultView";
import { RowsTable } from "./RowsTable";
import { usePlayer } from "./usePlayer";

const SPEEDS = {
  slow: { label: "Row by row", rowsPerSecond: 8, shortRun: 0.5 },
  normal: { label: "Normal", pagesPerSecond: 20, shortRun: 1 },
  fast: { label: "Fast", pagesPerSecond: 100, shortRun: 3 },
};
// A run with only a few steps plays at `shortRun` steps per second, so that
// each one can be read.
const SHORT_RUN_STEPS = 12;
const MIN_SECONDS = 1.5;
type Speed = keyof typeof SPEEDS;

interface Props {
  table: Table;
  result: QueryResult;
  onClose: () => void;
}

/** Replays a finished run, and shows the result rows as they are found. */
export function RunView({ table, result, onClose }: Props) {
  const { steps } = result;
  const [speed, setSpeed] = useState<Speed>("normal");
  const player = usePlayer(steps.length, stepsPerSecond(speed, result));
  const { position, playing } = player;
  const now = useMemo(() => playbackAt(steps, position), [steps, position]);
  const finished = position === steps.length;

  const sorts = useMemo(() => steps.some((step) => step.kind === "sort"), [steps]);
  const { lookup } = result;

  // The scan may end on a page with no match, so finish on a result row.
  // While sorted rows are returned, no page is being read, so show none.
  const beingRead = now.page !== null && {
    page: now.page,
    slot: now.checked.length > 0 ? now.checked.length - 1 : undefined,
    checked: now.checked,
  };
  const shown = finished
    ? // An index search with no result still shows the row it rejected.
      now.lastReturned ?? (lookup && beingRead)
    : !now.sorted && beingRead;

  // On a phone this view sits below the query, out of sight.
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 720px)").matches) top.current?.scrollIntoView();
  }, []);

  const pageClass = (page: number) => {
    if (page === now.page && !finished && !now.sorted) return "current";
    if (now.pagesWithMatches.has(page)) return "matched";
    return now.pagesRead.has(page) ? "read" : undefined;
  };

  const indexPageClass = (page: number) => {
    if (page === now.indexPage?.page && now.page === null && !finished) return "current";
    return now.indexPagesRead.has(page) ? "matched" : undefined;
  };

  return (
    <>
      <section ref={top}>
        <div className="storage-head">
          <h2>
            {lookup ? `Index search on ${lookup.index.name}` : `Full scan of ${table.name}`}
            {sorts && ", then sort"}
          </h2>
          <button className="tab" onClick={onClose}>Browse tables</button>
        </div>

        <div className="player">
          <button onClick={player.toggle}>
            {playing ? "Pause" : finished ? "Replay" : "Play"}
          </button>
          <button className="tab" disabled={position === 0} onClick={() => player.seek(position - 1)}>
            Back
          </button>
          <button className="tab" disabled={finished} onClick={() => player.seek(position + 1)}>
            Step
          </button>
          <button
            className="tab"
            disabled={finished}
            onClick={() => player.seek(nextPagePosition(steps, position))}
          >
            Next page
          </button>
          <button className="tab" disabled={finished} onClick={() => player.seek(steps.length)}>
            Skip to end
          </button>
          <label>
            Speed{" "}
            <select value={speed} onChange={(event) => setSpeed(event.target.value as Speed)}>
              {Object.entries(SPEEDS).map(([key, { label }]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </label>
        </div>

        <input
          className="scrubber"
          type="range"
          aria-label="Position in the run"
          aria-valuetext={`Step ${position} of ${steps.length}`}
          min={0}
          max={steps.length}
          value={position}
          onChange={(event) => player.seek(Number(event.target.value))}
        />

        <dl className="counters">
          {lookup && (
            <Counter
              name="Index pages read"
              value={now.indexPagesRead.size}
              of={lookup.index.pages.length}
            />
          )}
          <Counter name={lookup ? "Table pages read" : "Pages read"} value={now.pagesRead.size} of={table.pages.length} />
          <Counter name="Rows checked" value={now.rowsChecked} of={table.rowCount} />
          {!lookup && <Counter name="Rows matched" value={now.rowsFound} />}
          <Counter name="Rows returned" value={now.rowsReturned} />
        </dl>

        {lookup && <IndexTree index={lookup.index} classOf={indexPageClass} />}
        {lookup && <small className="note">Table</small>}
        <PageMap pages={table.pages.map((page) => page.id)} classOf={pageClass} />
        <ul className="legend" aria-hidden="true">
          <li><span className="current" />Reading now</li>
          <li><span className="matched" />{lookup ? "Followed" : "Has a match"}</li>
          <li><span className="read" />Read, no match</li>
          <li><span />Not read</li>
        </ul>

        {/* Announced only when paused, or it would talk over itself. */}
        <p className="note" aria-live={playing ? "off" : "polite"}>
          {finished ? describeEnd(now, result, table) : describe(now, result)}
        </p>
        {lookup && now.indexPage && !shown && !now.sorted && (
          <IndexPageView
            index={lookup.index}
            pageId={now.indexPage.page}
            highlighted={now.indexPage.entry ?? undefined}
          />
        )}
        {shown && (
          <RowsTable
            label={`Rows on page ${shown.page}`}
            columns={table.columns}
            rows={table.pages[shown.page]!.rows}
            checked={shown.checked}
            highlighted={shown.slot}
          />
        )}
      </section>

      <ResultView
        columns={result.columns}
        rows={result.rows}
        returned={now.rowsReturned}
        emptyNote={
          finished
            ? "No rows returned."
            : sorts && now.rowsFound > 0
              ? "Matches are waiting to be sorted."
              : "No rows yet."
        }
      />
    </>
  );
}

function Counter({ name, value, of }: { name: string; value: number; of?: number }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {value.toLocaleString("en")}
        {of !== undefined && <small> of {of.toLocaleString("en")}</small>}
      </dd>
    </div>
  );
}

function stepsPerSecond(speed: Speed, result: QueryResult): number {
  const chosen = SPEEDS[speed];
  if (result.steps.length <= SHORT_RUN_STEPS) return chosen.shortRun;
  if ("rowsPerSecond" in chosen) return chosen.rowsPerSecond;
  const stepsPerPage = result.steps.length / Math.max(1, result.pagesRead);
  return Math.min(chosen.pagesPerSecond * stepsPerPage, result.steps.length / MIN_SECONDS);
}
