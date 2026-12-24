import { useMemo } from "react";
import type { Column, JoinSide, KeyedRow, RowId } from "../engine";
import type { JoinPlayback } from "./joinPlayback";
import { PageMap } from "./PageMap";
import { RowsTable } from "./RowsTable";

// A big hash table has too many buckets to draw, so one square covers several.
const MAX_SQUARES = 256;

interface Props {
  buckets: readonly KeyedRow[][];
  inner: JoinSide;
  now: JoinPlayback;
  /** The inner row behind the latest result, to show instead. */
  result: RowId | undefined;
}

export function HashTablePanel({ buckets, inner, now, result }: Props) {
  const perSquare = Math.ceil(buckets.length / MAX_SQUARES);
  const squares = useMemo(
    () => Array.from({ length: Math.ceil(buckets.length / perSquare) }, (_, i) => i),
    [buckets, perSquare],
  );
  const filled = new Set<number>();
  for (const bucket of now.bucketsFilled) filled.add(Math.floor(bucket / perSquare));

  const found = useMemo(() => result && findRow(buckets, result), [buckets, result]);
  const id = found?.bucket ?? now.bucket?.id;
  const entry = found?.entry ?? now.entry ?? undefined;
  const size = found ? Infinity : (now.bucket?.entries ?? 0);
  const rows = useMemo(
    () => (id === undefined ? [] : buckets[id]!.slice(0, size).map(({ row }) => row)),
    [buckets, id, size],
  );
  const checked = useMemo(() => {
    if (!found) return now.entriesChecked;
    const only: boolean[] = [];
    only[found.entry] = true;
    return only;
  }, [found, now]);
  const columns: readonly Column[] = inner.table.columns;

  return (
    <div className="lane">
      <h3>Hash table of {inner.name}</h3>
      <p className="note">
        {buckets.length.toLocaleString("en")} buckets
        {perSquare > 1 && `, ${perSquare} to a square`}. {now.bucketsFilled.size.toLocaleString("en")}{" "}
        have rows.
      </p>
      <PageMap
        noun={perSquare > 1 ? "Group" : "Bucket"}
        pages={squares}
        classOf={(square) =>
          id !== undefined && square === Math.floor(id / perSquare)
            ? "current"
            : filled.has(square)
              ? "read"
              : undefined
        }
      />
      {id === undefined ? (
        <p className="note">No bucket in use.</p>
      ) : (
        <>
          <p className="note">
            Bucket {id.toLocaleString("en")}: {rows.length === 0 ? "empty" : `${rows.length.toLocaleString("en")} ${rows.length === 1 ? "row" : "rows"}`}
          </p>
          {rows.length > 0 && (
            <RowsTable
              label={`Rows in bucket ${id}`}
              columns={columns}
              rows={rows.slice(0, MAX_ROWS)}
              checked={now.probing ? checked : undefined}
              highlighted={entry !== undefined && entry < MAX_ROWS ? entry : undefined}
            />
          )}
          {rows.length > MAX_ROWS && <p className="note">Showing the first {MAX_ROWS} rows.</p>}
        </>
      )}
    </div>
  );
}

// Thousands of rows can share a bucket if they have the same key.
const MAX_ROWS = 100;

function findRow(buckets: readonly KeyedRow[][], { page, slot }: RowId) {
  for (const [bucket, entries] of buckets.entries()) {
    const entry = entries.findIndex(({ id }) => id.page === page && id.slot === slot);
    if (entry !== -1) return { bucket, entry };
  }
  return undefined;
}
