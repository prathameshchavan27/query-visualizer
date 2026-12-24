# Query Visualizer

See what a database does to answer a SQL query, step by step.

**Status:** early development. `SELECT` with `WHERE`, `ORDER BY` and `LIMIT` runs on one table, using a full scan or a B-tree index on `id`. You can replay every page read and row check. Under Storage, **Practice tree** is a small B-tree where you can insert numbers and watch pages split. Comparing index and full-scan runs side by side, and joins, are next.

## Run it

```bash
npm install
npm run dev
```

Other commands: `npm test`, `npm run typecheck`, `npm run build`.

## Structure

- `src/engine`: the query engine. Plain TypeScript with no browser code, so it can also run on a server.
- `src/ui`: the React screen. It imports the engine only through `src/engine/index.ts`.
