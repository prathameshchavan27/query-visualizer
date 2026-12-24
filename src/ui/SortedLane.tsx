import { useMemo } from "react";
import type { JoinSide, KeyedRow, RowId } from "../engine";
import { JoinPageMap } from "./JoinLane";
import type { LoopSide } from "./joinPlayback";
import { RowsTable } from "./RowsTable";

const BLOCK = 50;

interface Props {
  side: JoinSide;
  keyName: string;
  loop: LoopSide;
  sorted: readonly KeyedRow[];
  isSorted: boolean;
  /** Position in the sorted list, once merging has begun. */
  place: number | undefined;
  /** The row behind the latest result, to show instead. */
  result: RowId | undefined;
}

/** One table of a merge join: its pages, then its rows in key order. */
export function SortedLane({ side, keyName, loop, sorted, isSorted, place, result }: Props) {
  const found = useMemo(() => {
    const index = result
      ? sorted.findIndex(({ id }) => id.page === result.page && id.slot === result.slot)
      : -1;
    return index === -1 ? undefined : index;
  }, [sorted, result]);
  const at = found ?? place;
  const start = Math.floor((at ?? 0) / BLOCK) * BLOCK;
  const rows = useMemo(
    () => sorted.slice(start, start + BLOCK).map(({ row }) => row),
    [sorted, start],
  );

  return (
    <div className="lane">
      <h3>{side.name}, sorted by {keyName}</h3>
      <JoinPageMap side={side} loop={loop} current={isSorted ? null : loop.page} />
      {!isSorted ? (
        <p className="note">{loop.page === null ? "Not started." : "Reading, to sort afterwards."}</p>
      ) : (
        <>
          <p className="note">
            {at === undefined
              ? `Sorted ${sorted.length.toLocaleString("en")} rows`
              : `Row ${(at + 1).toLocaleString("en")} of ${sorted.length.toLocaleString("en")}`}
          </p>
          <RowsTable
            label={`${side.name}, sorted by ${keyName}`}
            columns={side.table.columns}
            rows={rows}
            highlighted={at === undefined ? undefined : at - start}
          />
        </>
      )}
    </div>
  );
}
