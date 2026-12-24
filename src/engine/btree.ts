// A B-tree index: a sorted copy of one or more columns, stored in pages, where
// each entry says which row it came from. Inner pages hold only signposts, so a
// search reads one page per level instead of the whole table.

import type { Step } from "./executor";
import type { RowId, Table } from "./storage";
import { compareKeys, formatKey, PAGE_BYTES, rowBytes, type Key, type Row } from "./values";

/** Bottom level: the keys in order, each with the row it belongs to. */
export interface LeafPage {
  kind: "leaf";
  id: number;
  keys: Key[];
  rowIds: RowId[];
  /** The leaf to the right, for matches that continue past this page. */
  next: number | null;
}

/**
 * Upper levels. No key under `children[i]` is larger than `keys[i]`. The last
 * child has no key: it takes everything larger than the rest.
 */
export interface InnerPage {
  kind: "inner";
  id: number;
  keys: Key[];
  children: number[];
}

export type IndexPage = LeafPage | InnerPage;

export interface Index {
  name: string;
  /** Order matters: rows are sorted by the first column, then the second... */
  columnNames: readonly string[];
  /** Positions of the indexed columns in the table's rows. */
  columns: readonly number[];
  /** A promise that no key appears twice, so a search can stop at one match. */
  unique: boolean;
  pages: IndexPage[];
  root: number;
  /** Space on each page. Smaller pages give a taller tree with fewer keys. */
  pageBytes: number;
}

/** What happened during an insert, in order. */
export type InsertStep =
  | { kind: "followEntry"; page: number; entry: number }
  | { kind: "addToLeaf"; page: number; tooFull: boolean }
  | {
      kind: "splitPage";
      page: number;
      newPage: number;
      /** The key added to the page above, between the two halves. */
      separator: Key;
      parent: number;
      parentIsNew: boolean;
      parentTooFull: boolean;
    };

// The last child of an inner page has a pointer but no key.
const POINTER_BYTES = rowBytes([]);

// A key and its pointer take the same space as a row with those columns.
const entryBytes = (key: Key) => rowBytes(key);

export const keyOf = (index: Pick<Index, "columns">, row: Row): Key =>
  index.columns.map((column) => row[column]!);

