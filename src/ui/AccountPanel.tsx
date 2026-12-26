import type { Solved } from "./solvedChallenges";
import type { AccountControls } from "./useAccount";

interface Props extends AccountControls {
  solved: Solved;
}

/** An optional login. Everything works without it. */
export function AccountPanel({ state, signIn, signOut, tryAgain, solved }: Props) {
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
          GitHub profile. If you do not sign in, everything stays in this browser.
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
            {state.failed && <button className="tab" onClick={tryAgain}>Connect again</button>}
            <button className="tab" onClick={signOut}>Sign out</button>
          </>
        );
    }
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
