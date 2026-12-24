// Tables store their rows in fixed-size pages. A database reads and writes
// whole pages, so the number of pages touched is the main cost of a query.

import { checkNewKey, insertKey, keyOf, type Index, type InsertStep } from "./btree";
import { PAGE_BYTES, rowBytes, type Row } from "./values";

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

export function createTable(name: string, columns: readonly Column[]): Table {
  return { name, columns, pages: [], rowCount: 0, indexes: [] };
}

/**
 * Adds a row to the last page, or to a new page when it does not fit, and then
 * to every index. `onStep` follows the index changes.
 */
export function insertRow(
  table: Table,
  row: Row,
  onStep?: (step: InsertStep) => void,
): RowId {
  checkRow(table, row);

  const bytes = rowBytes(row);
  if (bytes > PAGE_BYTES) {
    throw new Error(`Row needs ${bytes} bytes but a page holds ${PAGE_BYTES}`);
  }

  // Check everything before changing anything, so a failed insert adds nothing.
  for (const index of table.indexes) checkNewKey(index, keyOf(index, row));

  let page = table.pages.at(-1);
  if (!page || page.usedBytes + bytes > PAGE_BYTES) {
    page = { id: table.pages.length, rows: [], usedBytes: 0 };
    table.pages.push(page);
  }

  page.rows.push(row);
  page.usedBytes += bytes;
  table.rowCount += 1;

  const rowId = { page: page.id, slot: page.rows.length - 1 };
  for (const index of table.indexes) insertKey(index, keyOf(index, row), rowId, onStep);
  return rowId;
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
