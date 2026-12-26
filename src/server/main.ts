// Starts the check as a Supabase Edge Function. `npm run build:server` puts it,
// with the engine, in supabase/functions/check-answers/index.js.

import { createAnswerChecker } from "../engine";
import { checkAnswers, type IsRight } from "./checkAnswers";

/** The part of Deno, which runs the function, that is used here. */
declare const Deno: {
  serve(handle: (request: Request) => Promise<Response>): void;
  env: { get(name: string): string | undefined };
};

// Supabase sets these itself. Older projects have only the second key.
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}") as Record<string, string>;
const project = {
  url: Deno.env.get("SUPABASE_URL") ?? "",
  secretKey: secretKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
};

// Made when first needed, then kept for the next requests.
let checker: IsRight | undefined;
const isRight: IsRight = (id, answer) => (checker ??= createAnswerChecker())(id, answer);

Deno.serve((request) => checkAnswers(request, project, isRight));
