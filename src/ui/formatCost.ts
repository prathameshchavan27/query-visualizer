/** Small costs keep a decimal, so that close plans can be told apart. */
export function formatCost(value: number): string {
  return value.toLocaleString("en", { maximumFractionDigits: value < 100 ? 1 : 0 });
}
