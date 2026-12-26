// Checks the database rules on a real Postgres that runs inside the test.

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { challenges } from "../src/engine";

/** Every file in migrations, by name, which is also the order to run them in. */
const migrations = Object.entries(
  import.meta.glob<string>("./migrations/*.sql", { query: "?raw", import: "default", eager: true }),
).sort(([a], [b]) => (a < b ? -1 : 1));

const ASHA = "00000000-0000-4000-8000-00000000000a";
const RAVI = "00000000-0000-4000-8000-00000000000b";
const ANSWER = `'{"sql": "SELECT 1", "indexes": []}'`;

/** The parts of a new Supabase project that our SQL relies on. */
const SUPABASE = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create role supabase_auth_admin;
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant usage on schema auth to supabase_auth_admin;
  grant all on auth.users to supabase_auth_admin;
`;
const OPEN_BY_DEFAULT = `
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

const DENIED = /permission denied/;
const OTHER_ROW = /row-level security/;

// A project may or may not open new tables to everyone. The rules must hold in both.
describe.each([
  ["new tables open to all roles", OPEN_BY_DEFAULT],
  ["new tables closed", ""],
])("the database, with %s", (_, defaults) => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE + defaults);
    for (const [, sql] of migrations) await db.exec(sql);
  });
  afterAll(() => db.close());

  beforeEach(async () => {
    await db.exec(`
      delete from auth.users;
      insert into auth.users values
        ('${ASHA}', '{"user_name": "asha"}'),
        ('${RAVI}', '{"user_name": "ravi"}');
      insert into solved_challenges (player_id, challenge, answer)
        values ('${RAVI}', 'login', ${ANSWER});
    `);
  });

  /** Runs one statement as a role, and as a player when an id is given. */
  const runAs = (role: string, sql: string, id = "") =>
    db.transaction(async (tx) => {
      await tx.exec(`set local role ${role}; set local request.jwt.claim.sub = '${id}'`);
      return tx.query<Record<string, unknown>>(sql);
    });
  const asVisitor = (sql: string) => runAs("anon", sql);
  const asAsha = (sql: string) => runAs("authenticated", sql, ASHA);
  const asRavi = (sql: string) => runAs("authenticated", sql, RAVI);
  const asServer = (sql: string) => runAs("service_role", sql);

  /** Supabase's login system, which has no rights on our tables. */
  const asLogins = (sql: string) => runAs("supabase_auth_admin", sql);

  const solve = (player: string, challenge = "login", answer = ANSWER) =>
    `insert into solved_challenges (player_id, challenge, answer)
     values ('${player}', '${challenge}', ${answer})`;

  describe("a visitor", () => {
    it.each([
      "select * from players",
      "select * from solved_challenges",
      "update players set name = 'x'",
      "delete from players",
      "truncate solved_challenges",
      solve(ASHA),
    ])("cannot run: %s", async (sql) => {
      await expect(asVisitor(sql)).rejects.toThrow(DENIED);
    });
  });

  describe("a player", () => {
    it("reads only their own rows", async () => {
      expect((await asAsha("select name from players")).rows).toEqual([{ name: "asha" }]);
      expect((await asAsha("select * from solved_challenges")).rows).toEqual([]);
      expect((await asRavi("select * from solved_challenges")).rows).toHaveLength(1);
    });

    it("changes their own name and nobody else's", async () => {
      await asAsha("update players set name = 'Asha P'");
      const { rows } = await db.query("select name from players order by id");
      expect(rows).toEqual([{ name: "Asha P" }, { name: "ravi" }]);
    });

    it("adds a solved challenge, which starts unchecked", async () => {
      await asAsha(solve(ASHA));
      const { rows } = await asAsha("select challenge, checked from solved_challenges");
      expect(rows).toEqual([{ challenge: "login", checked: false }]);
    });

    it("cannot add one for someone else", async () => {
      await expect(asAsha(solve(RAVI, "extra-join"))).rejects.toThrow(OTHER_ROW);
    });

    it("cannot add the same challenge twice", async () => {
      await expect(asRavi(solve(RAVI))).rejects.toThrow(/duplicate key/);
    });

    it("can safely send the same one again", async () => {
      await asRavi(`${solve(RAVI)} on conflict (player_id, challenge) do nothing`);
      expect((await asRavi("select * from solved_challenges")).rows).toHaveLength(1);
    });

    it.each([
      `insert into solved_challenges (player_id, challenge, answer, checked)
       values ('${ASHA}', 'login', ${ANSWER}, true)`,
      `insert into solved_challenges (player_id, challenge, answer, solved_at)
       values ('${ASHA}', 'login', ${ANSWER}, '2020-01-01')`,
      "update solved_challenges set checked = true",
      "update solved_challenges set solved_at = '2020-01-01'",
      "delete from solved_challenges",
      "truncate solved_challenges",
      `update players set id = '${RAVI}'`,
      "update players set joined_at = '2020-01-01'",
      "insert into players (id, name) values (gen_random_uuid(), 'x')",
      "delete from players",
    ])("cannot run: %s", async (sql) => {
      await expect(asAsha(sql)).rejects.toThrow(DENIED);
    });
  });

  describe("our server", () => {
    it("marks an answer as checked", async () => {
      await asServer("update solved_challenges set checked = true");
      expect((await asRavi("select checked from solved_challenges")).rows).toEqual([{ checked: true }]);
    });

    it("removes a wrong answer, so that the player can send another", async () => {
      await asServer(`delete from solved_challenges where player_id = '${RAVI}'`);
      await asRavi(solve(RAVI));
      expect((await asRavi("select checked from solved_challenges")).rows).toEqual([{ checked: false }]);
    });

    it("cannot add answers or remove players", async () => {
      await expect(asServer(solve(ASHA))).rejects.toThrow(DENIED);
      await expect(asServer("delete from players")).rejects.toThrow(DENIED);
    });

    it("cannot change the answer itself", async () => {
      await expect(asServer("update solved_challenges set answer = '{}'")).rejects.toThrow(DENIED);
    });
  });

  describe("what can be saved", () => {
    it("accepts every challenge in the app", async () => {
      for (const { id } of challenges) await asAsha(solve(ASHA, id));
      expect((await asAsha("select * from solved_challenges")).rows).toHaveLength(challenges.length);
    });

    it("refuses a challenge that does not exist", async () => {
      await expect(asAsha(solve(ASHA, "made-up"))).rejects.toThrow(/check constraint/);
    });

    it.each([
      `'{}'`,
      `'[]'`,
      `'null'`,
      `'{"sql": 1, "indexes": []}'`,
      `'{"sql": "SELECT 1"}'`,
      `jsonb_build_object('sql', repeat('x', 5000), 'indexes', '[]'::jsonb)`,
    ])("refuses the answer %s", async (answer) => {
      await expect(asAsha(solve(ASHA, "login", answer))).rejects.toThrow(/check constraint/);
    });

    it.each(["''", "'  '", "' asha'", "repeat('x', 41)", "E'a\\nb'"])("refuses the name %s", async (name) => {
      await expect(asAsha(`update players set name = ${name}`)).rejects.toThrow(/check constraint/);
    });
  });

  describe("deleting an account", () => {
    const DELETE = "select delete_my_account()";
    const names = async () => (await db.query("select name from players order by id")).rows;

    it("removes the player's login, name and answers, and nobody else's", async () => {
      await asAsha(solve(ASHA));
      await asRavi(DELETE);
      expect(await names()).toEqual([{ name: "asha" }]);
      expect((await db.query("select id from auth.users")).rows).toEqual([{ id: ASHA }]);
      expect((await db.query("select player_id from solved_challenges")).rows).toEqual([{ player_id: ASHA }]);
    });

    it("does nothing without a player", async () => {
      await runAs("authenticated", DELETE);
      expect(await names()).toHaveLength(2);
    });

    it("is not open to visitors, or to our server", async () => {
      await expect(asVisitor(DELETE)).rejects.toThrow(DENIED);
      await expect(asServer(DELETE)).rejects.toThrow(DENIED);
    });

    it("leaves no way to save with the old login", async () => {
      await asRavi(DELETE);
      await expect(asRavi(solve(RAVI))).rejects.toThrow(/foreign key/);
    });

    it("cannot be done directly", async () => {
      await expect(asRavi("delete from auth.users")).rejects.toThrow(DENIED);
    });
  });

  describe("logins", () => {
    it.each([
      ["no details", "null", "Player"],
      ["no user name", `'{"email": "someone@example.com"}'`, "Player"],
      ["an empty name", `'{"user_name": "  "}'`, "Player"],
      ["a very long name", `jsonb_build_object('user_name', repeat('x', 100))`, "x".repeat(40)],
      ["a space at the cut", `jsonb_build_object('user_name', repeat('x', 39) || ' yy')`, "x".repeat(39)],
      ["a line break", `'{"user_name": "\\n a\\nb"}'`, "ab"],
    ])("work with %s", async (_, details, name) => {
      await asLogins(`delete from auth.users`);
      await asLogins(`insert into auth.users values ('${ASHA}', ${details})`);
      expect((await asAsha("select name from players")).rows).toEqual([{ name }]);
    });

    it("take the player and their answers with them when deleted", async () => {
      await asLogins(`delete from auth.users where id = '${RAVI}'`);
      expect((await db.query("select * from solved_challenges")).rows).toEqual([]);
      expect((await db.query("select name from players")).rows).toEqual([{ name: "asha" }]);
    });
  });
});
