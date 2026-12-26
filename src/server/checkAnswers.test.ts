import { expect, it, vi } from "vitest";
import { checkAnswers } from "./checkAnswers";

interface SavedRow {
  challenge: string;
  answer: string;
  solved_at: string;
}

const TIME = "2026-12-26T10:00:00.123456+00:00";
const row = (challenge: string, answer: string): SavedRow => ({ challenge, answer, solved_at: TIME });

/** Supabase's own library, talking to a stand-in that knows one login. */
function fakeProject(rows: SavedRow[], failOn = "") {
  const sent: { method: string; path: string; filters: Record<string, string>; body: unknown }[] = [];
  const fake: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.pathname === "/auth/v1/user") {
      const isAsha = new Headers(init?.headers).get("Authorization") === "Bearer asha-token";
      return isAsha ? Response.json({ id: "asha" }) : Response.json({ message: "no" }, { status: 401 });
    }
    sent.push({
      method,
      path: url.pathname,
      filters: Object.fromEntries(url.searchParams),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    if (method === failOn) return Response.json({ message: "down" }, { status: 500 });
    return method === "GET" ? Response.json(rows) : new Response(null, { status: 204 });
  };
  return { project: { url: "http://project.test", secretKey: "secret", fetch: fake }, sent };
}

const ask = (token = "asha-token", method = "POST") =>
  new Request("http://function.test", { method, headers: token ? { Authorization: `Bearer ${token}` } : {} });
const isRight = (_: string, answer: unknown) => answer === "right";

it("marks right answers and removes wrong ones, for this player only", async () => {
  const { project, sent } = fakeProject([row("login", "right"), row("extra-join", "wrong")]);
  const response = await checkAnswers(ask(), project, isRight);

  expect(await response.json()).toEqual({ checked: ["login"], removed: ["extra-join"] });
  const only = { player_id: "eq.asha", solved_at: `eq.${TIME}` };
  const path = "/rest/v1/solved_challenges";
  expect(sent).toEqual([
    {
      method: "GET",
      path,
      filters: { select: "challenge,answer,solved_at", player_id: "eq.asha", checked: "eq.false" },
      body: null,
    },
    { method: "PATCH", path, filters: { ...only, challenge: "eq.login" }, body: { checked: true } },
    { method: "DELETE", path, filters: { ...only, challenge: "eq.extra-join" }, body: null },
  ]);
});

it.each(["", "someone-else", "secret"])("does nothing for the login %j", async (token) => {
  const { project, sent } = fakeProject([row("login", "right")]);
  expect((await checkAnswers(ask(token), project, isRight)).status).toBe(401);
  expect(sent).toEqual([]);
});

it("removes nothing when the engine itself fails", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { project, sent } = fakeProject([row("login", "right")]);
  const response = await checkAnswers(ask(), project, () => {
    throw new Error("a bug, with private details");
  });
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain("private");
  expect(sent.map(({ method }) => method)).toEqual(["GET"]);
  log.mockRestore();
});

it("does not claim a check that was not saved", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { project } = fakeProject([row("login", "right")], "PATCH");
  expect((await checkAnswers(ask(), project, isRight)).status).toBe(500);
  log.mockRestore();
});

it("lets browsers ask from another address, and only accepts POST", async () => {
  const { project } = fakeProject([]);
  const before = await checkAnswers(ask("", "OPTIONS"), project, isRight);
  expect(before.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect((await checkAnswers(ask("asha-token", "GET"), project, isRight)).status).toBe(405);
});
