// Remembers in this browser which challenges are solved.

import { load, save } from "./storage";

const KEY = "solved-challenges";

export function loadSolved(): ReadonlySet<string> {
  const saved = load(KEY);
  return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : []);
}

export const saveSolved = (solved: ReadonlySet<string>) => save(KEY, [...solved]);
