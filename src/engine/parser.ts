// Turns SQL text into a Query. A library handles the grammar. This file
// converts its output into our smaller structure and rejects anything the
// engine cannot run, so a query is never silently misread.

import {
  parse,
  type Expr,
  type ExprRef,
  type From,
  type SelectFromStatement,
  type SelectedColumn,
} from "pgsql-ast-parser";
import type {
  ColumnRef,
  ComparisonOperator,
  Condition,
  Join,
  Operand,
  Query,
  SelectItem,
  SortKey,
  TableRef,
} from "./query";

/** A problem in the user's SQL. `position` is an offset into the text. */
export class QueryError extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
    this.name = "QueryError";
  }
}

export function parseQuery(sql: string): Query {
  const statements = parseSql(sql);
  const [statement, extra] = statements;
  if (!statement) throw new QueryError("Type a query to begin", 0);
  if (extra) fail("Only one query can run at a time", extra);
  if (statement.type !== "select") fail("Only SELECT queries are supported", statement);

  const select = statement as SelectFromStatement;
  allowOnly(select, ["type", "columns", "from", "where", "orderBy", "limit"]);

  const [from, ...others] = select.from ?? [];
  if (!from) fail("Add FROM and a table name", select);
  if (!select.columns?.length) fail("Add at least one column after SELECT", select);

  return {
    columns: select.columns.map(toSelectItem),
    from: toTable(from),
    joins: others.map(toJoin),
    where: select.where ? toCondition(select.where) : null,
    orderBy: (select.orderBy ?? []).map(toSortKey),
    limit: toLimit(select.limit),
  };
}

function toSelectItem(item: SelectedColumn): SelectItem {
  if (item.expr.type === "ref" && item.expr.name === "*") {
    return { kind: "all", table: item.expr.table?.name ?? null };
  }
  return {
    kind: "column",
    column: toColumn(item.expr, "SELECT"),
    alias: item.alias?.name ?? null,
  };
}

function toTable(from: From): TableRef {
  if (from.type !== "table") fail("Only table names are supported in FROM", from);
  allowOnly(from, ["type", "name", "join"]);
  allowOnly(from.name, ["name", "alias"]);
  return { name: from.name.name, alias: from.name.alias ?? null };
}

function toJoin(from: From): Join {
  if (!from.join) fail("Use JOIN ... ON to combine tables", from);
  if (from.join.type !== "INNER JOIN") {
    fail(`${from.join.type} is not supported, only JOIN`, from);
  }
  if (!from.join.on) fail("Add ON and a condition to the JOIN", from);
  return { table: toTable(from), on: toCondition(from.join.on) };
}

const COMPARISONS: readonly string[] = ["=", "!=", "<", "<=", ">", ">="];

function toCondition(expr: Expr): Condition {
  if (expr.type === "binary") {
    if (expr.op === "AND" || expr.op === "OR") {
      return {
        kind: expr.op === "AND" ? "and" : "or",
        left: toCondition(expr.left),
        right: toCondition(expr.right),
      };
    }
    if (COMPARISONS.includes(expr.op)) {
      return {
        kind: "compare",
        operator: expr.op as ComparisonOperator,
        left: toOperand(expr.left),
        right: toOperand(expr.right),
      };
    }
    fail(`${expr.op} is not supported`, expr);
  }
  if (expr.type === "unary") {
    if (expr.op === "NOT") {
      return { kind: "not", condition: toCondition(expr.operand) };
    }
    if (expr.op === "IS NULL" || expr.op === "IS NOT NULL") {
      return {
        kind: "isNull",
        operand: toOperand(expr.operand),
        negated: expr.op === "IS NOT NULL",
      };
    }
    fail(`${expr.op} is not supported`, expr);
  }
  if (expr.type === "ternary") fail(`${expr.op} is not supported`, expr);
  fail("Expected a condition, such as age > 30", expr);
}

function toOperand(expr: Expr): Operand {
  switch (expr.type) {
    case "ref":
      return toColumn(expr, "a condition");
    case "integer":
    case "numeric":
    case "string":
      return { kind: "literal", value: expr.value };
    case "null":
      return { kind: "literal", value: null };
    default:
      fail("Only columns, numbers, text and NULL can be compared", expr);
  }
}

function toColumn(expr: Expr, place: string): ColumnRef {
  if (expr.type !== "ref" || expr.name === "*") {
    fail(`Only column names are supported in ${place}`, expr);
  }
  const ref: ExprRef = expr;
  if (ref.table) allowOnly(ref.table, ["name"]);
  return { kind: "column", table: ref.table?.name ?? null, name: ref.name };
}

function toSortKey(key: NonNullable<SelectFromStatement["orderBy"]>[number]): SortKey {
  allowOnly(key, ["by", "order"]);
  return {
    column: toColumn(key.by, "ORDER BY"),
    direction: key.order === "DESC" ? "desc" : "asc",
  };
}

function toLimit(limit: SelectFromStatement["limit"]): number | null {
  if (!limit) return null;
  allowOnly(limit, ["limit"]);
  const count = limit.limit;
  if (count?.type !== "integer" || count.value < 0) {
    fail("LIMIT must be a whole number, 0 or more", limit);
  }
  return count.value;
}

// --- Errors ---

function fail(message: string, node: object): never {
  throw new QueryError(message, startOf(node) ?? 0);
}

function startOf(node: unknown): number | undefined {
  return (node as { _location?: { start: number } } | null)?._location?.start;
}

const CLAUSE_NAMES: Record<string, string> = {
  groupBy: "GROUP BY",
  distinct: "DISTINCT",
  offset: "OFFSET",
  for: "FOR",
  nulls: "NULLS FIRST/LAST",
  schema: "A schema name before the table",
};

/** Fails if the library found a clause that this file does not convert. */
function allowOnly(node: object, allowed: readonly string[]): void {
  for (const [key, value] of Object.entries(node)) {
    if (key === "_location" || value === undefined || allowed.includes(key)) continue;
    const position = startOf(Array.isArray(value) ? value[0] : value) ?? startOf(node);
    throw new QueryError(`${CLAUSE_NAMES[key] ?? key} is not supported`, position ?? 0);
  }
}

function parseSql(sql: string) {
  const withoutComments = sql.replace(/--.*|\/\*[\s\S]*?\*\//g, " ");
  if (!withoutComments.replace(/;/g, "").trim()) return [];
  try {
    return parse(sql, { locationTracking: true });
  } catch (error) {
    if (!/^\s*select\b/i.test(withoutComments)) {
      throw new QueryError("A query must start with SELECT", sql.search(/\S/));
    }
    throw toSyntaxError(error, sql);
  }
}

// The library's own messages list its internal grammar, so we use only the
// location from them.
function toSyntaxError(error: unknown, sql: string): QueryError {
  const token = (error as { token?: { offset: number; text: string } }).token;
  if (token) return new QueryError(`Unexpected "${token.text}"`, token.offset);

  const place = /line (\d+) col (\d+)/.exec(String(error));
  if (!place) return new QueryError("The query ends too early", sql.trimEnd().length);

  const linesBefore = sql.split("\n").slice(0, Number(place[1]) - 1);
  const lineStart = linesBefore.reduce((sum, line) => sum + line.length + 1, 0);
  const position = lineStart + Number(place[2]) - 1;
  const character = sql[position];
  return new QueryError(
    character === "'" || character === '"'
      ? "This quote is never closed"
      : `Unexpected "${character}"`,
    position,
  );
}
