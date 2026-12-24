// Connects a parsed query to real tables. The parser only checks grammar, so
// `SELECT salary FROM users` parses. Here we look each name up, report the
// ones that do not exist, and replace the rest with their place in the row.

import { QueryError } from "./queryError";
import type { ColumnRef, ComparisonOperator, Condition, Operand, Query } from "./query";
import type { Column, Table } from "./storage";
import type { Value } from "./values";

export interface BoundQuery {
  table: Table;
  columns: OutputColumn[];
  where: BoundCondition | null;
  orderBy: BoundSortKey[];
  limit: number | null;
}

export interface OutputColumn extends Column {
  /** Position of the value in the table's rows. */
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
  const table = tables.find((t) => t.name === query.from.name);
  if (!table) {
    const names = tables.map((t) => t.name).join(", ");
    throw new QueryError(
      `There is no table called ${query.from.name}. Try: ${names}`,
      query.from.position,
    );
  }
  rejectUnfinished(query);

  const scope: Scope = { table, name: query.from.alias ?? table.name };
  const columns = query.columns.flatMap((item): OutputColumn[] => {
    if (item.kind === "all") {
      checkPrefix(item.table, item.position, scope);
      return table.columns.map((column, index) => ({ ...column, index }));
    }
    const index = findColumn(item.column, scope);
    const column = table.columns[index]!;
    return [{ name: item.alias ?? column.name, type: column.type, index }];
  });

  return {
    table,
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

/** Clauses that parse but have no engine support yet. */
function rejectUnfinished(query: Query): void {
  const [join] = query.joins;
  if (join) throw new QueryError("JOIN cannot run yet", join.table.position);
}

/** The table a query can see, under the name the query uses for it. */
interface Scope {
  table: Table;
  name: string;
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
  checkPrefix(ref.table, ref.position, scope);
  const index = scope.table.columns.findIndex((c) => c.name === ref.name);
  if (index === -1) {
    const names = scope.table.columns.map((c) => c.name).join(", ");
    throw new QueryError(
      `${scope.table.name} has no column called ${ref.name}. Try: ${names}`,
      ref.position,
    );
  }
  return index;
}

/** Checks the part before the dot. An alias replaces the table's own name. */
function checkPrefix(prefix: string | null, position: number, scope: Scope): void {
  if (prefix !== null && prefix !== scope.name) {
    throw new QueryError(`Use ${scope.name} instead of ${prefix} here`, position);
  }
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
    const column = scope.table.columns[findColumn(operand, scope)]!;
    return column.type === "integer" ? "number" : "text value";
  }
  if (operand.value === null) return null;
  return typeof operand.value === "number" ? "number" : "text value";
}
