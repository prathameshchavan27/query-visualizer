// Makes random tables and queries. The same seed always makes the same ones,
// so a failure can be repeated.

import { createIndex, createTable, insertRow, type Column, type Table, type Value } from "../engine";
import { seededRandom } from "../engine/sampleData";
import type { TestQuery } from "./compare";

export class Random {
  private readonly next: () => number;
  constructor(seed: number) {
    this.next = seededRandom(seed);
  }
  chance(share: number): boolean {
    return this.next() < share;
  }
  /** A whole number from `min` to `max`, both included. */
  between(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick<T>(list: readonly T[]): T {
    return list[this.between(0, list.length - 1)]!;
  }
}

// Few different values, so that conditions and joins often match. Some look
// alike, and some need care: quotes, capitals, accents, and digits as text.
// One known difference is left out: we order text by UTF-16 units and SQLite by
// UTF-8 bytes, so emoji sort differently against a few rare characters.
const TEXTS = ["", " ", "a", "A", "ab", "b", "B", "10", "9", "O'Neil", "é", "पुणे", "😀", "NULL"];

export function randomTables(random: Random): Table[] {
  const t = createTable("t", [
    { name: "id", type: "integer" },
    { name: "a", type: "integer" },
    { name: "b", type: "integer" },
    { name: "c", type: "text" },
    { name: "d", type: "text" },
  ]);
  const s = createTable("s", [
    { name: "id", type: "integer" },
    { name: "a", type: "integer" },
    { name: "c", type: "text" },
  ]);
  const tables = [t, s];
  for (const table of tables) {
    // An index can be made before the rows, which grows it by inserting, or
    // after, which builds it in one go. Small pages make deeper trees.
    const addIndex = () => {
      const columns = table.columns.map(({ name }) => name).filter(() => random.chance(0.4));
      if (random.chance(0.5)) columns.reverse();
      const name = columns.join();
      if (columns.length === 0 || table.indexes.some((i) => i.columnNames.join() === name)) return;
      createIndex(table, columns, name === "id", random.pick([300, 600, 4096]));
    };
    if (random.chance(0.6)) addIndex();
    const rowCount = random.chance(0.05) ? 0 : random.between(1, 120);
    const nulls = random.pick([0, 0.1, 0.4]);
    for (let id = 1; id <= rowCount; id++) {
      insertRow(table, table.columns.map(({ name, type }): Value => {
        if (name === "id") return id;
        if (random.chance(nulls)) return null;
        return type === "integer" ? random.between(-3, 12) : random.pick(TEXTS);
      }));
    }
    addIndex();
    addIndex();
  }
  return tables;
}

/** A table as one query sees it. */
interface Source {
  table: Table;
  /** What goes before each column name: nothing, or a name and a dot. */
  prefix: string;
}

export function randomQuery(random: Random, tables: readonly Table[], join: boolean): TestQuery {
  const first = random.pick(tables);
  const sources: Source[] = [];
  let from: string;
  if (join) {
    // The same table twice is allowed, and then needs two names.
    const second = random.pick(tables);
    const rename = first === second || random.chance(0.3);
    const names = rename ? ["x", "y"] : [first.name, second.name];
    sources.push({ table: first, prefix: `${names[0]}.` }, { table: second, prefix: `${names[1]}.` });
    const label = (table: Table, name: string) => (rename ? `${table.name} ${name}` : name);
    from =
      `${label(first, names[0]!)} JOIN ${label(second, names[1]!)} ON ` +
      joinCondition(random, sources[0]!, sources[1]!);
  } else {
    const style = random.pick(["plain", "full", "alias"]);
    const name = style === "alias" ? "x" : first.name;
    sources.push({ table: first, prefix: style === "plain" ? "" : `${name}.` });
    from = style === "alias" ? `${first.name} AS x` : first.name;
  }

  const columns = sources.flatMap(({ table, prefix }) => table.columns.map((c) => prefix + c.name));
  let sql = `SELECT ${selectList(random, sources, columns)} FROM ${from}`;
  const where: string[] = [];
  if (!join && first.indexes.length > 0 && random.chance(0.4)) {
    // Makes sure that indexes are used often, with one or more of their columns.
    const { columnNames } = random.pick(first.indexes);
    for (const name of columnNames.slice(0, random.between(1, columnNames.length))) {
      const column = first.columns.find((c) => c.name === name)!;
      where.push(`${sources[0]!.prefix}${name} = ${literal(random, first, column)}`);
    }
  }
  if (random.chance(0.7)) where.push(`(${condition(random, sources, random.between(0, 3))})`);
  if (where.length > 0) sql += ` WHERE ${where.join(" AND ")}`;

  let exact = false;
  if (random.chance(0.5)) {
    const keys = Array.from({ length: random.between(1, 2) }, () => random.pick(columns));
    // The first column of every table is unique, so ending with it leaves no ties.
    exact = random.chance(0.7);
    if (exact) keys.push(...sources.map(({ table, prefix }) => prefix + table.columns[0]!.name));
    sql += ` ORDER BY ${keys.map((key) => key + random.pick(["", " ASC", " DESC"])).join(", ")}`;
  }
  const withoutLimit = sql;
  if (random.chance(0.4)) sql += ` LIMIT ${random.pick([0, 1, 2, 5, 20, 1000])}`;
  return { sql, withoutLimit, exact };
}

function selectList(random: Random, sources: readonly Source[], columns: readonly string[]): string {
  if (random.chance(0.2)) return "*";
  if (random.chance(0.1)) {
    const { prefix } = random.pick(sources);
    if (prefix) return `${prefix}*`;
  }
  return Array.from({ length: random.between(1, 4) }, (_, i) => {
    const column = random.pick(columns);
    return random.chance(0.2) ? `${column} AS name${i}` : column;
  }).join(", ");
}

function joinCondition(random: Random, left: Source, right: Source): string {
  const types = (["integer", "text"] as const).filter((type) =>
    [left, right].every(({ table }) => table.columns.some((c) => c.type === type)),
  );
  const type = random.pick(types);
  const column = ({ table, prefix }: Source) =>
    prefix + random.pick(table.columns.filter((c) => c.type === type)).name;
  const operator = random.chance(0.85) ? "=" : random.pick(OPERATORS);
  const sides = [column(left), column(right)];
  if (random.chance(0.5)) sides.reverse();
  const on = sides.join(` ${operator} `);
  return random.chance(0.25) ? `${on} AND ${condition(random, [left, right], 1)}` : on;
}

const OPERATORS = ["=", "!=", "<>", "<", "<=", ">", ">="];

function condition(random: Random, sources: readonly Source[], depth: number): string {
  if (depth === 0) return simpleCondition(random, sources);
  // Brackets are sometimes left out, to check what binds more tightly.
  const part = () => {
    const text = condition(random, sources, depth - 1);
    return random.chance(0.6) ? `(${text})` : text;
  };
  if (random.chance(0.2)) return `NOT ${part()}`;
  return `${part()} ${random.pick(["AND", "AND", "OR"])} ${part()}`;
}

function simpleCondition(random: Random, sources: readonly Source[]): string {
  const { table, prefix } = random.pick(sources);
  const column = random.pick(table.columns);
  const name = prefix + column.name;
  if (random.chance(0.15)) return `${name} IS ${random.pick(["", "NOT "])}NULL`;

  let other = literal(random, table, column);
  if (random.chance(0.15)) {
    const source = random.pick(sources);
    const sameType = source.table.columns.filter(({ type }) => type === column.type);
    other = source.prefix + random.pick(sameType).name;
  }
  // Mostly "=", because that is what an index search needs.
  const operator = random.chance(0.5) ? "=" : random.pick(OPERATORS);
  return random.chance(0.2) ? `${other} ${operator} ${name}` : `${name} ${operator} ${other}`;
}

/** Usually a value that is in the table, so that something matches. */
function literal(random: Random, table: Table, column: Column): string {
  if (random.chance(0.05)) return "NULL";
  const rows = table.pages.length > 0 ? random.pick(table.pages).rows : [];
  let value = rows.length > 0 ? random.pick(rows)[table.columns.indexOf(column)]! : null;
  value ??= column.type === "integer" ? random.between(-3, 12) : random.pick(TEXTS);
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  return String(random.chance(0.1) ? value + 0.5 : value);
}
