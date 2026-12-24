import { useEffect, useRef } from "react";
import { formatKey, type Index, type IndexPage } from "../engine";

interface Props {
  index: Pick<Index, "pages" | "root">;
  /** Pages to outline. */
  active: ReadonlySet<number>;
  /** A page that no longer fits its entries. */
  tooFull: number | null;
  /** A key to pick out, as shown on the page. */
  newKey: string | null;
}

/** Draws every page with its keys. Only suitable for small trees. */
export function TreeDiagram({ index, active, tooFull, newKey }: Props) {
  const box = useRef<HTMLDivElement>(null);

  // Keep the page being changed in view, by scrolling this box only.
  useEffect(() => {
    const target = box.current?.querySelector<HTMLElement>(".tree-page.active");
    if (!box.current || !target) return;
    const offset = target.getBoundingClientRect().left - box.current.getBoundingClientRect().left;
    box.current.scrollLeft += offset - (box.current.clientWidth - target.offsetWidth) / 2;
  }, [index, active]);

  const branch = (id: number) => {
    const page = index.pages[id]!;
    const className = [
      "tree-page",
      active.has(id) && "active",
      id === tooFull && "too-full",
    ].filter(Boolean).join(" ");

    return (
      <li key={id}>
        <span className={className}>
          {labels(page).map((label, i) => (
            <span key={i} className={page.kind === "leaf" && label === newKey ? "new-key" : undefined}>
              {label}
            </span>
          ))}
        </span>
        {page.kind === "inner" && <ul>{page.children.map(branch)}</ul>}
      </li>
    );
  };

  return (
    <div ref={box} className="tree-diagram" tabIndex={0} role="region" aria-label="Tree diagram">
      <ul>{branch(index.root)}</ul>
    </div>
  );
}

function labels(page: IndexPage): string[] {
  const keys = page.keys.map(formatKey);
  return page.kind === "leaf" ? keys : [...keys.map((key) => `≤ ${key}`), "rest"];
}
