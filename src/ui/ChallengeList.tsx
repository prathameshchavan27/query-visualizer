import { challenges } from "../engine";
import { AccountPanel } from "./AccountPanel";
import type { Solved } from "./solvedChallenges";
import type { AccountControls } from "./useAccount";

interface Props {
  solved: Solved;
  onStart: (id: string) => void;
  /** Null when the app has no accounts. */
  account: AccountControls | null;
}

export function ChallengeList({ solved, onStart, account }: Props) {
  return (
    <section>
      <h2>Fix a slow query</h2>
      <p>
        Each of these queries works, but does far too much work. Make it cheaper by adding an
        index or by rewriting it. You have solved {solved.size} of {challenges.length}.
      </p>
      <p className="note">Starting a challenge removes any indexes you added.</p>
      <ul className="challenge-list">
        {challenges.map(({ id, name, story, fix }) => (
          <li key={id}>
            <h3>{name}{solved.has(id) && <span className="solved"> Solved</span>}</h3>
            <p>{story}</p>
            <p className="note">{fix === "index" ? "Fix it by adding an index." : "Fix it by rewriting the query."}</p>
            <button className="tab" aria-label={`Start: ${name}`} onClick={() => onStart(id)}>
              {solved.has(id) ? "Try again" : "Start"}
            </button>
          </li>
        ))}
      </ul>
      {account && <AccountPanel {...account} solved={solved} />}
    </section>
  );
}
