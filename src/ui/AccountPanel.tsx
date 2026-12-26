import { useState } from "react";
import { challenges } from "../engine";
import type { Solved } from "./solvedChallenges";
import type { AccountControls } from "./useAccount";

interface Props extends AccountControls {
  solved: Solved;
}

/** An optional login. Everything works without it. */
export function AccountPanel({ state, signIn, signOut, deleteAccount, tryAgain, solved }: Props) {
  const [isAsking, setIsAsking] = useState(false);
  return (
    <div className="account">
      <div className="account-state" role="status">{describe()}</div>
      <details>
        <summary>What is saved?</summary>
        <p>
          Your GitHub user name, which challenges you solved, your answers and when. Other
          visitors cannot see them.
        </p>
        <p>
          Supabase, the service that runs the login, also keeps your email address and public
          GitHub profile. You can delete your account at any time. If you do not sign in,
          everything stays in this browser.
        </p>
      </details>
    </div>
  );

  function describe() {
    switch (state.kind) {
      case "busy":
        return <p>One moment…</p>;
      case "signedOut":
        return (
          <>
            {state.isDeleted && <p>Your account is deleted. Solved challenges are still kept in this browser.</p>}
            {state.problem && <p className="form-error">{state.problem}</p>}
            <p>Sign in to keep your solved challenges on every device. This is optional.</p>
            <button onClick={signIn}>Sign in with GitHub</button>
          </>
        );
      case "unreachable":
        return (
          <>
            <p>Your account cannot be reached right now. New solved challenges are kept in this browser.</p>
            <button className="tab" onClick={tryAgain}>Connect again</button>
            <button className="tab" onClick={signOut}>Sign out</button>
          </>
        );
      case "signedIn":
        return (
          <>
            {describeSaving(state.account?.name, state.failed)}
            {describeRemoved(state.removed ?? [])}
            {state.deleteFailed && (
              <p className="form-error">Your account could not be deleted right now. Please try again later.</p>
            )}
            {isAsking ? (
              <>
                <p>
                  Delete your login, name and saved answers? This cannot be undone. Solved
                  challenges stay in this browser.
                </p>
                <button
                  className="danger"
                  onClick={() => {
                    setIsAsking(false);
                    deleteAccount();
                  }}
                >
                  Delete for good
                </button>
                <button className="tab" onClick={() => setIsAsking(false)}>Keep my account</button>
              </>
            ) : (
              <>
                {state.failed && <button className="tab" onClick={tryAgain}>Connect again</button>}
                <button className="tab" onClick={signOut}>Sign out</button>
                <button className="tab" onClick={() => setIsAsking(true)}>Delete my account</button>
              </>
            )}
          </>
        );
    }
  }

  function describeRemoved(ids: readonly string[]) {
    const names = challenges.filter(({ id }) => ids.includes(id) && !solved.has(id)).map(({ name }) => name);
    if (names.length === 0) return null;
    return (
      <p className="form-error">
        Our server ran your answers again, and {names.map((name) => `“${name}”`).join(" and ")} did not pass. Please solve{" "}
        {names.length === 1 ? "it" : "them"} again.
      </p>
    );
  }

  function describeSaving(name: string | undefined, failed: boolean) {
    if (failed) {
      return <p>Your account cannot be reached right now. New solved challenges are kept in this browser.</p>;
    }
    if (!name) return <p>Reading your account…</p>;
    const old = [...solved.values()].filter((answer) => !answer).length;
    return (
      <p>
        Signed in as <strong>{name}</strong>. Your solved challenges are saved to your account
        {old > 0 && `, except ${old} from before answers were kept. Solve ${old === 1 ? "it" : "them"} again to save ${old === 1 ? "it" : "them"}`}.
      </p>
    );
  }
}
