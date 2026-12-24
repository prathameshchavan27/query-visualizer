import { useMemo } from "react";
import type { Column, Index, IndexPage, Row } from "../engine";
import { RowsTable } from "./RowsTable";

interface Props {
  index: Index;
  pageId: number;
  highlighted?: number;
  /** Lets the user open the page that an entry leads to. */
  onFollow?: (page: number) => void;
}

/** What is written on one index page. */
export function IndexPageView({ index, pageId, highlighted, onFollow }: Props) {
  const page = index.pages[pageId]!;
  const { columns, rows } = useMemo(() => toTable(index, page), [index, page]);

  return (
    <RowsTable
      key={pageId} // Start each page scrolled to the top.
      label={`Entries on index page ${pageId}`}
      columns={columns}
      rows={rows}
      highlighted={highlighted}
      onOpen={
        onFollow && page.kind === "inner"
          ? (entry) => onFollow(page.children[entry]!)
          : undefined
      }
    />
  );
}

function toTable(index: Index, page: IndexPage): { columns: Column[]; rows: Row[] } {
  const name = index.columnName;
  if (page.kind === "leaf") {
    return {
      columns: [
        { name, type: typeof page.keys[0] === "string" ? "text" : "integer" },
        { name: "table page", type: "integer" },
        { name: "row", type: "integer" },
      ],
      rows: page.rowIds.map((rowId, i) => [page.keys[i]!, rowId.page, rowId.slot + 1]),
    };
  }
  return {
    columns: [
      { name, type: "text" },
      { name: "go to index page", type: "integer" },
    ],
    rows: page.children.map((child, i) => [
      i < page.keys.length ? `up to ${page.keys[i]}` : "anything larger",
      child,
    ]),
  };
}
