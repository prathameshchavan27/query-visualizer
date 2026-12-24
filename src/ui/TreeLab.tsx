import { useMemo, useState, type FormEvent } from "react";
import {
  createIndex,
  createTable,
  formatKey,
  indexLevels,
  insertRow,
  type Index,
  type InsertStep,
  type Table,
} from "../engine";
import { TreeDiagram } from "./TreeDiagram";
import { usePlayer } from "./usePlayer";

const PAGE_BYTES = 64; // Four numbers per page, so splits happen quickly.
const MAX_NUMBERS = 40;
const LARGEST = 999;
const STEPS_PER_SECOND = 0.6;

/** The tree as it was at one moment of an insert. */
interface Frame {
  index: Pick<Index, "pages" | "root">;
  step: InsertStep | null;
}

interface Insert {
  id: number;
  key: number;
  frames: Frame[];
}

function newLab(): Table {
  const table = createTable("lab", [{ name: "n", type: "integer" }]);
  for (const n of [10, 20, 30, 40]) insertRow(table, [n]);
  createIndex(table, ["n"], true, PAGE_BYTES);
  return table;
}

/** A small, real B-tree that the user fills one number at a time. */
export function TreeLab() {
  const [table, setTable] = useState(newLab);
  const [insert, setInsert] = useState<Insert | null>(null);
  const [text, setText] = useState("25");
  const [error, setError] = useState<string | null>(null);

  const index = table.indexes[0]!;
  const numbers = table.pages.flatMap((page) => page.rows.map((row) => row[0] as number));
  const largest = Math.max(...numbers);
  const full = numbers.length >= MAX_NUMBERS;

  function add(key: number) {
    const frames: Frame[] = [{ index: snapshot(index), step: null }];
    // The engine changes the tree in place, so copy it after every step.
    insertRow(table, [key], (step) => frames.push({ index: snapshot(index), step }));
    setInsert({ id: (insert?.id ?? 0) + 1, key, frames });
    setError(null);
  }

  function addTyped(event: FormEvent) {
    event.preventDefault();
    const key = Number(text);
    if (!/^\d+$/.test(text.trim()) || key > LARGEST) {
      setError(`Type a whole number from 0 to ${LARGEST}`);
    } else if (numbers.includes(key)) {
      setError(`${key} is already in the tree, and this index is unique`);
    } else {
      add(key);
    }
  }

  function addRandom() {
    const free = Array.from({ length: 100 }, (_, n) => n).filter((n) => !numbers.includes(n));
    add(free[Math.floor(Math.random() * free.length)]!);
  }

  return (
    <>
      <p className="note">
        A small B-tree with room for only 4 numbers per page. The real indexes work
        the same way, with up to 256.
      </p>
      <form className="player" onSubmit={addTyped}>
        <input
          type="text"
          inputMode="numeric"
          aria-label="Number to insert"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button disabled={full}>Insert</button>
        <button type="button" className="tab" disabled={full || largest >= LARGEST} onClick={() => add(Math.min(largest + 10, LARGEST))}>
          Insert next largest
        </button>
        <button type="button" className="tab" disabled={full} onClick={addRandom}>
          Insert random
        </button>
        <button
          type="button"
          className="tab"
          onClick={() => {
            setTable(newLab());
            setInsert(null);
            setError(null);
          }}
        >
          Start again
        </button>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {full && <p className="note">The practice tree is full. Start again to keep going.</p>}

      {insert ? (
        <InsertPlayer key={insert.id} insert={insert} />
      ) : (
        <>
          <TreeDiagram index={index} active={NONE} tooFull={null} newKey={null} />
          <p className="note">This page is full. Insert one more number to see it split.</p>
        </>
      )}

      <p className="note">
        {numbers.length} numbers in {index.pages.length}{" "}
        {index.pages.length === 1 ? "page" : "pages"}, {indexLevels(index).length}{" "}
        {indexLevels(index).length === 1 ? "level" : "levels"} deep.
      </p>
    </>
  );
}

const NONE: ReadonlySet<number> = new Set();

const snapshot = ({ pages, root }: Index): Frame["index"] => ({
  pages: structuredClone(pages),
  root,
});

function InsertPlayer({ insert: { key, frames } }: { insert: Insert }) {
  const last = frames.length - 1;
  const { position, playing, toggle, seek } = usePlayer(last, STEPS_PER_SECOND);
  const { index, step } = frames[position]!;
  const active = useMemo(() => activePages(step), [step]);

  return (
    <>
      <div className="player">
        <button onClick={toggle}>
          {playing ? "Pause" : position === last ? "Replay" : "Play"}
        </button>
        <button className="tab" disabled={position === 0} onClick={() => seek(position - 1)}>
          Back
        </button>
        <button className="tab" disabled={position === last} onClick={() => seek(position + 1)}>
          Step
        </button>
        <span className="note">Step {position} of {last}</span>
      </div>
      <TreeDiagram index={index} active={active} tooFull={tooFullPage(step)} newKey={String(key)} />
      <p aria-live="polite">{describe(frames[position]!, key)}</p>
    </>
  );
}

function activePages(step: InsertStep | null): ReadonlySet<number> {
  if (!step) return NONE;
  return new Set(step.kind === "splitPage" ? [step.page, step.newPage] : [step.page]);
}

function tooFullPage(step: InsertStep | null): number | null {
  if (step?.kind === "addToLeaf" && step.tooFull) return step.page;
  if (step?.kind === "splitPage" && step.parentTooFull) return step.parent;
  return null;
}

function describe({ index, step }: Frame, key: number): string {
  if (!step) return `Inserting ${key}: start at the top.`;
  switch (step.kind) {
    case "followEntry": {
      const limit = index.pages[step.page]!.keys[step.entry];
      return limit === undefined
        ? `${key} is larger than every key on this page, so follow "rest".`
        : `${key} is less than ${formatKey(limit)}, so follow "≤ ${formatKey(limit)}".`;
    }
    case "addToLeaf":
      return step.tooFull
        ? `Put ${key} in its sorted place. The page now has 5 numbers but room for only 4, so it must split.`
        : `Put ${key} in its sorted place. It fits, so nothing else changes.`;
    case "splitPage": {
      const isLeaf = index.pages[step.page]!.kind === "leaf";
      const start = isLeaf
        ? `Split the page in two, and copied ${formatKey(step.separator)} up`
        : `Split this page too, and moved ${formatKey(step.separator)} up`;
      if (step.parentIsNew) {
        return `${start} into a new root. The tree is now one level taller.`;
      }
      return step.parentTooFull
        ? `${start}. Now the page above is too full, so it must split as well.`
        : `${start} so searches know which half to follow.`;
    }
  }
}
