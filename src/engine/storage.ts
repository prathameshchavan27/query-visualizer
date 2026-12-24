// Tables store their rows in fixed-size pages. A database reads and writes
// whole pages, so the number of pages touched is the main cost of a query.

import type { Index } from "./btree";

export type Value = number | string | null;
export type Row = readonly Value[];

export interface Column {
  name: string;
  type: "integer" | "text";
}

export interface Page {
  id: number;
  rows: Row[];
  usedBytes: number;
}

export interface Table {
  name: string;
  columns: readonly Column[];
  pages: Page[];
  rowCount: number;
  indexes: Index[];
}

/** Where a row lives. Indexes will store these to find rows quickly. */
export interface RowId {
  page: number;
  slot: number;
}

export const PAGE_BYTES = 4096;

// Simplified sizes. Real databases also store page headers and pack values
// differently, but the effect is the same: wider rows mean fewer per page.
const ROW_OVERHEAD = 8;
const INTEGER_BYTES = 8;

export function createTable(name: string, columns: readonly Column[]): Table {
  return { name, columns, pages: [], rowCount: 0, indexes: [] };
}

export function rowBytes(row: Row): number {
  let bytes = ROW_OVERHEAD;
  for (const value of row) {
    if (typeof value === "number") bytes += INTEGER_BYTES;
    else if (typeof value === "string") bytes += utf8Bytes(value);
  }
  return bytes;
}

/** Adds a row to the last page, or to a new page when it does not fit. */
export function insertRow(table: Table, row: Row): RowId {
  checkRow(table, row);
  if (table.indexes.length > 0) {
    throw new Error("Adding rows to an indexed table is not supported yet");
  }

  const bytes = rowBytes(row);
  if (bytes > PAGE_BYTES) {
    throw new Error(`Row needs ${bytes} bytes but a page holds ${PAGE_BYTES}`);
  }

  let page = table.pages.at(-1);
  if (!page || page.usedBytes + bytes > PAGE_BYTES) {
    page = { id: table.pages.length, rows: [], usedBytes: 0 };
    table.pages.push(page);
  }

  page.rows.push(row);
  page.usedBytes += bytes;
  table.rowCount += 1;
  return { page: page.id, slot: page.rows.length - 1 };
}

/** Sort order for values. NULL comes before everything else, as in SQLite. */
export function compareValues(a: Value, b: Value): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

function checkRow(table: Table, row: Row): void {
  if (row.length !== table.columns.length) {
    throw new Error(
      `${table.name} has ${table.columns.length} columns but got ${row.length} values`,
    );
  }
  table.columns.forEach((column, i) => {
    const value = row[i];
    if (value === null) return;
    const valid =
      column.type === "integer"
        ? Number.isSafeInteger(value)
        : typeof value === "string";
    if (!valid) {
      throw new Error(`${table.name}.${column.name} must be ${column.type}`);
    }
  });
}

function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}
