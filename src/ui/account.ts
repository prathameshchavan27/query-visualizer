// Talks to Supabase: signing in with GitHub, and keeping solved challenges.
// Its library is loaded only for people who sign in, so that nobody else
// downloads it or contacts Supabase.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isAnswer, type Answer, type Solved } from "./solvedChallenges";
import { load } from "./storage";
import { PROJECT_URL, PUBLISHABLE_KEY } from "./supabaseProject";

/** Where Supabase's library keeps the login in this browser. */
const SESSION = "login";

let client: Promise<SupabaseClient> | undefined;
function getClient(): Promise<SupabaseClient> {
  client ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(PROJECT_URL, PUBLISHABLE_KEY, { auth: { flowType: "pkce", storageKey: SESSION } }),
  );
  // After a failed download, the next try starts again.
  client.catch(() => (client = undefined));
  return client;
}

/** How someone came back from GitHub's login page, if they did. */
export type Return = "signedIn" | "failed" | null;

export function readReturn({ search, hash }: Pick<Location, "search" | "hash">): Return {
  const inSearch = new URLSearchParams(search);
  if (inSearch.has("error") || new URLSearchParams(hash.slice(1)).has("error")) return "failed";
  return inSearch.has("code") ? "signedIn" : null;
}

const cleanAddress = () => history.replaceState(null, "", location.pathname);

/** Read once, before the app looks for a shared link in the address. */
export const returned = typeof location === "undefined" ? null : readReturn(location);
if (returned === "failed") cleanAddress();

/** True if someone may be signed in, which takes a request to find out. */
export const mayBeSignedIn = () => returned === "signedIn" || hasStoredLogin();
export const hasStoredLogin = () => load(SESSION) !== null;

/** The id of the signed-in player, or null. Fails when Supabase cannot be reached. */
export async function findPlayer(): Promise<string | null> {
  const { auth } = await getClient();
  // This also finishes a login, using the code in the address.
  const { error } = await auth.initialize();
  if (returned === "signedIn" && location.search) cleanAddress();
  if (error) throw error;
  const { data, error: sessionError } = await auth.getSession();
  if (sessionError) throw sessionError;
  return data.session?.user.id ?? null;
}

/** Leaves for GitHub. Fails, staying on this page, if login is not working. */
export async function signIn() {
  // If the project is paused, or its GitHub login is off, leaving would end on an error page.
  const answer = await fetch(`${PROJECT_URL}/auth/v1/settings`, {
    headers: { apikey: PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(10_000),
  });
  const settings = answer.ok ? await answer.json() : null;
  if (!settings?.external?.github) throw new Error("Login is not available.");
  const { auth } = await getClient();
  const { error } = await auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: location.origin + location.pathname },
  });
  if (error) throw error;
}

/** Signs out in this browser only. It works offline too. */
export async function signOut() {
  const { auth } = await getClient();
  await auth.signOut({ scope: "local" });
}

export interface Account {
  name: string;
  solved: Solved;
  /** True if our server has not run every answer again yet. */
  hasUnchecked: boolean;
}

/** Deletes the login, the name and the saved answers for good, then signs out. */
export async function deleteAccount() {
  const db = await getClient();
  await db.rpc("delete_my_account").throwOnError();
  await signOut();
}

/**
 * Adds what this browser has solved to the account, and gives back what the account holds.
 * Null if the account no longer exists, for example because it was deleted on another device.
 */
export async function syncAccount(
  playerId: string,
  solvedHere: Solved,
  db?: SupabaseClient,
): Promise<Account | null> {
  db ??= await getClient();
  const [player, rows] = await Promise.all([
    db.from("players").select("name").maybeSingle().throwOnError(),
    db.from("solved_challenges").select("challenge, answer, checked").throwOnError(),
  ]);
  if (!player.data) return null;
  const solved = new Map<string, Answer | null>(
    rows.data.map(({ challenge, answer }) => [challenge, isAnswer(answer) ? answer : null]),
  );
  const missing = [...solvedHere].filter(([id, answer]) => answer && !solved.has(id));
  if (missing.length > 0) {
    await db
      .from("solved_challenges")
      .upsert(
        missing.map(([challenge, answer]) => ({ player_id: playerId, challenge, answer })),
        // Another tab may have just saved the same one.
        { onConflict: "player_id,challenge", ignoreDuplicates: true },
      )
      .throwOnError();
    for (const [id, answer] of missing) solved.set(id, answer);
  }
  const hasUnchecked = missing.length > 0 || rows.data.some(({ checked }) => !checked);
  return { name: player.data.name, solved, hasUnchecked };
}

/** Asks our server to run the new answers again. Gives back the challenges it removed as wrong. */
export async function checkAccount(db?: SupabaseClient): Promise<string[]> {
  db ??= await getClient();
  const { data, error } = await db.functions.invoke<{ removed: string[] }>("check-answers", { method: "POST" });
  if (error) throw error;
  return data?.removed ?? [];
}
