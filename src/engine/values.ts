// Values: how big they are, and how they are ordered.

export type Value = number | string | null;
export type Row = readonly Value[];

export const PAGE_BYTES = 4096;

// Simplified sizes. Real databases also store page headers and pack values
// differently, but the effect is the same: wider rows mean fewer per page.
const ROW_OVERHEAD = 8;
const INTEGER_BYTES = 8;

export function rowBytes(row: Row): number {
  let bytes = ROW_OVERHEAD;
  for (const value of row) {
    if (typeof value === "number") bytes += INTEGER_BYTES;
    else if (typeof value === "string") bytes += utf8Bytes(value);
  }
  return bytes;
}

/** The values an index is sorted by: one for each of its columns. */
export type Key = readonly Value[];

/** Compares column by column, so later columns only matter in a tie. */
export function compareKeys(a: Key, b: Key): number {
  for (let i = 0; i < a.length && i < b.length; i++) {
    const order = compareValues(a[i]!, b[i]!);
    if (order !== 0) return order;
  }
  return 0;
}

export function formatKey(key: Key): string {
  return key.map((value) => value ?? "NULL").join(", ");
}

/** Sort order for values. NULL comes before everything else, as in SQLite. */
export function compareValues(a: Value, b: Value): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}
