// Where accounts are kept. Both values are public: every visitor's browser gets
// them, and the rules in supabase/migrations decide what they give access to.
// A key marked "secret" or "service_role" must never be put here.

export const PROJECT_URL: string = import.meta.env.VITE_SUPABASE_URL ??
  "https://unqylyqclzzfzjedsnxd.supabase.co";
export const PUBLISHABLE_KEY: string = import.meta.env.VITE_SUPABASE_KEY ??
  "sb_publishable_OC8QuxYjSPZWSC8zWC0WlQ_tHQgUuXa";

/** Without a project, the app hides everything about accounts. */
export const hasAccounts = PROJECT_URL !== "" && PUBLISHABLE_KEY !== "";
