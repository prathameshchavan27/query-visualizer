import { useMemo } from "react";
import type { QueryResult, Table } from "../engine";
import { IndexTree } from "./IndexTree";
import { PageMap } from "./PageMap";
import { indexPageClass, playbackAt, tablePageClass } from "./playback";
import { pageStops, verdict } from "./race";
import { ResultView } from "./ResultView";
import { useScrollToOnPhone } from "./useScrollToOnPhone";
import { usePlayer } from "./usePlayer";

const RACE_SECONDS = 8;
const SLOWEST = 2; // Pages per second, so that a very short race can be followed.

interface Props {
  table: Table;
  indexRun: QueryResult;
  scanRun: QueryResult;
  onClose: () => void;
}

export function RaceView({ table, indexRun, scanRun, onClose }: Props) {
  const indexStops = useMemo(() => pageStops(indexRun.steps), [indexRun]);
  const scanStops = useMemo(() => pageStops(scanRun.steps), [scanRun]);
  const total = Math.max(indexStops.length, scanStops.length) - 1;
  const { position: ticks, playing, toggle, seek } = usePlayer(
    total,
    Math.max(SLOWEST, total / RACE_SECONDS),
  );
  const finished = ticks === total;
  const sameRows = useMemo(
    () => JSON.stringify(indexRun.rows) === JSON.stringify(scanRun.rows),
    [indexRun, scanRun],
  );
  const top = useScrollToOnPhone();

  const lane = (name: string, run: QueryResult, stops: number[]) => (
    <Lane name={name} table={table} run={run} stops={stops} ticks={ticks} total={total} />
  );

  return (
    <>
      <section ref={top}>
        <div className="storage-head">
          <h2>Race: one page read at a time</h2>
          <button className="tab" onClick={onClose}>Browse tables</button>
        </div>
        <div className="player">
          <button onClick={toggle}>{playing ? "Pause" : finished ? "Replay" : "Play"}</button>
          <button className="tab" disabled={ticks === 0} onClick={() => seek(ticks - 1)}>Back</button>
          <button className="tab" disabled={finished} onClick={() => seek(ticks + 1)}>Step</button>
          <button className="tab" disabled={finished} onClick={() => seek(total)}>Skip to end</button>
        </div>
        <input
          className="scrubber"
          type="range"
          aria-label="Position in the race"
          aria-valuetext={`${ticks} of ${total} page reads`}
          min={0}
          max={total}
          value={ticks}
          onChange={(event) => seek(Number(event.target.value))}
        />
        <p className="verdict" aria-live="polite">
          {finished
            ? verdict(indexRun, scanRun, table)
            : "Both sides read one page per tick. The first to finish wins."}
        </p>
        <div className="lanes">
          {lane(`Index on ${indexRun.lookup!.index.name}`, indexRun, indexStops)}
          {lane("Full scan", scanRun, scanStops)}
        </div>
      </section>
      <ResultView
        columns={scanRun.columns}
        rows={scanRun.rows}
        returned={finished ? scanRun.rows.length : 0}
        emptyNote={finished ? "No rows returned." : "The rows are shown at the end."}
      />
      {finished && !sameRows && (
        <p className="note">
          These are the full scan's rows. The index found them in a different order, so its
          rows may be ordered differently, or differ if LIMIT cut them off. Without a complete
          ORDER BY, a database may return either.
        </p>
      )}
    </>
  );
}

interface LaneProps {
  name: string;
  table: Table;
  run: QueryResult;
  stops: number[];
  ticks: number;
  total: number;
}

function Lane({ name, table, run, stops, ticks, total }: LaneProps) {
  const pages = Math.min(ticks, stops.length - 1);
  const position = stops[pages]!;
  const now = useMemo(() => playbackAt(run.steps, position), [run, position]);
  const finished = pages === stops.length - 1;
  const tablePages = useMemo(() => table.pages.map((page) => page.id), [table]);

  return (
    <div className="lane">
      <h3>{name}</h3>
      <div className="bar" aria-hidden="true">
        <span style={{ width: `${total === 0 ? 0 : (pages / total) * 100}%` }} />
      </div>
      <p>
        <strong>{pages.toLocaleString("en")}</strong> {pages === 1 ? "page" : "pages"} read
        {finished && ", finished"}
      </p>
      <p className="note">
        Matched {now.rowsFound.toLocaleString("en")} of{" "}
        {now.rowsChecked.toLocaleString("en")} checked
      </p>
      {run.lookup && <IndexTree index={run.lookup.index} classOf={indexPageClass(now, finished)} />}
      <small className="note">Table</small>
      <PageMap pages={tablePages} classOf={tablePageClass(now, finished)} />
    </div>
  );
}
