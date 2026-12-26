import { useEffect, useMemo, useRef, useState } from "react";
import { judge, type Baseline, type Challenge, type Verdict } from "../engine";
import { addedIndexes } from "./database";
import { formatCost } from "./formatCost";
import { isPhone } from "./isPhone";
import { toPlanRun, type Run } from "./run";
import type { Answer } from "./solvedChallenges";

interface Props {
  challenge: Challenge;
  baseline: Baseline;
  /** The run on screen, if there is one. */
  run: Run | null;
  onSolved: (answer: Answer) => void;
  onStartAgain: () => void;
  onLeave: () => void;
  /** Null on the last challenge. */
  onNext: (() => void) | null;
}

const RULES = {
  index: "Add one index and leave the query as it is. Use + Add index in the Tables step.",
  query: "Rewrite the query so that it returns the same rows. Do not add an index.",
};

export function ChallengePanel(props: Props) {
  const { challenge, baseline, run, onSolved, onStartAgain, onLeave, onNext } = props;
  const [hintsShown, setHintsShown] = useState(0);
  const { name, story, fix, goal, hints } = challenge;

  // Indexes cannot change while a run is on screen, so counting them here is safe.
  const { verdict, answer } = useMemo(() => {
    const planRun = toPlanRun(run);
    if (!run || !planRun) return { verdict: null, answer: null };
    const answer: Answer = { sql: run.sql, indexes: addedIndexes() };
    const attempt = { sql: run.sql, run: planRun, indexesAdded: answer.indexes.length };
    return { verdict: judge(challenge, baseline, attempt), answer };
  }, [challenge, baseline, run]);
  const isSolved = verdict?.kind === "solved";
  useEffect(() => {
    if (isSolved) onSolved(answer!);
  }, [isSolved, answer, onSolved]);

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
        <button className="tab" onClick={onLeave}>All challenges</button>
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
      return "This method was stopped because it needs too many comparisons.";
    case "wrongRows":
      return "This does not return the same columns and rows as the original query.";
    case "queryChanged":
      return "The query has changed. This challenge must be solved with an index alone.";
    case "tooManyIndexes":
      return fix === "index"
        ? "Only one index is allowed. Remove the others in the Tables step."
        : "No new indexes are allowed here. Remove yours in the Tables step.";
  }
}
