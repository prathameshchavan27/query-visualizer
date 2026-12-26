import { useCallback, useEffect, useState } from "react";
import { challenges, measureBaseline, type Baseline, type Challenge } from "../engine";
import { returned } from "./account";
import { ChallengeList } from "./ChallengeList";
import { ChallengePanel } from "./ChallengePanel";
import { addIndexes, isBuiltIn, removeAddedIndexes, statisticsOf, tables } from "./database";
import { readLink } from "./link";
import { QuestionMenu } from "./QuestionMenu";
import { questions } from "./questions";
import { addSolved, loadSolved, saveSolved, type Answer, type Solved } from "./solvedChallenges";
import { StorageView } from "./StorageView";
import { CHALLENGE_STEPS, LEARN_STEPS } from "./steps";
import { useAccount } from "./useAccount";
import type { Speed } from "./usePlayer";
import { load, save } from "./storage";
import { Welcome } from "./Welcome";
import { newWork, raceWork, Workspace, type Work } from "./Workspace";

interface ActiveChallenge {
  challenge: Challenge;
  baseline: Baseline;
}

function openChallenge(id: string): ActiveChallenge {
  const challenge = challenges.find((c) => c.id === id)!;
  return { challenge, baseline: measureBaseline(challenge, tables, statisticsOf) };
}

/** A challenge starts where its fix is made. */
function firstWork(challenge?: Challenge): Work {
  return newWork(challenge?.sql ?? "", challenge?.fix === "index" ? "tables" : "read");
}

const WELCOMED = "welcomed";
/** What the welcome plays: an index finding one user by id. */
const EXAMPLE = questions[1]!.sql;

// What the address asks for. A new link in the same tab reloads the page.
const opened = readLink(location.hash, tables, challenges);
if (opened?.kind === "query") addIndexes(opened.indexes);
const openedChallenge = opened?.kind === "challenge" ? openChallenge(opened.id) : null;
window.addEventListener("hashchange", () => location.reload());

const TABS = { learn: "Learn", challenges: "Challenges", tables: "Explore tables" };
type Tab = keyof typeof TABS;

export function App() {
  const [tab, setTab] = useState<Tab>(openedChallenge || returned ? "challenges" : "learn");
  const [learning, setLearning] = useState(
    opened?.kind === "query"
      ? newWork(opened.sql, "read", opened.plan ?? undefined)
      : newWork(questions[0]!.sql),
  );
  const [active, setActive] = useState(openedChallenge);
  const [attempt, setAttempt] = useState(() => firstWork(openedChallenge?.challenge));
  // A link already has something to show.
  const [welcome, setWelcome] = useState(() => !opened && load(WELCOMED) !== true);
  // Goes up when a challenge starts, so that its panel and tables start fresh.
  const [starts, setStarts] = useState(0);
  const [solved, setSolved] = useState(loadSolved);
  useEffect(() => saveSolved(solved), [solved]);
  const account = useAccount(
    solved,
    useCallback((saved: Solved) => setSolved((solved) => addSolved(solved, saved)), []),
    // What is safe in the account does not stay for the next person at this computer.
    useCallback((saved: Solved) => {
      setSolved((solved) => new Map([...solved].filter(([id]) => !saved.has(id))));
    }, []),
  );
  // Kept here because each run gets a new player, which would forget it.
  const [speed, setSpeed] = useState<Speed>("normal");

  /** After the indexes change, an old run no longer shows what would happen. */
  function forgetRuns() {
    setLearning((work) => ({ ...work, lastRun: undefined }));
    setAttempt((work) => ({ ...work, lastRun: undefined }));
  }

  function closeWelcome() {
    setWelcome(false);
    save(WELCOMED, true);
  }

  function startChallenge(id: string) {
    removeAddedIndexes();
    forgetRuns();
    const next = openChallenge(id);
    setActive(next);
    setAttempt(firstWork(next.challenge));
    setStarts((n) => n + 1);
  }

  function markSolved(id: string, answer: Answer) {
    setSolved((solved) => addSolved(solved, new Map([[id, answer]])));
  }

  /** The next question, or the challenges after the last one. Null for people's own queries. */
  function whatIsNext() {
    const at = questions.findIndex(({ sql }) => sql === learning.sql);
    if (at === -1) return null;
    const next = questions[at + 1];
    return next
      ? { label: `Next question: ${next.label}`, open: () => setLearning(newWork(next.sql)) }
      : { label: "Try the challenges", open: () => setTab("challenges") };
  }

  const raceFirst = questions.find(({ sql }) => sql === learning.sql)?.race ?? false;
  const nextChallenge = active && challenges[challenges.indexOf(active.challenge) + 1];
  const tableBrowser = (
    <StorageView
      key={starts}
      tables={tables}
      statisticsOf={statisticsOf}
      isRemovable={(index) => !isBuiltIn(index)}
      onIndexesChanged={forgetRuns}
    />
  );

  return (
    <main>
      <header>
        <div>
          <h1>Query Visualizer</h1>
          <p>See what a database does to answer your query.</p>
        </div>
        <nav>
          {(Object.keys(TABS) as Tab[]).map((name) => (
            <button
              key={name}
              className="tab"
              aria-current={name === tab ? "page" : undefined}
              onClick={() => setTab(name)}
            >
              {TABS[name]}
            </button>
          ))}
        </nav>
      </header>

      {tab === "learn" && welcome && (
        <Welcome
          onWatch={() => {
            closeWelcome();
            setLearning(raceWork(EXAMPLE));
          }}
          onClose={closeWelcome}
        />
      )}
      {tab === "learn" && (
        <Workspace
          work={learning}
          onChange={(change) => {
            // Someone who runs a query has found their own way.
            if (change.lastRun && welcome) closeWelcome();
            setLearning((work) => ({ ...work, ...change }));
          }}
          speed={speed}
          onSpeedChange={setSpeed}
          raceFirst={raceFirst}
          steps={LEARN_STEPS}
          tryNext={{ next: whatIsNext(), onIndexesChanged: forgetRuns }}
          header={() => (
            <>
              {location.hash.length > 1 && !opened && (
                <p className="form-error">This link could not be opened, so here is an example instead.</p>
              )}
              <QuestionMenu
                sql={learning.sql}
                onPick={({ sql }) => setLearning(newWork(sql))}
              />
            </>
          )}
        />
      )}

      {tab === "challenges" && !active && (
        <ChallengeList solved={solved} onStart={startChallenge} account={account} />
      )}
      {tab === "challenges" && active && (
        <Workspace
          work={attempt}
          onChange={(change) => setAttempt((work) => ({ ...work, ...change }))}
          speed={speed}
          onSpeedChange={setSpeed}
          challengeId={active.challenge.id}
          steps={CHALLENGE_STEPS}
          tableBrowser={tableBrowser}
          header={(run) => (
            <ChallengePanel
              key={starts}
              challenge={active.challenge}
              baseline={active.baseline}
              run={run}
              onSolved={(answer) => markSolved(active.challenge.id, answer)}
              onStartAgain={() => startChallenge(active.challenge.id)}
              onLeave={() => setActive(null)}
              onNext={nextChallenge ? () => startChallenge(nextChallenge.id) : null}
            />
          )}
        />
      )}

      {tab === "tables" && tableBrowser}
    </main>
  );
}
