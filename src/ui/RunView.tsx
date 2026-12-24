import { useEffect, useMemo, useRef, useState } from "react";
import type { QueryResult, Step, Table } from "../engine";
import { PageMap } from "./PageMap";
import { nextPagePosition, playbackAt, type Playback } from "./playback";
import { ResultView } from "./ResultView";
import { RowsTable } from "./RowsTable";
import { usePlayer } from "./usePlayer";

const SPEEDS = {
  slow: { label: "Row by row", rowsPerSecond: 8 },
  normal: { label: "Normal", pagesPerSecond: 20 },
  fast: { label: "Fast", pagesPerSecond: 100 },
};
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

  // The scan ends on a page that may hold no match, so finish on one that does.
  const shown = finished
    ? now.lastMatch
    : now.page !== null && {
        page: now.page,
        slot: Math.max(0, now.checked.length - 1),
        checked: now.checked,
      };

  // On a phone this view sits below the query, out of sight.
  const top = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 720px)").matches) top.current?.scrollIntoView();
  }, []);

  const pageClass = (page: number) => {
    if (page === now.page && !finished) return "current";
    if (now.pagesWithMatches.has(page)) return "matched";
    return now.pagesRead.has(page) ? "read" : undefined;
  };

  return (
    <>
      <section ref={top}>
        <div className="storage-head">
          <h2>Full scan of {table.name}</h2>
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
          <Counter name="Pages read" value={now.pagesRead.size} of={table.pages.length} />
          <Counter name="Rows checked" value={now.rowsChecked} of={table.rowCount} />
          <Counter name="Rows found" value={now.rowsFound} />
        </dl>

        <PageMap count={table.pages.length} classOf={pageClass} />
        <ul className="legend" aria-hidden="true">
          <li><span className="current" />Reading now</li>
          <li><span className="matched" />Has a match</li>
          <li><span className="read" />Read, no match</li>
          <li><span />Not read</li>
        </ul>

        {/* Announced only when paused, or it would talk over itself. */}
        <p className="note" aria-live={playing ? "off" : "polite"}>
          {finished ? describeEnd(now) : describe(now.current)}
        </p>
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

      <ResultView columns={result.columns} rows={result.rows} found={now.rowsFound} finished={finished} />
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
  if ("rowsPerSecond" in chosen) return chosen.rowsPerSecond;
  const stepsPerPage = result.steps.length / Math.max(1, result.pagesRead);
  return chosen.pagesPerSecond * stepsPerPage;
}

function describeEnd({ lastMatch, rowsFound }: Playback): string {
  const end = "Finished: every page has been read.";
  if (!lastMatch) return `${end} No row matched.`;
  const which = rowsFound === 1 ? "The match" : "The last match";
  return `${end} ${which} is row ${lastMatch.slot + 1} on page ${lastMatch.page}.`;
}

function describe(step: Step | null): string {
  if (!step) return "Ready to start.";
  if (step.kind === "readPage") return `Loaded page ${step.page} into memory.`;
  const outcome = step.matched ? "it matches, so keep it" : "no match, so skip it";
  return `Checked row ${step.slot + 1} on page ${step.page}: ${outcome}.`;
}
