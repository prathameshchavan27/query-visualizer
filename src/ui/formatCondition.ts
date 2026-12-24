import type { BoundCondition, BoundOperand } from "../engine";

/** Writes a condition as SQL. `names` holds the name of each column position. */
export function formatCondition(condition: BoundCondition, names: readonly string[]): string {
  const operand = (side: BoundOperand) => {
    if (side.kind === "column") return names[side.index]!;
    if (typeof side.value === "string") return `'${side.value.replaceAll("'", "''")}'`;
    return side.value === null ? "NULL" : String(side.value);
  };
  const inside = (part: BoundCondition) => {
    const text = formatCondition(part, names);
    return part.kind === "and" || part.kind === "or" ? `(${text})` : text;
  };
  switch (condition.kind) {
    case "compare":
      return `${operand(condition.left)} ${condition.operator} ${operand(condition.right)}`;
    case "isNull":
      return `${operand(condition.operand)} IS ${condition.negated ? "NOT " : ""}NULL`;
    case "not":
      return `NOT (${formatCondition(condition.condition, names)})`;
    case "and":
    case "or":
      return `${inside(condition.left)} ${condition.kind.toUpperCase()} ${inside(condition.right)}`;
  }
}
