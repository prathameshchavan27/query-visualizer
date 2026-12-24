import { parseQuery, QueryError, type Condition, type Operand, type Query } from "../engine";

export function QueryStructure({ sql }: { sql: string }) {
  let query: Query;
  try {
    query = parseQuery(sql);
  } catch (error) {
    if (error instanceof QueryError) return <ErrorMessage sql={sql} error={error} />;
    throw error;
  }

  return (
    <ul className="tree">
      {toTree(query).map((node, i) => (
        <TreeItem key={i} node={node} />
      ))}
    </ul>
  );
}

function ErrorMessage({ sql, error }: { sql: string; error: QueryError }) {
  const before = sql.slice(0, error.position).split("\n");
  const column = before.at(-1)!.length;
  const line = sql.split("\n")[before.length - 1]!;

  return (
    <div className="query-error" role="status">
      <strong>{error.message}</strong>
      {line.trim() && (
        <>
          <span>Line {before.length}, column {column + 1}</span>
          <pre>
            {line}
            {"\n"}
            {" ".repeat(column)}^
          </pre>
        </>
      )}
    </div>
  );
}

interface TreeNode {
  label: string;
  type?: string;
  children?: TreeNode[];
}

function TreeItem({ node }: { node: TreeNode }) {
  return (
    <li>
      <code className={node.type ? undefined : "keyword"}>{node.label}</code>
      {node.type && <small>{node.type}</small>}
      {node.children && (
        <ul>
          {node.children.map((child, i) => (
            <TreeItem key={i} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

function toTree(query: Query): TreeNode[] {
  const tree: TreeNode[] = [
    {
      label: "SELECT",
      children: query.columns.map((item) =>
        item.kind === "all"
          ? { label: qualified(item.table, "*"), type: "all columns" }
          : {
              label: qualified(item.column.table, item.column.name),
              type: item.alias ? `column, shown as ${item.alias}` : "column",
            },
      ),
    },
    { label: "FROM", children: [tableNode(query.from)] },
  ];
  for (const join of query.joins) {
    tree.push({
      label: "JOIN",
      children: [tableNode(join.table), { label: "ON", children: [conditionNode(join.on)] }],
    });
  }
  if (query.where) tree.push({ label: "WHERE", children: [conditionNode(query.where)] });
  if (query.orderBy.length) {
    tree.push({
      label: "ORDER BY",
      children: query.orderBy.map(({ column, direction }) => ({
        label: qualified(column.table, column.name),
        type: direction === "asc" ? "column, ascending" : "column, descending",
      })),
    });
  }
  if (query.limit !== null) {
    tree.push({ label: "LIMIT", children: [{ label: String(query.limit), type: "number" }] });
  }
  return tree;
}

function conditionNode(condition: Condition): TreeNode {
  switch (condition.kind) {
    case "compare":
      return {
        label: condition.operator,
        children: [operandNode(condition.left), operandNode(condition.right)],
      };
    case "isNull":
      return {
        label: condition.negated ? "IS NOT NULL" : "IS NULL",
        children: [operandNode(condition.operand)],
      };
    case "not":
      return { label: "NOT", children: [conditionNode(condition.condition)] };
    case "and":
    case "or":
      return {
        label: condition.kind.toUpperCase(),
        children: [conditionNode(condition.left), conditionNode(condition.right)],
      };
  }
}

function operandNode(operand: Operand): TreeNode {
  if (operand.kind === "column") {
    return { label: qualified(operand.table, operand.name), type: "column" };
  }
  if (operand.value === null) return { label: "NULL", type: "no value" };
  return typeof operand.value === "string"
    ? { label: `'${operand.value}'`, type: "text" }
    : { label: String(operand.value), type: "number" };
}

function tableNode(table: Query["from"]): TreeNode {
  return { label: table.name, type: table.alias ? `table, called ${table.alias}` : "table" };
}

function qualified(table: string | null, name: string): string {
  return table ? `${table}.${name}` : name;
}
