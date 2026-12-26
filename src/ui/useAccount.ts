import { useCallback, useEffect, useState } from "react";
import {
  checkAccount,
  deleteAccount,
  findPlayer,
  hasStoredLogin,
  mayBeSignedIn,
  returned,
  signIn,
  signOut,
  syncAccount,
  type Account,
} from "./account";
import type { Solved } from "./solvedChallenges";
import { hasAccounts } from "./supabaseProject";

export type AccountState =
  | { kind: "signedOut"; problem: string | null; isDeleted?: boolean }
  /** Finding out who is signed in, or on the way to GitHub. */
  | { kind: "busy" }
  /** Signed in before, but Supabase does not answer. */
  | { kind: "unreachable" }
  /** `account` is null until it has been read; `failed` is about the last try. */
  | {
      kind: "signedIn";
      playerId: string;
      account: Account | null;
      failed: boolean;
      deleteFailed?: boolean;
      /** Challenges whose answers did not pass the check on our server. */
      removed?: readonly string[];
    };

export interface AccountControls {
  state: AccountState;
  signIn: () => void;
  signOut: () => void;
  deleteAccount: () => void;
  tryAgain: () => void;
}

const NOT_SIGNED_IN = "You were not signed in. Nothing here has changed, and you can try again.";
const NOT_WORKING = "Login is not working right now. Your solved challenges are still kept in this browser.";

/** Null when the app has no accounts. */
export function useAccount(
  solved: Solved,
  onLoaded: (solved: Solved) => void,
  /** These no longer count as solved in this browser. */
  onRemoved: (ids: readonly string[]) => void,
): AccountControls | null {
  const [state, setState] = useState<AccountState>(() =>
    hasAccounts && mayBeSignedIn()
      ? { kind: "busy" }
      : { kind: "signedOut", problem: returned === "failed" ? NOT_SIGNED_IN : null },
  );
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!hasAccounts || !mayBeSignedIn()) return;
    let isCurrent = true;
    findPlayer().then(
      (playerId) => {
        if (!isCurrent) return;
        setState((now) => {
          if (!playerId) return { kind: "signedOut", problem: returned === "signedIn" ? NOT_SIGNED_IN : null };
          // When trying again, keep what was already read.
          if (now.kind === "signedIn" && now.playerId === playerId) return now;
          return { kind: "signedIn", playerId, account: null, failed: false };
        });
      },
      () => {
        if (!isCurrent) return;
        // Without a stored login there is nothing to try again with.
        setState(hasStoredLogin() ? { kind: "unreachable" } : { kind: "signedOut", problem: NOT_SIGNED_IN });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [tries]);

  // The Back button on GitHub's page can bring this page back as it was left.
  useEffect(() => {
    const onShow = ({ persisted }: PageTransitionEvent) => {
      if (persisted) setState((now) => (now.kind === "busy" ? { kind: "signedOut", problem: null } : now));
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const playerId = state.kind === "signedIn" ? state.playerId : null;
  useEffect(() => {
    if (!playerId) return;
    let isCurrent = true;
    const update = (change: { account?: Account; failed?: boolean; removed?: readonly string[] }) =>
      setState((now) => (isCurrent && now.kind === "signedIn" ? { ...now, ...change } : now));
    syncAccount(playerId, solved).then(
      (account) => {
        if (!isCurrent) return;
        if (!account) {
          void signOut();
          setState({ kind: "signedOut", problem: null, isDeleted: true });
          return;
        }
        update({ account, failed: false });
        onLoaded(account.solved);
        if (!account.hasUnchecked) return;
        checkAccount().then(
          (removed) => {
            // Also when this is no longer the latest, or the answers would be sent again.
            if (removed.length === 0) return;
            onRemoved(removed);
            setState((now) => (now.kind === "signedIn" ? { ...now, removed } : now));
          },
          // The answers are safe, and are checked the next time.
          () => {},
        );
      },
      () => update({ failed: true }),
    );
    return () => {
      isCurrent = false;
    };
  }, [playerId, solved, tries, onLoaded, onRemoved]);

  const tryAgain = useCallback(() => setTries((n) => n + 1), []);
  if (!hasAccounts) return null;
  return {
    state,
    tryAgain,
    signIn: () => {
      setState({ kind: "busy" });
      signIn().catch(() => setState({ kind: "signedOut", problem: NOT_WORKING }));
    },
    signOut: () => {
      const saved = state.kind === "signedIn" ? state.account?.solved : undefined;
      signOut().then(
        () => {
          setState({ kind: "signedOut", problem: null });
          // What is safe in the account does not stay for the next person at this computer.
          if (saved) onRemoved([...saved.keys()]);
        },
        () => setState({ kind: "unreachable" }),
      );
    },
    deleteAccount: () => {
      if (state.kind !== "signedIn") return;
      setState({ kind: "busy" });
      deleteAccount().then(
        () => setState({ kind: "signedOut", problem: null, isDeleted: true }),
        () => setState({ ...state, deleteFailed: true }),
      );
    },
  };
}
