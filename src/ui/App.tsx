import { useState } from "react";
import { stages } from "../engine";

const EXAMPLE = "SELECT name, city\nFROM users\nWHERE city = 'Pune';";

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
            rows={8}
          />
          <button disabled>Run query</button>
        </section>
        <section>
          <h2>Execution</h2>
          <p className="empty">Each page read and row check will play here.</p>
        </section>
      </div>
    </main>
  );
}
