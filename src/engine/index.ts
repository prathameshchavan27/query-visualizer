// The engine's public entry point. The UI imports only from this file.

export interface Stage {
  name: string;
  job: string;
  ready: boolean;
}

/** The stages a query passes through, in order. */
export const stages: readonly Stage[] = [
  { name: "Parser", job: "Turns SQL text into structured data", ready: true },
  { name: "Planner", job: "Picks the cheapest way to run it", ready: false },
  { name: "Engine", job: "Runs it and records every step", ready: false },
  { name: "Animation", job: "Plays the steps back", ready: false },
];

export { parseQuery, QueryError } from "./parser";
export type { Condition, Operand, Query } from "./query";
export { createSampleTables } from "./sampleData";
export { PAGE_BYTES } from "./storage";
export type { Column, Page, Row, RowId, Table, Value } from "./storage";
