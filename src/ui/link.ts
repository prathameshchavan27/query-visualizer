// Puts a query, or a challenge, in a web address. It goes after the #, a part
// that browsers do not send to the server.

import type { Challenge, Table } from "../engine";

export interface IndexSpec {
  table: string;
  columns: string[];
}

export type Shared =
  /** Only its id, so that the link does not give the answer away. */
  | { kind: "challenge"; id: string }
  | { kind: "query"; sql: string; indexes: IndexSpec[]; plan: string | null };

// Anyone can write a link, so there are limits on how much work one can cause.
const MAX_SQL = 5000;
const MAX_INDEXES = 8;

export function writeLink(shared: Shared): string {
  const parts = new URLSearchParams();
  if (shared.kind === "challenge") {
    parts.set("challenge", shared.id);
  } else {
    parts.set("sql", shared.sql);
    for (const { table, columns } of shared.indexes) {
      parts.append("index", `${table}:${columns.join(",")}`);
    }
    if (shared.plan) parts.set("plan", shared.plan);
  }
  return `#${parts}`;
}

/** Reads a link. Null if it holds nothing to open; parts it cannot use are left out. */
export function readLink(
  hash: string,
  tables: readonly Table[],
  challenges: readonly Challenge[],
): Shared | null {
  const parts = new URLSearchParams(hash.replace(/^#/, ""));
  const id = parts.get("challenge");
  if (challenges.some((challenge) => challenge.id === id)) return { kind: "challenge", id: id! };

  const sql = parts.get("sql");
  if (!sql || sql.length > MAX_SQL) return null;
  const indexes = parts
    .getAll("index")
    .map((text): IndexSpec => {
      const [table = "", columns = ""] = text.split(":");
      return { table, columns: columns.split(",") };
    })
    .filter(({ table, columns }) => {
      const names = tables.find(({ name }) => name === table)?.columns.map(({ name }) => name);
      return (
        names &&
        columns.every((column) => names.includes(column)) &&
        new Set(columns).size === columns.length
      );
    })
    .slice(0, MAX_INDEXES);
  return { kind: "query", sql, indexes, plan: parts.get("plan") };
}
