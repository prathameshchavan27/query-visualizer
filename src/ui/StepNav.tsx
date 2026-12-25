import type { StepId } from "./steps";
import { STEPS } from "./steps";

interface Props {
  steps: readonly StepId[];
  current: StepId;
  /** False while the query has a mistake, so there is nothing to run. */
  canRun: boolean;
  onGo: (step: StepId) => void;
}

export function StepNav({ steps, current, canRun, onGo }: Props) {
  // The tables are a place to make changes, and not one of the numbered steps.
  const numbered = steps.filter((step) => step !== "tables");
  return (
    <ol className="steps" aria-label="Steps">
      {steps.map((step) => (
        <li key={step}>
          <button
            className="tab"
            aria-current={step === current ? "step" : undefined}
            disabled={!canRun && step !== "tables" && step !== "read"}
            onClick={() => onGo(step)}
          >
            <small>{step === "tables" ? "Set up" : `Step ${numbered.indexOf(step) + 1}`}</small>
            {STEPS[step].name}
          </button>
        </li>
      ))}
    </ol>
  );
}
