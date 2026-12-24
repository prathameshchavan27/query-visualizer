/** A problem in the user's SQL, to be shown to them. */
export class QueryError extends Error {
  constructor(
    message: string,
    /** Offset into the SQL text, or null if no single place is at fault. */
    readonly position: number | null,
  ) {
    super(message);
    this.name = "QueryError";
  }
}
