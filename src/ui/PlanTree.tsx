import type { BoundQuery, PlanNode, RowCount } from "../engine";
import {
  columnNames,
  describeConditions,
  describeCount,
  describeMiss,
  describeStep,
} from "./describePlan";

interface Props {
  query: BoundQuery;
  tree: PlanNode;
  /** Real counts by node id, once the plan has run to the end. */
  counts: ReadonlyMap<string, RowCount> | null;
}

/** Draws a plan as nested boxes. Rows flow from the lowest boxes to the top. */
export function PlanTree({ query, tree, counts }: Props) {
  return (
    <>
      <h2>Steps of this method</h2>
      <p className="note">
        Read it from the bottom up. Each step passes its rows to the one above.
      </p>
      <ul className="plan-tree">
        <Step node={tree} names={columnNames(query)} counts={counts} />
      </ul>
    </>
  );
}

interface StepProps {
  node: PlanNode;
  names: readonly string[];
  counts: ReadonlyMap<string, RowCount> | null;
}

function Step({ node, names, counts }: StepProps) {
  const actual = counts?.get(node.id);
  const miss = actual && describeMiss(node.estimate, actual);
  return (
    <li>
      <div className={miss ? "plan-step missed" : "plan-step"}>
        <strong>{describeStep(node, names)}</strong>
        {describeConditions(node, names).map((line) => (
          <code key={line}>{line}</code>
        ))}
        <span>Estimated {describeCount(node.estimate)}</span>
        {actual && <span>Actual {describeCount(actual)}</span>}
        {miss && <em>{miss}</em>}
      </div>
      {node.children.length > 0 && (
        <ul>
          {node.children.map((child) => (
            <Step key={child.id} node={child} names={names} counts={counts} />
          ))}
        </ul>
      )}
    </li>
  );
}
