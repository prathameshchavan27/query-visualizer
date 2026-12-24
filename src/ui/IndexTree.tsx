import { useMemo } from "react";
import { indexLevels, type Index } from "../engine";
import { PageMap } from "./PageMap";

interface Props {
  index: Index;
  classOf: (page: number) => string | undefined;
  onSelect?: (page: number) => void;
}

/** The tree's pages, one row of squares per level, with the root on top. */
export function IndexTree({ index, classOf, onSelect }: Props) {
  const levels = useMemo(() => indexLevels(index), [index]);

  return (
    <div className="index-tree">
      {levels.map((pages, depth) => (
        <div key={depth}>
          <small>{levelName(depth, levels.length)}</small>
          <PageMap pages={pages} classOf={classOf} onSelect={onSelect} />
        </div>
      ))}
    </div>
  );
}

function levelName(depth: number, height: number): string {
  if (depth === 0) return "Root";
  return depth === height - 1 ? "Leaves" : `Level ${depth + 1}`;
}
