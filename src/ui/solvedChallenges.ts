// Remembers in this browser which challenges are solved, and how.

import type { IndexSpec } from "./link";
import { load, save } from "./storage";

const KEY = "solved-challenges";

/** What it takes to run a solution again. */
export interface Answer {
  sql: string;
  indexes: IndexSpec[];
}

/** By challenge id. Null when it was solved before answers were kept. */
export type Solved = ReadonlyMap<string, Answer | null>;

export const loadSolved = (): Solved => readSolved(load(KEY));
export const saveSolved = (solved: Solved) => save(KEY, Object.fromEntries(solved));

/** Also reads the older form, which was a list of ids. */
export function readSolved(saved: unknown): Solved {
  if (Array.isArray(saved)) {
    return new Map(saved.filter((id) => typeof id === "string").map((id) => [id, null]));
  }
  if (typeof saved !== "object" || saved === null) return new Map();
  return new Map(Object.entries(saved).map(([id, answer]) => [id, isAnswer(answer) ? answer : null]));
}

export function isAnswer(value: unknown): value is Answer {
  const { sql, indexes } = (value ?? {}) as Partial<Answer>;
  return typeof sql === "string" && Array.isArray(indexes);
}

/** Adds what is new in `more`. Gives back the same map when nothing is. */
export function addSolved(solved: Solved, more: Solved): Solved {
  const added = [...more].filter(([id, answer]) => !solved.has(id) || (answer && !solved.get(id)));
  return added.length === 0 ? solved : new Map([...solved, ...added]);
}
