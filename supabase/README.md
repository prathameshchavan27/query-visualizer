# The database for players

This database remembers who solved which challenge. The site also works without an account, and without this database.

| Table | One row for | Holds |
|---|---|---|
| `players` | each person | a name and when they joined |
| `solved_challenges` | each challenge a person solved | their answer, when, and whether our server has checked it |

## Who can do what

| Who | Can do |
|---|---|
| A visitor | nothing |
| A logged-in player | read their own rows, change their name, add a challenge they solved, delete their account |
| Our server | read everything, mark answers as checked, remove wrong answers |

PostgreSQL enforces this itself, in two layers. **Grants** say which columns someone may use, and **row-level security** says which rows. So the rules hold even for someone who skips the website and talks to the database directly.

A player cannot mark their own answer as checked, because `checked` is not among the columns they may write.

## Set it up

1. Create a free account at [supabase.com](https://supabase.com), then a new project. Choose the free plan and a region near you, and keep the database password in your password manager.
2. If you are asked about the **Data API**, leave it on. If you are asked whether to **automatically expose new tables**, leave that off. The rules hold either way.
3. When the project is ready, open the **SQL Editor** and start a new query.
4. Run each file in [`migrations`](migrations), in the order of their names. Paste the whole file and click **Run**. Run each one once only.
5. To check the result, run this. Both tables should show `true`:

```sql
select relname, relrowsecurity
from pg_class
where relname in ('players', 'solved_challenges');
```

## Turn on the login

1. In Supabase, open the settings of the **GitHub** sign-in provider and copy the callback URL.
2. In GitHub, open **Settings → Developer settings → OAuth Apps** and create an app. Use the address of the site as the homepage, and the URL you copied as the authorization callback URL.
3. Put the app's client ID and client secret into the Supabase settings from step 1, and turn the provider on.
4. In Supabase's URL settings for sign-in, set the site URL to the address of the site. Add `http://localhost:5173/` to the redirect URLs, to sign in while developing.
5. Put the project URL and the **publishable** key in [`supabaseProject.ts`](../src/ui/supabaseProject.ts). Both are public. While they are empty, the site hides the login.

## Turn on the answer check

The function in [`checkAnswers.ts`](../src/server/checkAnswers.ts) runs a player's new answers again. It uses the same engine as the site, so both always agree. To upload it, also after a change to the engine or the challenges:

```bash
npx supabase login
```

```bash
npm run build:server
```

```bash
npx supabase functions deploy check-answers --use-api --remote=YOUR_PROJECT_ID
```

The project id is the first part of the project URL. Supabase gives the function its own secret key, so there is no key to copy. Until the function is uploaded, answers are saved but stay unchecked.

Never put the database password or a secret key in this repository. It is public.

Supabase [pauses free projects](https://supabase.com/docs/guides/platform/free-project-pausing) after about 7 days with little use. It sends an email first, and you can resume the project from its dashboard.

## Change it later

Add a new file to `migrations` instead of editing one that has already been run. A new challenge needs its id added to the list in `solved_challenges`; a test fails if you forget.

## Test it

`npm test` runs the SQL on a real PostgreSQL inside the tests ([PGlite](https://pglite.dev)), with stand-ins for the parts that Supabase provides. No account is needed.
