import { useState } from "react";
import { createSampleTables, stages } from "../engine";
import { QueryStructure } from "./QueryStructure";
import { StorageView } from "./StorageView";

const EXAMPLE = "SELECT name, city\nFROM users\nWHERE city = 'Pune';";

const tables = createSampleTables();

export function App() {
  const [sql, setSql] = useState(EXAMPLE);

  return (
    <main>
      <header>
        <h1>Query Visualizer</h1>
        <p>See what a database does to answer your query.</p>
      </header>

      <ol className="stages" aria-label="Query stages">
        {stages.map((stage) => (
          <li key={stage.name}>
            <strong>{stage.name}</strong>
            <span>{stage.job}</span>
            <small>{stage.ready ? "Ready" : "Not built yet"}</small>
          </li>
        ))}
      </ol>

      <div className="workspace">
        <section>
          <label htmlFor="sql">Query</label>
          <textarea
            id="sql"
            value={sql}
            onChange={(event) => setSql(event.target.value)}
            spellCheck={false}
            rows={6}
          />
          <button disabled>Run query</button>
          <h2>Query structure</h2>
          <QueryStructure sql={sql} />
        </section>
        <StorageView tables={tables} />
      </div>
    </main>
  );
}
