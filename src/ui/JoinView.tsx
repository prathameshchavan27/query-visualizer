import { useMemo } from "react";
import type { JoinResult } from "../engine";
import { Counter } from "./Counter";
import { describeJoin, describeJoinEnd } from "./describeJoin";
import { HashTablePanel } from "./HashTablePanel";
import { JoinLane } from "./JoinLane";
import { joinPlaybackAt, nextPhase, nextRow } from "./joinPlayback";
import { ResultView } from "./ResultView";
import { SortedLane } from "./SortedLane";
import { usePlayer, type Speed } from "./usePlayer";
import { useScrollToOnPhone } from "./useScrollToOnPhone";

// A long join plays in a fixed time. A short one plays slowly enough to read.
const SPEEDS = {
  slow: { label: "Row by row", seconds: Infinity, slowest: 1.5 },
  normal: { label: "Normal", seconds: 20, slowest: 3 },
  fast: { label: "Fast", seconds: 6, slowest: 12 },
};

const TITLES = { nestedLoop: "Nested loop join", hash: "Hash join", merge: "Merge join" };

interface Props {
  result: JoinResult;
  speed: Speed;
  onSpeedChange: (speed: Speed) => void;
  /** Off during a challenge, where the verdict is what matters. */
  scrollOnPhone: boolean;
  onClose: () => void;
}

/** Replays a join, with one lane for each table. */
export function JoinView({ result, speed, onSpeedChange, scrollOnPhone, onClose }: Props) {
  const { steps, outer, inner, stopped, detail } = result;
  const { seconds, slowest } = SPEEDS[speed];
  const { position, playing, toggle, seek } = usePlayer(
    steps.length,
    Math.max(slowest, steps.length / seconds),
  );
  const now = useMemo(() => joinPlaybackAt(steps, position), [steps, position]);
  const finished = position === steps.length;
  const sorts = useMemo(() => steps.some((step) => step.kind === "sort"), [steps]);
  const top = useScrollToOnPhone(scrollOnPhone);

  // Finish on the pair behind the last result row. Sorted rows come from
  // anywhere, so show the pair behind each of those too.
  const pair = finished || now.sorted ? now.lastReturned : null;

  return (
    <>
      <section ref={top}>
        <div className="storage-head">
          <h2>{TITLES[detail.method]}{sorts && ", then sort"}</h2>
          <button className="tab" onClick={onClose}>Browse tables</button>
        </div>

        <div className="player">
          <button onClick={toggle}>{playing ? "Pause" : finished ? "Replay" : "Play"}</button>
          <button className="tab" disabled={position === 0} onClick={() => seek(position - 1)}>Back</button>
          <button className="tab" disabled={finished} onClick={() => seek(position + 1)}>Step</button>
          {detail.method !== "merge" && (
            <button className="tab" disabled={finished} onClick={() => seek(nextRow(steps, position))}>
              {detail.method === "hash" ? "Next row" : "Next outer row"}
            </button>
          )}
          {detail.method !== "nestedLoop" && (
            <button className="tab" disabled={finished} onClick={() => seek(nextPhase(steps, position))}>
              Next phase
            </button>
          )}
          <button className="tab" disabled={finished} onClick={() => seek(steps.length)}>Skip to end</button>
          <label>
            Speed{" "}
            <select value={speed} onChange={(event) => onSpeedChange(event.target.value as Speed)}>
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
          {detail.method === "nestedLoop" && (
            <Counter name="Outer rows used" value={now.outerRowsKept} of={outer.table.rowCount} />
          )}
          {detail.method === "hash" && (
            <>
              <Counter name="Rows hashed" value={now.rowsHashed} of={inner.table.rowCount} />
              <Counter name="Rows looked up" value={now.outerRowsKept} of={outer.table.rowCount} />
            </>
          )}
          {detail.method === "merge" && (
            <Counter name="Comparisons to sort" value={now.sortComparisons} />
          )}
          <Counter
            name={detail.method === "merge" ? "To merge" : "Comparisons"}
            value={now.comparisons}
            of={stopped?.comparisons}
          />
          {detail.method !== "hash" && <Counter name="Matches" value={now.matches} />}
          <Counter name="Rows returned" value={now.rowsReturned} />
        </dl>

        {/* Announced only when paused, or it would talk over itself. */}
        <p className="join-note" aria-live={playing ? "off" : "polite"}>
          {finished ? describeJoinEnd(result) : describeJoin(now, result)}
        </p>

        <div className="lanes">
          {detail.method === "nestedLoop" && (
            <>
              <JoinLane title={`Outer loop: ${outer.name}`} checkedLabel="used" side={outer} loop={now.outer} active={!finished} result={pair?.outer} />
              <JoinLane title={`Inner loop: ${inner.name}`} checkedLabel="match" side={inner} loop={now.inner} active={!finished} result={pair?.inner} />
            </>
          )}
          {detail.method === "hash" && (
            <>
              {now.probing ? (
                <JoinLane key="probe" title={`2. Look up: ${outer.name}`} checkedLabel="used" side={outer} loop={now.outer} active={!finished} result={pair?.outer} />
              ) : (
                <JoinLane key="build" title={`1. Build from: ${inner.name}`} checkedLabel="used" side={inner} loop={now.inner} active result={undefined} />
              )}
              <HashTablePanel buckets={detail.buckets} inner={inner} now={now} result={pair?.inner} />
            </>
          )}
          {detail.method === "merge" && (
            <>
              <SortedLane side={outer} keyName={detail.keyNames.outer} loop={now.outer} sorted={detail.sorted.outer} isSorted={now.sidesSorted > 0} place={now.place?.outer} result={pair?.outer} />
              <SortedLane side={inner} keyName={detail.keyNames.inner} loop={now.inner} sorted={detail.sorted.inner} isSorted={now.sidesSorted > 1} place={now.place?.inner} result={pair?.inner} />
            </>
          )}
        </div>
        <ul className="legend" aria-hidden="true">
          <li><span className="current" />Here now</li>
          {detail.method !== "merge" && <li><span className="matched" />Used or matched</li>}
          <li>
            <span className="read" />
            {{ nestedLoop: "No match", hash: "Read, or has rows", merge: "Read" }[detail.method]}
          </li>
          <li><span />{detail.method === "nestedLoop" ? "Not visited in this pass" : "Not read, or empty"}</li>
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
