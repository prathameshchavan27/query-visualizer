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
 * Upper levels. No key under `children[i]` is larger than `keys[i]`. The last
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
      separator: Value;
      parent: number;
      parentIsNew: boolean;
      parentTooFull: boolean;
    };

// The last child of an inner page has a pointer but no key.
const POINTER_BYTES = rowBytes([]);

// A key and its pointer take the same space as a one-column row.
const entryBytes = (key: Value) => rowBytes([key]);

/** Builds an index from the rows already in the table, bottom level first. */
export function createIndex(
  table: Table,
  columnName: string,
  unique: boolean,
  pageBytes = PAGE_BYTES,
): Index {
  const column = table.columns.findIndex((c) => c.name === columnName);
  if (column === -1) throw new Error(`${table.name} has no column called ${columnName}`);

  const entries = table.pages.flatMap((page) =>
    page.rows.map((row, slot) => ({ key: row[column]!, rowId: { page: page.id, slot } })),
  );
  // Sorting keeps table order for equal keys, so their rows are read in order.
  entries.sort((a, b) => compareValues(a.key, b.key));
  entries.forEach(({ key }, i) => {
    checkKeySize(key, pageBytes);
    if (unique && i > 0 && key !== null && key === entries[i - 1]!.key) {
      throw new Error(`${table.name}.${columnName} is not unique: ${key} appears twice`);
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
    return { id, largest: group.at(-1)?.key ?? null };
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
    name: `${table.name}.${columnName}`,
    columnName,
    column,
    unique,
    pages,
    root: level[0]!.id,
    pageBytes,
  };
  table.indexes.push(index);
  return index;
}

/** Splits items into groups that each fit on one page. */
function fillPages<T>(
  items: readonly T[],
  keyOf: (item: T) => Value,
  pageBytes: number,
): T[][] {
  const groups: T[][] = [[]];
  let used = 0;
  for (const item of items) {
    const bytes = entryBytes(keyOf(item));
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
function checkKeySize(key: Value, pageBytes: number): void {
  if (entryBytes(key) > pageBytes / 4) throw new Error("Key is too large to index");
}

/** Fails if the key cannot be added. Run it before changing the table. */
export function checkNewKey(index: Index, key: Value): void {
  checkKeySize(key, index.pageBytes);
  if (!index.unique || key === null) return;
  if (!searchIndex(index, key, []).next().done) {
    throw new Error(`${index.name} must be unique, and ${key} is already there`);
  }
}

/**
 * Adds a key to the leaf where it belongs. If that page is now too full, it
 * splits in two, and the page above gains an entry. That page may then split
 * as well, and so on up to the root.
 */
export function insertKey(
  index: Index,
  key: Value,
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
function split(index: Index, page: IndexPage): { separator: Value; newPage: number } {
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
function halfway(keys: readonly Value[]): number {
  const half = sumBytes(keys) / 2;
  let used = 0;
  const last = keys.findIndex((key) => (used += entryBytes(key)) >= half);
  return last + 1;
}

const sumBytes = (keys: readonly Value[]) =>
  keys.reduce<number>((sum, key) => sum + entryBytes(key), 0);

function isTooFull(index: Index, page: IndexPage): boolean {
  const pointer = page.kind === "inner" ? POINTER_BYTES : 0;
  return sumBytes(page.keys) + pointer > index.pageBytes;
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

/** The position of the first key larger than `key`, or the number of keys. */
function firstAbove(keys: readonly Value[], key: Value): number {
  let position = firstAtLeast(keys, key);
  while (position < keys.length && keys[position] === key) position += 1;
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
