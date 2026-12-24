import { useState } from "react";
import { createIndex, type Index, type Table } from "../engine";

interface Props {
  table: Table;
  onCreated: (index: Index) => void;
}

/** Lets the user pick columns, in order, and create an index on them. */
export function IndexBuilder({ table, onCreated }: Props) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  function toggle(name: string) {
    setError(null);
    setChosen(chosen.includes(name) ? chosen.filter((c) => c !== name) : [...chosen, name]);
  }

  function create() {
    try {
      onCreated(createIndex(table, chosen, false));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }

  return (
    <>
      <p className="note">
        Click one or more columns in the order to sort by. The first one matters most: the
        index helps only when the query gives a value for it.
      </p>
      <div className="examples" role="group" aria-label="Columns">
        {table.columns.map(({ name }) => {
          const place = chosen.indexOf(name);
          return (
            <button
              key={name}
              className="tab"
              aria-pressed={place !== -1}
              onClick={() => toggle(name)}
            >
              {place === -1 ? name : `${place + 1}. ${name}`}
            </button>
          );
        })}
      </div>
      <p aria-live="polite">
        {chosen.length === 0
          ? "No columns chosen yet."
          : `Sorted by ${chosen.join(", then by ")}.`}
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button disabled={chosen.length === 0} onClick={create}>Create index</button>
    </>
  );
}
