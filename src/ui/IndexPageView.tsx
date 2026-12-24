import { useMemo } from "react";
import { formatKey, type Column, type Index, type IndexPage, type Row } from "../engine";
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
  if (page.kind === "leaf") {
    const isText = (i: number) => page.keys.some((key) => typeof key[i] === "string");
    return {
      columns: [
        ...index.columnNames.map((name, i): Column => ({
          name,
          type: isText(i) ? "text" : "integer",
        })),
        { name: "table page", type: "integer" },
        { name: "row", type: "integer" },
      ],
      rows: page.rowIds.map((rowId, i) => [...page.keys[i]!, rowId.page, rowId.slot + 1]),
    };
  }
  return {
    columns: [
      { name: index.columnNames.join(", "), type: "text" },
      { name: "go to index page", type: "integer" },
    ],
    rows: page.children.map((child, i) => [
      i < page.keys.length ? `up to ${formatKey(page.keys[i]!)}` : "anything larger",
      child,
    ]),
  };
}
