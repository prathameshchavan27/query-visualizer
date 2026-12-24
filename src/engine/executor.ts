// Runs a query and records every step, so the screen can replay them.

import type { BoundCondition, BoundOperand, BoundQuery } from "./binder";
import type { Column, Row, Table, Value } from "./storage";

export type Step =
  | { kind: "readPage"; table: string; page: number }
  | { kind: "checkRow"; page: number; slot: number; matched: boolean };

export interface QueryResult {
  columns: Column[];
  rows: Row[];
  steps: Step[];
  pagesRead: number;
  rowsChecked: number;
}

export function executeQuery(query: BoundQuery): QueryResult {
  const steps: Step[] = [];
  const rows: Row[] = [];
  for (const row of fullScan(query.table, query.where, steps)) {
    rows.push(query.columns.map((column) => row[column.index]!));
  }

  const pagesRead = steps.filter((step) => step.kind === "readPage").length;
  return {
    columns: query.columns.map(({ name, type }) => ({ name, type })),
    rows,
    steps,
    pagesRead,
    rowsChecked: steps.length - pagesRead,
  };
}

/**
 * Reads every page and checks every row. It hands over one matching row at a
 * time, so whatever uses the rows can stop the scan early.
 */
function* fullScan(
  table: Table,
  where: BoundCondition | null,
  steps: Step[],
): Generator<Row> {
  for (const page of table.pages) {
    steps.push({ kind: "readPage", table: table.name, page: page.id });
    for (const [slot, row] of page.rows.entries()) {
      const matched = where === null || evaluate(where, row) === true;
      steps.push({ kind: "checkRow", page: page.id, slot, matched });
      if (matched) yield row;
    }
  }
}

/**
 * SQL conditions have three outcomes: true, false, and unknown (null here).
 * Comparing anything with NULL is unknown, and WHERE keeps only true rows.
 */
type Truth = boolean | null;

export function evaluate(condition: BoundCondition, row: Row): Truth {
  switch (condition.kind) {
    case "compare": {
      const left = read(condition.left, row);
      const right = read(condition.right, row);
      if (left === null || right === null) return null;
      switch (condition.operator) {
        case "=": return left === right;
        case "!=": return left !== right;
        case "<": return left < right;
        case "<=": return left <= right;
        case ">": return left > right;
        case ">=": return left >= right;
      }
    }
    case "isNull":
      return (read(condition.operand, row) === null) !== condition.negated;
    case "not": {
      const value = evaluate(condition.condition, row);
      return value === null ? null : !value;
    }
    case "and": {
      const left = evaluate(condition.left, row);
      if (left === false) return false;
      const right = evaluate(condition.right, row);
      if (right === false) return false;
      return left === null || right === null ? null : true;
    }
    case "or": {
      const left = evaluate(condition.left, row);
      if (left === true) return true;
      const right = evaluate(condition.right, row);
      if (right === true) return true;
      return left === null || right === null ? null : false;
    }
  }
}

function read(operand: BoundOperand, row: Row): Value {
  return operand.kind === "column" ? row[operand.index]! : operand.value;
}
