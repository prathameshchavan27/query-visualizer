import type { QueryError } from "../engine";

export function ErrorMessage({ sql, error }: { sql: string; error: QueryError }) {
  return (
    <div className="query-error" role="status">
      <strong>{error.message}</strong>
      {error.position !== null && <Location sql={sql} position={error.position} />}
    </div>
  );
}

/** Shows the line with the problem and an arrow under the exact place. */
function Location({ sql, position }: { sql: string; position: number }) {
  const before = sql.slice(0, position).split("\n");
  const column = before.at(-1)!.length;
  const line = sql.split("\n")[before.length - 1]!;
  if (!line.trim()) return null;

  return (
    <>
      <span>Line {before.length}, column {column + 1}</span>
      <pre>
        {line}
        {"\n"}
        {" ".repeat(column)}^
      </pre>
    </>
  );
}
