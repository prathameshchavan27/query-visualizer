// The parts of Node's built-in SQLite that the tests use. Installing all of
// Node's types would also let browser code use them by mistake.
declare module "node:sqlite" {
  type SqlValue = number | string | null;

  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }

  export class StatementSync {
    run(...values: SqlValue[]): unknown;
    all(): unknown[];
    /** Rows as lists. As objects, two columns with one name would become one. */
    setReturnArrays(enabled: boolean): void;
  }
}
