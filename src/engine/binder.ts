// Connects a parsed query to real tables. The parser only checks grammar, so
// `SELECT salary FROM users` parses. Here we look each name up, report the
// ones that do not exist, and replace the rest with their place in the row.

import { QueryError } from "./queryError";
import type {
  ColumnRef,
  ComparisonOperator,
  Condition,
  Operand,
  Query,
  TableRef,
} from "./query";
import type { Column, Table } from "./storage";
import type { Value } from "./values";

export interface BoundQuery {
  table: Table;
  /** What the query calls the table: its alias, or its own name. */
  name: string;
  join: BoundJoin | null;
  columns: OutputColumn[];
  where: BoundCondition | null;
  orderBy: BoundSortKey[];
  limit: number | null;
}

export interface BoundJoin {
  table: Table;
  name: string;
  on: BoundCondition;
}

/**
 * Column positions count from the first table. In a join, the second table's
 * columns follow, as if each pair of rows were one long row.
 */
export interface OutputColumn extends Column {
  index: number;
}

export interface BoundSortKey {
  index: number;
  direction: "asc" | "desc";
}

export type BoundOperand =
  | { kind: "column"; index: number }
  | { kind: "literal"; value: Value };

export type BoundCondition =
  | { kind: "compare"; operator: ComparisonOperator; left: BoundOperand; right: BoundOperand }
  | { kind: "isNull"; operand: BoundOperand; negated: boolean }
  | { kind: "and" | "or"; left: BoundCondition; right: BoundCondition }
  | { kind: "not"; condition: BoundCondition };

export function bindQuery(query: Query, tables: readonly Table[]): BoundQuery {
  const [join, another] = query.joins;
  if (another) throw new QueryError("Only one JOIN can run for now", another.table.position);

  const from = findTable(query.from, tables, 0);
  const scope: Scope = [from];
  if (join) {
    const joined = findTable(join.table, tables, from.table.columns.length);
    if (joined.name === from.name) {
      throw new QueryError(
        `Two tables are called ${from.name}. Add another name after one, as in ${joined.table.name} b`,
        join.table.position,
      );
    }
    scope.push(joined);
  }

  const columns = query.columns.flatMap((item): OutputColumn[] => {
    if (item.kind === "all") {
      return tablesFor(item.table, item.position, scope).flatMap(({ table, start }) =>
        table.columns.map((column, i) => ({ ...column, index: start + i })),
      );
    }
    const index = findColumn(item.column, scope);
    const column = columnAt(index, scope);
    return [{ name: item.alias ?? column.name, type: column.type, index }];
  });

  return {
    table: from.table,
    name: from.name,
    join: join ? { ...scope[1]!, on: bindCondition(join.on, scope) } : null,
    columns,
    where: query.where && bindCondition(query.where, scope),
    orderBy: query.orderBy.map(({ column, direction }) => ({
      index: findSortColumn(column, columns, scope),
      direction,
    })),
    limit: query.limit,
  };
}

/** ORDER BY can also use a name given with AS, which wins over a column name. */
function findSortColumn(
  ref: ColumnRef,
  columns: readonly OutputColumn[],
  scope: Scope,
): number {
  const output = ref.table === null && columns.find((column) => column.name === ref.name);
  return output ? output.index : findColumn(ref, scope);
}

/** The tables a query can see, under the names the query uses for them. */
type Scope = ScopedTable[];

interface ScopedTable {
  table: Table;
  name: string;
  /** Position of the table's first column. */
  start: number;
}

function findTable(ref: TableRef, tables: readonly Table[], start: number): ScopedTable {
  const table = tables.find((t) => t.name === ref.name);
  if (!table) {
    const names = tables.map((t) => t.name).join(", ");
    throw new QueryError(`There is no table called ${ref.name}. Try: ${names}`, ref.position);
  }
  return { table, name: ref.alias ?? table.name, start };
}

function bindCondition(condition: Condition, scope: Scope): BoundCondition {
  switch (condition.kind) {
    case "compare":
      checkComparable(condition.left, condition.right, scope);
      return {
        ...condition,
        left: bindOperand(condition.left, scope),
        right: bindOperand(condition.right, scope),
      };
    case "isNull":
      return { ...condition, operand: bindOperand(condition.operand, scope) };
    case "not":
      return { kind: "not", condition: bindCondition(condition.condition, scope) };
    case "and":
    case "or":
      return {
        kind: condition.kind,
        left: bindCondition(condition.left, scope),
        right: bindCondition(condition.right, scope),
      };
  }
}

function bindOperand(operand: Operand, scope: Scope): BoundOperand {
  return operand.kind === "column"
    ? { kind: "column", index: findColumn(operand, scope) }
    : operand;
}

function findColumn(ref: ColumnRef, scope: Scope): number {
  const candidates = tablesFor(ref.table, ref.position, scope);
  const found = candidates.flatMap(({ table, name, start }) => {
    const i = table.columns.findIndex((column) => column.name === ref.name);
    return i === -1 ? [] : [{ name, index: start + i }];
  });
  if (found.length > 1) {
    const choices = found.map(({ name }) => `${name}.${ref.name}`).join(" or ");
    throw new QueryError(`Both tables have a column called ${ref.name}. Write ${choices}`, ref.position);
  }
  if (!found[0]) {
    const [only, ...others] = candidates;
    throw new QueryError(
      others.length > 0
        ? `Neither table has a column called ${ref.name}`
        : `${only!.table.name} has no column called ${ref.name}. Try: ${only!.table.columns.map((c) => c.name).join(", ")}`,
      ref.position,
    );
  }
  return found[0].index;
}

function columnAt(index: number, scope: Scope): Column {
  return scope.flatMap(({ table }) => table.columns)[index]!;
}

/**
 * The tables a name can refer to: the one before the dot, or all of them if
 * there is no dot. An alias replaces the table's own name.
 */
function tablesFor(prefix: string | null, position: number, scope: Scope): Scope {
  if (prefix === null) return scope;
  const found = scope.filter(({ name }) => name === prefix);
  if (found.length === 0) {
    const names = scope.map(({ name }) => name).join(" or ");
    throw new QueryError(`Use ${names} instead of ${prefix} here`, position);
  }
  return found;
}

function checkComparable(left: Operand, right: Operand, scope: Scope): void {
  const leftType = typeOf(left, scope);
  const rightType = typeOf(right, scope);
  if (leftType && rightType && leftType !== rightType) {
    const column = [left, right].find((side) => side.kind === "column");
    throw new QueryError(
      `Cannot compare a ${leftType} with a ${rightType}`,
      column?.position ?? null,
    );
  }
}

/** Null for a NULL literal, which can be compared with any type. */
function typeOf(operand: Operand, scope: Scope): "number" | "text value" | null {
  if (operand.kind === "column") {
    const column = columnAt(findColumn(operand, scope), scope);
    return column.type === "integer" ? "number" : "text value";
  }
  if (operand.value === null) return null;
  return typeof operand.value === "number" ? "number" : "text value";
}
