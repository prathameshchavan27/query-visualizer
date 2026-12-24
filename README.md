# Query Visualizer

See what a database does to answer a SQL query, step by step.

**Status:** early development. You can browse the sample tables and see how a query is parsed; queries do not run yet.

## Run it

```bash
npm install
npm run dev
```

Other commands: `npm test`, `npm run typecheck`, `npm run build`.

## Structure

- `src/engine`: the query engine. Plain TypeScript with no browser code, so it can also run on a server.
- `src/ui`: the React screen. It imports the engine only through `src/engine/index.ts`.
