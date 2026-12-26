import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import { readReturn, syncAccount } from "./account";
import type { Answer } from "./solvedChallenges";

const byEmail: Answer = { sql: "SELECT 1", indexes: [{ table: "users", columns: ["email"] }] };
const other: Answer = { sql: "SELECT 2", indexes: [] };

/** Supabase's own library, talking to a stand-in that holds these rows. */
function fakeProject(rows: { challenge: string; answer: unknown; checked?: boolean }[], status = 200, players = [{ name: "asha" }]) {
  const sent: { url: URL; body: unknown }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (init?.method === "POST") {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(null, { status: status === 200 ? 201 : status });
    }
    return Response.json(url.pathname.endsWith("/players") ? players : rows, { status });
  };
  const db = createClient("http://project.test", "key", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { db, sent };
}

it("adds to the account only what it does not have yet", async () => {
  const { db, sent } = fakeProject([{ challenge: "login", answer: other }]);
  const here = new Map([["login", byEmail], ["which-column", byEmail], ["extra-join", null]]);
  const account = await syncAccount("a1", here, db);

  expect(sent.map(({ body }) => body)).toEqual([
    [{ player_id: "a1", challenge: "which-column", answer: byEmail }],
  ]);
  expect(sent[0]!.url.searchParams.get("on_conflict")).toBe("player_id,challenge");
  expect(account).toEqual({
    name: "asha",
    solved: new Map([["login", other], ["which-column", byEmail]]),
    hasUnchecked: true,
  });
});

it("sends nothing when the account has everything", async () => {
  const { db, sent } = fakeProject([{ challenge: "login", answer: byEmail, checked: true }]);
  const account = await syncAccount("a1", new Map([["login", byEmail]]), db);
  expect(sent).toEqual([]);
  expect(account?.hasUnchecked).toBe(false);
});

it("sends nothing when the account was deleted", async () => {
  const { db, sent } = fakeProject([], 200, []);
  expect(await syncAccount("a1", new Map([["login", byEmail]]), db)).toBe(null);
  expect(sent).toEqual([]);
});

it("fails when the account cannot be read", async () => {
  const { db } = fakeProject([], 500);
  await expect(syncAccount("a1", new Map(), db)).rejects.toThrow();
});

it("tells how someone came back from GitHub", () => {
  expect(readReturn({ search: "", hash: "#challenge=login" })).toBe(null);
  expect(readReturn({ search: "?code=abc", hash: "" })).toBe("signedIn");
  expect(readReturn({ search: "?error=access_denied", hash: "" })).toBe("failed");
  expect(readReturn({ search: "", hash: "#error=server_error" })).toBe("failed");
});