/** Builds an index from the rows already in the table, bottom level first. */
export function createIndex(
  table: Table,
  columnNames: readonly string[],
  unique: boolean,
  pageBytes = PAGE_BYTES,
): Index {
  const name = indexName(table, columnNames);
  if (columnNames.length === 0) throw new Error("An index needs at least one column");
  if (new Set(columnNames).size < columnNames.length) {
    throw new Error("A column can appear only once in an index");
  }
  if (table.indexes.some((index) => index.name === name)) {
    throw new Error(`There is already an index on ${name}`);
  }
  const columns = columnNames.map((columnName) => {
    const column = table.columns.findIndex((c) => c.name === columnName);
    if (column === -1) throw new Error(`${table.name} has no column called ${columnName}`);
    return column;
  });

  const entries = table.pages.flatMap((page) =>
    page.rows.map((row, slot) => ({ key: keyOf({ columns }, row), rowId: { page: page.id, slot } })),
  );
  // Sorting keeps table order for equal keys, so their rows are read in order.
  entries.sort((a, b) => compareKeys(a.key, b.key));
  entries.forEach(({ key }, i) => {
    checkKeySize(key, pageBytes);
    if (unique && i > 0 && !key.includes(null) && compareKeys(key, entries[i - 1]!.key) === 0) {
      throw new Error(`${name} is not unique: ${formatKey(key)} appears twice`);
    }
  });

  const pages: IndexPage[] = [];
  const leaves = fillPages(entries, (entry) => entry.key, pageBytes);
  let level = leaves.map((group, i) => {
    const id = pages.length;
    pages.push({
      kind: "leaf",
      id,
      keys: group.map((entry) => entry.key),
      rowIds: group.map((entry) => entry.rowId),
      next: i < leaves.length - 1 ? id + 1 : null,
    });
    return { id, largest: group.at(-1)?.key ?? [] };
  });

  while (level.length > 1) {
    level = fillPages(level, (child) => child.largest, pageBytes).map((group) => {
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
    name,
    columnNames,
    columns,
    unique,
    pages,
    root: level[0]!.id,
    pageBytes,
  };
  table.indexes.push(index);
  return index;
}

function indexName(table: Table, columnNames: readonly string[]): string {
  return columnNames.length === 1
    ? `${table.name}.${columnNames[0]}`
    : `${table.name}(${columnNames.join(", ")})`;
}

/** Splits items into groups that each fit on one page. */
function fillPages<T>(
  items: readonly T[],
  keyFor: (item: T) => Key,
  pageBytes: number,
): T[][] {
  const groups: T[][] = [[]];
  let used = 0;
  for (const item of items) {
    const bytes = entryBytes(keyFor(item));
    if (used + bytes > pageBytes) {
      groups.push([]);
      used = 0;
    }
    groups.at(-1)!.push(item);
    used += bytes;
  }
  return groups;
}

/** Large keys would leave too few entries on a page for the tree to branch. */
function checkKeySize(key: Key, pageBytes: number): void {
  if (entryBytes(key) > pageBytes / 4) throw new Error("Key is too large to index");
}

/** Fails if the key cannot be added. Run it before changing the table. */
export function checkNewKey(index: Index, key: Key): void {
  checkKeySize(key, index.pageBytes);
  if (!index.unique || key.includes(null)) return;
  if (!searchIndex(index, key, []).next().done) {
    throw new Error(`${index.name} must be unique, and ${formatKey(key)} is already there`);
  }
}

/**
 * Adds a key to the leaf where it belongs. If that page is now too full, it
 * splits in two, and the page above gains an entry. That page may then split
 * as well, and so on up to the root.
 */
export function insertKey(
  index: Index,
  key: Key,
  rowId: RowId,
  onStep: (step: InsertStep) => void = () => {},
): void {
  const path: { page: InnerPage; entry: number }[] = [];
  let page = index.pages[index.root]!;
  while (page.kind === "inner") {
    const entry = firstAbove(page.keys, key);
    path.push({ page, entry });
    onStep({ kind: "followEntry", page: page.id, entry });
    page = index.pages[page.children[entry]!]!;
  }

  // Equal keys stay in the order they were added.
  const position = firstAbove(page.keys, key);
  page.keys.splice(position, 0, key);
  page.rowIds.splice(position, 0, rowId);
  onStep({ kind: "addToLeaf", page: page.id, tooFull: isTooFull(index, page) });

  let full: IndexPage = page;
  while (isTooFull(index, full)) {
    const { separator, newPage } = split(index, full);
    const above = path.pop();
    let parent: InnerPage;
    if (above) {
      parent = above.page;
      parent.keys.splice(above.entry, 0, separator);
      parent.children.splice(above.entry + 1, 0, newPage);
    } else {
      // Only the root has nothing above it. A new root makes the tree taller
      // everywhere at once, which is why all leaves stay at the same depth.
      parent = {
        kind: "inner",
        id: index.pages.length,
        keys: [separator],
        children: [full.id, newPage],
      };
      index.pages.push(parent);
      index.root = parent.id;
    }
    onStep({
      kind: "splitPage",
      page: full.id,
      newPage,
      separator,
      parent: parent.id,
      parentIsNew: !above,
      parentTooFull: isTooFull(index, parent),
    });
    full = parent;
  }
}

/** Moves the upper half of a page to a new page on its right. */
function split(index: Index, page: IndexPage): { separator: Key; newPage: number } {
  const id = index.pages.length;
  const middle = halfway(page.keys);

  if (page.kind === "leaf") {
    const keys = page.keys.splice(middle);
    const rowIds = page.rowIds.splice(middle);
    index.pages.push({ kind: "leaf", id, keys, rowIds, next: page.next });
    page.next = id;
    // The separator is a copy: the key itself stays in the left leaf.
    return { separator: page.keys.at(-1)!, newPage: id };
  }

  const keys = page.keys.splice(middle);
  const children = page.children.splice(middle);
  index.pages.push({ kind: "inner", id, keys, children });
  // The last key moves up, since the left page's last child needs no key.
  return { separator: page.keys.pop()!, newPage: id };
}

/** How many keys fill the first half of the page's space. */
function halfway(keys: readonly Key[]): number {
  const half = sumBytes(keys) / 2;
  let used = 0;
  const last = keys.findIndex((key) => (used += entryBytes(key)) >= half);
  return last + 1;
}

const sumBytes = (keys: readonly Key[]) =>
  keys.reduce<number>((sum, key) => sum + entryBytes(key), 0);

function isTooFull(index: Index, page: IndexPage): boolean {
  const pointer = page.kind === "inner" ? POINTER_BYTES : 0;
  return sumBytes(page.keys) + pointer > index.pageBytes;
}

/**
 * Finds every row with this key, recording each index page it reads. The key
 * may cover only the first columns of the index: those rows are still next to
 * each other. Rows matching only a later column are scattered, so it cannot
 * start from the second column.
 */
export function* searchIndex(index: Index, key: Key, steps: Step[]): Generator<RowId> {
  const oneAtMost = index.unique && key.length === index.columns.length;
  const isMatch = (found: Key | undefined) =>
    found !== undefined && compareKeys(found, key) === 0;

  let page = index.pages[index.root]!;
  while (page.kind === "inner") {
    const entry = firstAtLeast(page.keys, key);
    steps.push({ kind: "readIndexPage", page: page.id, entry });
    page = index.pages[page.children[entry]!]!;
  }

  let leaf: LeafPage | null = page;
  while (leaf) {
    let entry = firstAtLeast(leaf.keys, key);
    const found = isMatch(leaf.keys[entry]);
    steps.push({ kind: "readIndexPage", page: leaf.id, entry: found ? entry : null });

    for (; isMatch(leaf.keys[entry]); entry++) {
      yield leaf.rowIds[entry]!;
      if (oneAtMost) return;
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
function firstAtLeast(keys: readonly Key[], key: Key): number {
  let low = 0;
  let high = keys.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (compareKeys(keys[middle]!, key) < 0) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The position of the first key larger than `key`, or the number of keys. */
function firstAbove(keys: readonly Key[], key: Key): number {
  let position = firstAtLeast(keys, key);
  while (position < keys.length && compareKeys(keys[position]!, key) === 0) position += 1;
  return position;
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
