import { useEffect, useRef, useState } from "react";
import type { Baseline, Challenge, Verdict } from "../engine";
import { formatCost } from "./formatCost";
import { isPhone } from "./useScrollToOnPhone";

interface Props {
  challenge: Challenge;
  baseline: Baseline;
  /** Null until the query has run. */
  verdict: Verdict | null;
  onStartAgain: () => void;
  onLeave: () => void;
  /** Null on the last challenge. */
  onNext: (() => void) | null;
}

const RULES = {
  index: "Add one index and leave the query as it is. Use + Add index under Storage.",
  query: "Rewrite the query so that it returns the same rows. Do not add an index.",
};

export function ChallengePanel({ challenge, baseline, verdict, onStartAgain, onLeave, onNext }: Props) {
  const [hintsShown, setHintsShown] = useState(0);
  const { name, story, fix, goal, hints } = challenge;

  // The button that starts a challenge is further down the page.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In braces, because newer browsers return a promise, which React rejects.
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);
  useEffect(() => {
    if (verdict && isPhone()) panel.current?.scrollIntoView();
  }, [verdict]);

  return (
    <div className="challenge" ref={panel}>
      <h2>Challenge: {name}</h2>
      <p>{story}</p>
      <p>{RULES[fix]}</p>
      <dl className="facts">
        <div>
          <dt>Cost now</dt>
          <dd>{formatCost(baseline.cost)}</dd>
        </div>
        <div>
          <dt>Goal</dt>
          <dd>{formatCost(goal)} or less</dd>
        </div>
      </dl>
      {hintsShown > 0 && (
        <ol className="hints">
          {hints.slice(0, hintsShown).map((hint) => <li key={hint}>{hint}</li>)}
        </ol>
      )}
      <p className={verdict?.kind === "solved" ? "solved" : undefined} role="status">
        {describeVerdict(verdict, challenge, baseline)}
      </p>
      <div className="examples">
        {verdict?.kind === "solved" && onNext && <button onClick={onNext}>Next challenge</button>}
        {hintsShown < hints.length && (
          <button className="tab" onClick={() => setHintsShown(hintsShown + 1)}>
            {hintsShown === 0 ? "Show a hint" : "Show another hint"}
          </button>
        )}
        <button className="tab" onClick={onStartAgain}>Start again</button>
        <button className="tab" onClick={onLeave}>Leave challenge</button>
      </div>
    </div>
  );
}

function describeVerdict(verdict: Verdict | null, { fix, goal }: Challenge, { cost }: Baseline): string {
  if (!verdict) return "Press Run query to check your answer.";
  switch (verdict.kind) {
    case "solved":
      return `Solved! The cost went from ${formatCost(cost)} to ${formatCost(verdict.cost)}.`;
    case "tooSlow":
      return `Right rows, but it cost ${formatCost(verdict.cost)}. The goal is ${formatCost(goal)}.`;
    case "stopped":
      return "This plan was stopped because it needs too many comparisons.";
    case "wrongRows":
      return "This does not return the same columns and rows as the original query.";
    case "queryChanged":
      return "The query has changed. This challenge must be solved with an index alone.";
    case "tooManyIndexes":
      return fix === "index"
        ? "Only one index is allowed. Remove the others under Storage."
        : "No new indexes are allowed here. Remove yours under Storage.";
  }
}
