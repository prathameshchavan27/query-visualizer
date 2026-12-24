import { useMemo, useState } from "react";
import type { JoinResult, JoinSide, RowId } from "../engine";
import { Counter } from "./Counter";
import { describeJoin, describeJoinEnd } from "./describeJoin";
import { joinPlaybackAt, nextOuterRow, type LoopSide } from "./joinPlayback";
import { PageMap } from "./PageMap";
import { ResultView } from "./ResultView";
import { RowsTable } from "./RowsTable";
import { usePlayer } from "./usePlayer";
import { useScrollToOnPhone } from "./useScrollToOnPhone";

// A long join plays in a fixed time. A short one plays slowly enough to read.
const SPEEDS = {
  slow: { label: "Row by row", seconds: Infinity, slowest: 1.5 },
  normal: { label: "Normal", seconds: 20, slowest: 3 },
  fast: { label: "Fast", seconds: 6, slowest: 12 },
};
type Speed = keyof typeof SPEEDS;

interface Props {
  result: JoinResult;
  onClose: () => void;
}

/** Replays a nested loop join, with one lane for each loop. */
export function JoinView({ result, onClose }: Props) {
  const { steps, outer, inner, stopped } = result;
  const [speed, setSpeed] = useState<Speed>("normal");
  const { seconds, slowest } = SPEEDS[speed];
  const { position, playing, toggle, seek } = usePlayer(
    steps.length,
    Math.max(slowest, steps.length / seconds),
  );
  const now = useMemo(() => joinPlaybackAt(steps, position), [steps, position]);
  const finished = position === steps.length;
  const sorts = useMemo(() => steps.some((step) => step.kind === "sort"), [steps]);
  const top = useScrollToOnPhone();

  // Finish on the pair behind the last result row. Sorted rows come from
  // anywhere, so show the pair behind each of those too.
  const pair = finished || now.sorted ? now.lastReturned : null;

  return (
    <>
      <section ref={top}>
        <div className="storage-head">
          <h2>Nested loop join{sorts && ", then sort"}</h2>
          <button className="tab" onClick={onClose}>Browse tables</button>
        </div>

        <div className="player">
          <button onClick={toggle}>{playing ? "Pause" : finished ? "Replay" : "Play"}</button>
          <button className="tab" disabled={position === 0} onClick={() => seek(position - 1)}>Back</button>
          <button className="tab" disabled={finished} onClick={() => seek(position + 1)}>Step</button>
          <button
            className="tab"
            disabled={finished}
            onClick={() => seek(nextOuterRow(steps, position))}
          >
            Next outer row
          </button>
          <button className="tab" disabled={finished} onClick={() => seek(steps.length)}>Skip to end</button>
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
          aria-label="Position in the join"
          aria-valuetext={`Step ${position} of ${steps.length}`}
          min={0}
          max={steps.length}
          value={position}
          onChange={(event) => seek(Number(event.target.value))}
        />

        <dl className="counters">
          <Counter name="Outer rows used" value={now.outerRowsKept} of={outer.table.rowCount} />
          <Counter name="Comparisons" value={now.comparisons} of={stopped?.comparisons} />
          <Counter name="Matches" value={now.matches} />
          <Counter name="Rows returned" value={now.rowsReturned} />
        </dl>

        {/* Announced only when paused, or it would talk over itself. */}
        <p className="join-note" aria-live={playing ? "off" : "polite"}>
          {finished ? describeJoinEnd(result) : describeJoin(now, result)}
        </p>

        <div className="lanes">
          <Lane title={`Outer loop: ${outer.name}`} checkedLabel="used" side={outer} loop={now.outer} finished={finished} result={pair?.outer} />
          <Lane title={`Inner loop: ${inner.name}`} checkedLabel="match" side={inner} loop={now.inner} finished={finished} result={pair?.inner} />
        </div>
        <ul className="legend" aria-hidden="true">
          <li><span className="current" />Here now</li>
          <li><span className="matched" />Used or matched</li>
          <li><span className="read" />No match</li>
          <li><span />Not visited in this pass</li>
        </ul>
      </section>

      <ResultView
        columns={result.columns}
        rows={result.rows}
        returned={now.rowsReturned}
        emptyNote={
          !finished
            ? sorts && now.matches > 0
              ? "Matches are waiting to be sorted."
              : "No rows yet."
            : stopped
              ? "No rows to show, because the join stopped before it was complete."
              : "No rows returned."
        }
      />
    </>
  );
}

interface LaneProps {
  title: string;
  checkedLabel: string;
  side: JoinSide;
  loop: LoopSide;
  finished: boolean;
  /** The row behind the latest result, to show instead of the loop's place. */
  result: RowId | undefined;
}

function Lane({ title, checkedLabel, side: { table }, loop, finished, result }: LaneProps) {
  const pages = useMemo(() => table.pages.map((page) => page.id), [table]);
  const page = result?.page ?? loop.page;
  const slot = result?.slot ?? loop.slot ?? undefined;
  const checked = useMemo(() => {
    if (!result) return loop.checked;
    const only: boolean[] = [];
    only[result.slot] = true;
    return only;
  }, [result, loop]);

  const classOf = (id: number) => {
    if (id === page && (result || !finished)) return "current";
    if (loop.matched.has(id)) return "matched";
    return loop.visited.has(id) ? "read" : undefined;
  };

  return (
    <div className="lane">
      <h3>{title}</h3>
      <p className="note">{table.rowCount.toLocaleString("en")} rows</p>
      <PageMap pages={pages} classOf={classOf} />
      {page === null ? (
        <p className="note">Not started.</p>
      ) : (
        <>
          <p className="note">Page {page}</p>
          <RowsTable
            label={`${title}, page ${page}`}
            columns={table.columns}
            rows={table.pages[page]!.rows}
            checked={checked}
            checkedLabel={checkedLabel}
            highlighted={slot}
          />
        </>
      )}
    </div>
  );
}
