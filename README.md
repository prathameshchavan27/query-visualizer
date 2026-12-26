# Query Visualizer

Write a SQL query and watch what a database does to answer it: every page it reads, every index it searches and every row it compares.

**[Try it in your browser](https://prathameshchavan27.github.io/query-visualizer/)**

[![A race to find one user: the index has finished after 3 pages, and the full scan is still going after 96](docs/screenshot.jpg)](https://prathameshchavan27.github.io/query-visualizer/)

It is a small database engine written from scratch in TypeScript. Everything runs in your browser, with no server. An optional login can keep your solved challenges on every device.

## How a query is explained

Every query goes through four steps, each described in plain words:

1. **Read the query**: what you are asking for.
2. **Choose a method**: the ways to find the rows, and what each should cost.
3. **Run it**: the animation.
4. **What happened**: what it took, how another method compares, and what to try next.

Words such as page, index and cost are explained where they are used.

## What you can do

- **Replay a query** step by step, or drag the slider to any point.
- **Race an index against a full scan**, including cases where the index loses.
- **Compare three join methods**: nested loop, hash and merge.
- **See how the planner decides.** It estimates the cost of every method from statistics, then picks the cheapest. You can choose another one and see what it really costs. A tree of steps shows estimated and real row counts, so you can see where a guess went wrong.
- **Add your own indexes**, on one column or several.
- **Watch a B-tree split** as you insert numbers into a practice tree.
- **Fix five slow queries** by adding the right index or rewriting the query.
- **Share a link** to a query, with its indexes, or to a challenge.

## How it works

```
SQL text → parser → planner → engine → recorded steps → animation
```

| Part | What it does |
|---|---|
| Storage | Keeps rows in 4 KB pages, because databases read whole pages and not single rows |
| B-tree index | Finds a key in a few page reads, and splits pages as it grows |
| Planner | Estimates rows from common values and ranges, and uses PostgreSQL's default cost ratios |
| Engine | Runs the query and records each step |
| Animation | Works out the screen from the recorded steps, so it can jump to any point |

The engine in `src/engine` contains no browser code. The React screen in `src/ui` uses it only through `src/engine/index.ts`. A library, `pgsql-ast-parser`, reads the SQL grammar. The rest of the engine is written for this project.

## How it is tested

Each test run makes about 3,000 random queries, runs every method that fits each one, and checks the answers against **SQLite**, a real database. To check the tests themselves, I added 12 bugs on purpose, and they caught all 12.

## The database for players

Signing in with GitHub is optional, and saves solved challenges to an account. A small server function then runs each answer again, with the same engine that runs in the browser, and removes the ones that are wrong. It uses Supabase, whose library is loaded only for people who sign in. The tables and access rules are in [`supabase`](supabase/README.md), and the tests check them on a real PostgreSQL.

## What it supports

`SELECT` with `WHERE`, `ORDER BY`, `LIMIT` and one inner `JOIN`, plus `AND`, `OR`, `NOT`, `IS NULL` and comparisons.

It does not support `GROUP BY`, subqueries or changing data. Joins do not use indexes yet, and a join stops after 200,000 comparisons. Costs are estimates of work, not time in seconds.

## Run it yourself

You need Node 22.16 or newer.

```bash
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm test` | Runs all the tests |
| `npm run typecheck` | Checks the types |
| `npm run build` | Builds the site into `dist` |
| `npm run build:server` | Builds the function that checks answers |
