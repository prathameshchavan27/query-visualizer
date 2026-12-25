import { useState } from "react";
import { WORDS, type Word } from "./words";

/** Buttons that each explain one word. */
export function WordHelp({ words }: { words: readonly Word[] }) {
  const [open, setOpen] = useState<Word | null>(null);
  if (words.length === 0) return null;
  const shown = open && words.includes(open) ? open : null;
  return (
    <div className="words">
      <span>What does it mean?</span>
      {words.map((word) => (
        <button
          key={word}
          className="tab"
          aria-expanded={word === shown}
          onClick={() => setOpen(word === shown ? null : word)}
        >
          {word}
        </button>
      ))}
      <p aria-live="polite" hidden={!shown}>{shown && WORDS[shown]}</p>
    </div>
  );
}
