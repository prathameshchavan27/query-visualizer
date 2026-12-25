// Database words, explained where they are used.

import type { BoundQuery, Plan } from "../engine";
import type { Run } from "./run";
import type { StepId } from "./steps";

export const WORDS = {
  page: "A block of 4 KB that holds many rows. A database always reads whole pages, so reading fewer pages means less work.",
  index: "A sorted list of a column's values that says where each row is, like the index at the back of a book.",
  "full scan": "Reading a whole table, page by page, and checking every row.",
  cost: "How much work a method takes: a guess before the run, and the real number after it. It is not a time. Reading a page costs 1, jumping to a page through an index costs 4, and handling a row costs 0.01.",
  "query plan": "The name databases use for a method. Each row in this table is one query plan.",
  "root and leaves": "An index is a tree of pages. Every search starts at the root, the page at the top. The leaves, at the bottom, say where the rows are.",
  join: "Putting rows from two tables together when they match, such as an order and the user who made it.",
  "outer and inner": "In a nested loop, the outer table is gone through once. The inner table is gone through again for every outer row.",
  bucket: "A numbered group of rows. A calculation called a hash turns a value into a bucket number. The same value always gets the same bucket, so there is only one place to look.",
  LIMIT: "The most rows to return. The database can often stop as soon as it has that many.",
} as const;

export type Word = keyof typeof WORDS;

/** The words that a step uses. */
export function wordsFor(step: StepId, query: BoundQuery, plans: readonly Plan[], run: Run | null): Word[] {
  if (step === "tables") return ["page", "index"];
  if (step === "read") return [...(query.join ? ["join" as const] : []), ...(query.limit !== null ? ["LIMIT" as const] : [])];
  if (step === "result") return ["page", "cost"];

  const words = new Set<Word>(step === "choose" ? ["cost", "query plan"] : ["page"]);
  for (const plan of plans) {
    if (plan.kind === "scan") {
      words.add(plan.lookup ? "index" : "full scan");
      if (plan.lookup && step === "run") words.add("root and leaves");
    } else if (plan.method === "nestedLoop") words.add("outer and inner");
    else if (plan.method === "hash") words.add("bucket");
  }
  if (run?.kind === "race") for (const word of ["index", "root and leaves", "full scan"] as const) words.add(word);
  return [...words];
}
