# Query Visualizer

See what a database does to answer a SQL query, step by step.

**Status:** early development. `SELECT` with `WHERE`, `ORDER BY` and `LIMIT` runs on one table, using a full scan or a B-tree index. `JOIN` combines two tables with a nested loop, a hash join or a merge join, and you can switch between them to compare the work. A planner estimates the cost of every plan and picks the cheapest, unless you choose one yourself. You can add your own indexes, on one column or several. A race runs both side by side, including cases where the index loses. You can replay every page read and row check. Under Storage, **Practice tree** is a small B-tree where you can insert numbers and watch pages split. Statistics about each column give an estimate of how many rows a query will return, before it runs. The chosen plan is also drawn as a tree, with estimated and real row counts at each step. Five "Fix this slow query" challenges ask you to add the right index or rewrite a query, and check your answer. You can copy a link to a challenge, or to your own query with its indexes.

## Run it

```bash
npm install
npm run dev
```

The tests also run about 3,000 random queries in both this engine and SQLite, and check that the answers match. They use the SQLite built into Node, so they need Node 22.16 or newer.

Other commands: `npm test`, `npm run typecheck`, `npm run build`.

## Structure

- `src/engine`: the query engine. Plain TypeScript with no browser code, so it can also run on a server.
- `src/ui`: the React screen. It imports the engine only through `src/engine/index.ts`.
