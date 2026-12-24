import { useState } from "react";
import type { Index } from "../engine";
import { IndexPageView } from "./IndexPageView";
import { IndexTree } from "./IndexTree";

/** Lets the user walk down the tree by hand, starting at the root. */
export function IndexBrowser({ index }: { index: Index }) {
  const [pageId, setPageId] = useState(index.root);
  const page = index.pages[pageId]!;

  return (
    <>
      <p className="note">
        A copy of {index.columnNames.length === 1 ? "one column" : "these columns"}, sorted by {index.columnNames.join(", then by ")}, stored in{" "}
        {index.pages.length} {index.pages.length === 1 ? "page" : "pages"} of its own. Each
        entry says where to look next.
      </p>
      <IndexTree
        index={index}
        classOf={(id) => (id === pageId ? "current" : undefined)}
        onSelect={setPageId}
      />
      <div className="storage-head">
        <p className="note" aria-live="polite">
          {pageId === index.root ? "Root" : page.kind === "leaf" ? "Leaf" : "Middle level"} (index page {pageId}):{" "}
          {page.kind === "inner"
            ? `${page.children.length} signposts to lower pages.`
            : `${page.keys.length} entries, each pointing to a row in the table.`}
        </p>
        <button
          className="tab"
          disabled={pageId === index.root}
          onClick={() => setPageId(index.root)}
        >
          Back to root
        </button>
      </div>
      <IndexPageView index={index} pageId={pageId} onFollow={setPageId} />
    </>
  );
}
