import { useState } from "react";
import { challenges, measureBaseline, type Baseline, type Challenge } from "../engine";
import { ChallengeList } from "./ChallengeList";
import { ChallengePanel } from "./ChallengePanel";
import { addIndexes, isBuiltIn, removeAddedIndexes, statisticsOf, tables } from "./database";
import { readLink } from "./link";
import { QuestionMenu } from "./QuestionMenu";
import { questions } from "./questions";
import { loadSolved, saveSolved } from "./solvedChallenges";
import { StorageView } from "./StorageView";
import type { Speed } from "./usePlayer";
import { AUTOMATIC, Workspace, type Work } from "./Workspace";

interface ActiveChallenge {
  challenge: Challenge;
  baseline: Baseline;
}

function openChallenge(id: string): ActiveChallenge {
  const challenge = challenges.find((c) => c.id === id)!;
  return { challenge, baseline: measureBaseline(challenge, tables, statisticsOf) };
}

// What the address asks for. A new link in the same tab reloads the page.
const opened = readLink(location.hash, tables, challenges);
if (opened?.kind === "query") addIndexes(opened.indexes);
const openedChallenge = opened?.kind === "challenge" ? openChallenge(opened.id) : null;
window.addEventListener("hashchange", () => location.reload());

const TABS = { learn: "Learn", challenges: "Challenges", tables: "Explore tables" };
type Tab = keyof typeof TABS;

export function App() {
  const [tab, setTab] = useState<Tab>(openedChallenge ? "challenges" : "learn");
  const [learning, setLearning] = useState<Work>({
    sql: opened?.kind === "query" ? opened.sql : questions[0]!.sql,
    choice: (opened?.kind === "query" && opened.plan) || AUTOMATIC,
  });
  const [active, setActive] = useState(openedChallenge);
  const [attempt, setAttempt] = useState<Work>({
    sql: openedChallenge?.challenge.sql ?? "",
    choice: AUTOMATIC,
  });
  // Goes up when a challenge starts, so that its panel and tables start fresh.
  const [starts, setStarts] = useState(0);
  const [solved, setSolved] = useState(loadSolved);
  // Kept here because each run gets a new player, which would forget it.
  const [speed, setSpeed] = useState<Speed>("normal");
  const [, setIndexChanges] = useState(0);

  function startChallenge(id: string) {
    removeAddedIndexes();
    const next = openChallenge(id);
    setActive(next);
    setAttempt({ sql: next.challenge.sql, choice: AUTOMATIC });
    setStarts((n) => n + 1);
  }

  function markSolved(id: string) {
    if (solved.has(id)) return;
    const next = new Set(solved).add(id);
    setSolved(next);
    saveSolved(next);
  }

  const raceFirst = questions.find(({ sql }) => sql === learning.sql)?.race ?? false;
  const nextChallenge = active && challenges[challenges.indexOf(active.challenge) + 1];
  const tableBrowser = (
    <StorageView
      key={starts}
      tables={tables}
      statisticsOf={statisticsOf}
      isRemovable={(index) => !isBuiltIn(index)}
      onIndexesChanged={() => setIndexChanges((n) => n + 1)}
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

      {tab === "learn" && (
        <Workspace
          work={learning}
          onChange={(change) => setLearning((work) => ({ ...work, ...change }))}
          speed={speed}
          onSpeedChange={setSpeed}
          raceFirst={raceFirst}
          onBrowseTables={() => setTab("tables")}
          idle={
            <p className="empty">
              Press <strong>{raceFirst ? "Race index against full scan" : "Run query"}</strong> to
              watch the database answer this query.
            </p>
          }
          header={() => (
            <>
              {location.hash.length > 1 && !opened && (
                <p className="form-error">This link could not be opened, so here is an example instead.</p>
              )}
              <QuestionMenu
                sql={learning.sql}
                onPick={({ sql }) => setLearning({ sql, choice: AUTOMATIC })}
              />
            </>
          )}
        />
      )}

      {tab === "challenges" && !active && <ChallengeList solved={solved} onStart={startChallenge} />}
      {tab === "challenges" && active && (
        <Workspace
          work={attempt}
          onChange={(change) => setAttempt((work) => ({ ...work, ...change }))}
          speed={speed}
          onSpeedChange={setSpeed}
          challengeId={active.challenge.id}
          onBrowseTables={() => setAttempt((work) => ({ ...work, lastRun: undefined }))}
          idle={tableBrowser}
          header={(run) => (
            <ChallengePanel
              key={starts}
              challenge={active.challenge}
              baseline={active.baseline}
              run={run}
              onSolved={() => markSolved(active.challenge.id)}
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
