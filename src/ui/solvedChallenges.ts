// Remembers in this browser which challenges are solved.

const KEY = "solved-challenges";

export function loadSolved(): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : []);
  } catch {
    // Storage can be blocked, or hold something unexpected.
    return new Set();
  }
}

export function saveSolved(solved: ReadonlySet<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...solved]));
  } catch {
    // The marks then last only until the page is closed.
  }
}
