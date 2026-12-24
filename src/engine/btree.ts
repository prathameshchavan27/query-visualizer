// A B-tree index: a sorted copy of one column, stored in pages, where each
// entry says which row it came from. Inner pages hold only signposts, so a
// search reads one page per level instead of the whole table.

import type { Step } from "./executor";
import type { RowId, Table } from "./storage";
import { compareValues, PAGE_BYTES, rowBytes, type Value } from "./values";

/** Bottom level: the keys in order, each with the row it belongs to. */
export interface LeafPage {
  kind: "leaf";
  id: number;
  keys: Value[];
  rowIds: RowId[];
  /** The leaf to the right, for matches that continue past this page. */
  next: number | null;
}

/**
 * Upper levels. `keys[i]` is the largest key under `children[i]`. The last
 * child has no key: it takes everything larger than the rest.
 */
export interface InnerPage {
  kind: "inner";
  id: number;
  keys: Value[];
  children: number[];
}

export type IndexPage = LeafPage | InnerPage;

export interface Index {
  name: string;
  columnName: string;
  /** Position of the indexed column in the table's rows. */
  column: number;
  /** A promise that no key appears twice, so a search can stop at one match. */
  unique: boolean;
  pages: IndexPage[];
  root: number;
}

// A key and its pointer take the same space as a one-column row.
const entryBytes = (key: Value) => rowBytes([key]);

/** Builds an index from the rows already in the table, bottom level first. */
export function createIndex(table: Table, columnName: string, unique: boolean): Index {
  const column = table.columns.findIndex((c) => c.name === columnName);
  if (column === -1) throw new Error(`${table.name} has no column called ${columnName}`);

  const entries = table.pages.flatMap((page) =>
    page.rows.map((row, slot) => ({ key: row[column]!, rowId: { page: page.id, slot } })),
  );
  // Sorting keeps table order for equal keys, so their rows are read in order.
  entries.sort((a, b) => compareValues(a.key, b.key));
  entries.forEach(({ key }, i) => {
    if (entryBytes(key) > PAGE_BYTES / 4) {
      throw new Error("Key is too large to index");
    }
    if (unique && i > 0 && key !== null && key === entries[i - 1]!.key) {
      throw new Error(`${table.name}.${columnName} is not unique: ${key} appears twice`);
    }
  });

  const pages: IndexPage[] = [];
  const leaves = fillPages(entries, (entry) => entry.key);
  let level = leaves.map((group, i) => {
    const id = pages.length;
    pages.push({
      kind: "leaf",
      id,
      keys: group.map((entry) => entry.key),
      rowIds: group.map((entry) => entry.rowId),
      next: i < leaves.length - 1 ? id + 1 : null,
    });
    return { id, largest: group.at(-1)?.key ?? null };
  });

  while (level.length > 1) {
    level = fillPages(level, (child) => child.largest).map((group) => {
      const id = pages.length;
      pages.push({
        kind: "inner",
        id,
        keys: group.slice(0, -1).map((child) => child.largest),
        children: group.map((child) => child.id),
      });
      return { id, largest: group.at(-1)!.largest };
    });
  }

  const index: Index = {
    name: `${table.name}.${columnName}`,
    columnName,
    column,
    unique,
    pages,
    root: level[0]!.id,
  };
  table.indexes.push(index);
  return index;
}

/** Splits items into groups that each fit on one page. */
function fillPages<T>(items: readonly T[], keyOf: (item: T) => Value): T[][] {
  const groups: T[][] = [[]];
  let used = 0;
  for (const item of items) {
    const bytes = entryBytes(keyOf(item));
    if (used + bytes > PAGE_BYTES) {
      groups.push([]);
      used = 0;
    }
    groups.at(-1)!.push(item);
    used += bytes;
  }
  return groups;
}

/** Finds every row with this key, recording each index page it reads. */
export function* searchIndex(index: Index, key: Value, steps: Step[]): Generator<RowId> {
  let page = index.pages[index.root]!;
  while (page.kind === "inner") {
    const entry = firstAtLeast(page.keys, key);
    steps.push({ kind: "readIndexPage", page: page.id, entry });
    page = index.pages[page.children[entry]!]!;
  }

  let leaf: LeafPage | null = page;
  while (leaf) {
    let entry = firstAtLeast(leaf.keys, key);
    const found = leaf.keys[entry] === key;
    steps.push({ kind: "readIndexPage", page: leaf.id, entry: found ? entry : null });

    for (; leaf.keys[entry] === key; entry++) {
      yield leaf.rowIds[entry]!;
      if (index.unique) return;
    }
    // Only when matches reach the end of a leaf can the next one hold more.
    if (entry < leaf.keys.length || leaf.next === null) return;
    leaf = index.pages[leaf.next] as LeafPage;
  }
}

/**
 * Binary search: the position of the first key that is not smaller than
 * `key`, or the number of keys if all are smaller.
 */
function firstAtLeast(keys: readonly Value[], key: Value): number {
  let low = 0;
  let high = keys.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (compareValues(keys[middle]!, key) < 0) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The page ids on each level, from the root down to the leaves. */
export function indexLevels(index: Index): number[][] {
  const levels = [[index.root]];
  for (;;) {
    const below = levels.at(-1)!.flatMap((id) => {
      const page = index.pages[id]!;
      return page.kind === "inner" ? page.children : [];
    });
    if (below.length === 0) return levels;
    levels.push(below);
  }
}
