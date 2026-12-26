// Our server's only job: run a player's new answers again, mark the right ones
// as checked, and remove the wrong ones so that the player can try again.

import { createClient } from "@supabase/supabase-js";
import { corsHeaders } from "@supabase/supabase-js/cors";

export interface Project {
  url: string;
  /** Gives access to every row, so each request below names its player. */
  secretKey: string;
  fetch?: typeof fetch;
}

export type IsRight = (challengeId: string, answer: unknown) => boolean;

/** What the browser gets back: the ids of the challenges. */
export interface CheckResult {
  checked: string[];
  removed: string[];
}

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: corsHeaders });

export async function checkAnswers(request: Request, project: Project, isRight: IsRight): Promise<Response> {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return reply(405, { error: "Use POST" });

  try {
    const db = createClient(project.url, project.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: project.fetch ? { fetch: project.fetch } : {},
    });
    // Who is asking comes from their login, never from what they send.
    const token = request.headers.get("Authorization")?.replace(/^Bearer /i, "");
    const player = token ? (await db.auth.getUser(token)).data.user : null;
    if (!player) return reply(401, { error: "Sign in first" });

    const { data: rows } = await db
      .from("solved_challenges")
      .select("challenge, answer, solved_at")
      .eq("player_id", player.id)
      .eq("checked", false)
      .throwOnError();

    const result: CheckResult = { checked: [], removed: [] };
    for (const { challenge, answer, solved_at } of rows) {
      const right = isRight(challenge, answer);
      const table = db.from("solved_challenges");
      await (right ? table.update({ checked: true }) : table.delete())
        .eq("player_id", player.id)
        .eq("challenge", challenge)
        // Two checks can run at once. This leaves an answer that was sent in between alone.
        .eq("solved_at", solved_at)
        .throwOnError();
      (right ? result.checked : result.removed).push(challenge);
    }
    return reply(200, result);
  } catch (error) {
    // The answers stay unchecked, so the next request tries again.
    console.error(error);
    return reply(500, { error: "The answers could not be checked" });
  }
}
