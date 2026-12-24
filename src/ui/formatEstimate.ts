export function formatRows(rows: number): string {
  if (rows > 0 && rows < 0.5) return "less than 1";
  return Math.round(rows).toLocaleString("en");
}

export function formatShare(share: number): string {
  return share.toLocaleString("en", { style: "percent", maximumSignificantDigits: 3 });
}
