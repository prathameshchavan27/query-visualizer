import { useMemo } from "react";
import type { JoinSide, RowId } from "../engine";
import type { LoopSide } from "./joinPlayback";
import { PageMap } from "./PageMap";
import { RowsTable } from "./RowsTable";

interface Props {
  title: string;
  checkedLabel: string;
  side: JoinSide;
  loop: LoopSide;
  /** Whether this table is being read now. */
  active: boolean;
  /** The row behind the latest result, to show instead of the loop's place. */
  result: RowId | undefined;
}

/** One table of a join: its pages, and the rows of the page in use. */
export function JoinLane({ title, checkedLabel, side: { table }, loop, active, result }: Props) {
  const page = result?.page ?? loop.page;
  const slot = result?.slot ?? loop.slot ?? undefined;
  const checked = useMemo(() => {
    if (!result) return loop.checked;
    const only: boolean[] = [];
    only[result.slot] = true;
    return only;
  }, [result, loop]);

  return (
    <div className="lane">
      <h3>{title}</h3>
      <p className="note">{table.rowCount.toLocaleString("en")} rows</p>
      <JoinPageMap side={{ table, name: title }} loop={loop} current={active || result ? page : null} />
      {page === null ? (
        <p className="note">Not started.</p>
      ) : (
        <>
          <p className="note">Page {page}</p>
          <RowsTable
            label={`${title}, page ${page}`}
            columns={table.columns}
            rows={table.pages[page]!.rows}
            checked={checked}
            checkedLabel={checkedLabel}
            highlighted={slot}
          />
        </>
      )}
    </div>
  );
}

interface MapProps {
  side: JoinSide;
  loop: LoopSide;
  current: number | null;
}

export function JoinPageMap({ side: { table }, loop, current }: MapProps) {
  const pages = useMemo(() => table.pages.map((page) => page.id), [table]);
  return (
    <PageMap
      pages={pages}
      classOf={(id) => {
        if (id === current) return "current";
        if (loop.matched.has(id)) return "matched";
        return loop.visited.has(id) ? "read" : undefined;
      }}
    />
  );
}
