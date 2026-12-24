// The structure of a query. The parser produces it; the planner and the
// engine read it. It contains only the SQL that this engine supports.

import type { Value } from "./storage";

export interface Query {
  columns: SelectItem[];
  from: TableRef;
  joins: Join[];
  where: Condition | null;
  orderBy: SortKey[];
  limit: number | null;
}

export type SelectItem =
  | { kind: "all"; table: string | null; position: number }
  | { kind: "column"; column: ColumnRef; alias: string | null };

export interface TableRef {
  name: string;
  alias: string | null;
  /** Where the name starts in the SQL text, for error messages. */
  position: number;
}

export interface Join {
  table: TableRef;
  on: Condition;
}

export interface ColumnRef {
  kind: "column";
  /** The table name or alias before the dot, as in `u.city`. */
  table: string | null;
  name: string;
  position: number;
}

export type Operand = ColumnRef | { kind: "literal"; value: Value };

export type ComparisonOperator = "=" | "!=" | "<" | "<=" | ">" | ">=";

export type Condition =
  | { kind: "compare"; operator: ComparisonOperator; left: Operand; right: Operand }
  | { kind: "isNull"; operand: Operand; negated: boolean }
  | { kind: "and" | "or"; left: Condition; right: Condition }
  | { kind: "not"; condition: Condition };

export interface SortKey {
  column: ColumnRef;
  direction: "asc" | "desc";
}
