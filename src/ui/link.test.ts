import { expect, test } from "vitest";
import { challenges, createTable } from "../engine";
import { readLink, writeLink, type Shared } from "./link";

const tables = [
  createTable("users", [
    { name: "id", type: "integer" },
    { name: "city", type: "text" },
    { name: "name", type: "text" },
  ]),
];
const read = (hash: string) => readLink(hash, tables, challenges);

test.each<[string, Shared]>([
  ["a challenge", { kind: "challenge", id: "login" }],
  ["a query", { kind: "query", sql: "SELECT id\nFROM users", indexes: [], plan: null }],
  ["awkward characters", {
    kind: "query",
    sql: "SELECT * FROM users WHERE name = 'A&B=C #1 + 100% नमस्ते' AND city = 'O''Neil'",
    indexes: [{ table: "users", columns: ["city", "name"] }, { table: "users", columns: ["name"] }],
    plan: "index users(city, name)",
  }],
])("%s survives being put in a link", (_, shared) => {
  const url = new URL(writeLink(shared), "https://example.com/");
  expect(read(url.hash)).toEqual(shared);
});

test.each(["", "#", "#top", "#challenge=nope", "#sql=", `#sql=${"x".repeat(5001)}`])(
  "nothing to open in %.20s",
  (hash) => expect(read(hash)).toBeNull(),
);

test("parts that cannot be used are left out", () => {
  const bad = ["nope:id", "users:nope", "users:", "users", "users:id,id", ":", ""];
  const hash = `#sql=SELECT&${bad.map((index) => `index=${index}`).join("&")}&index=users:city`;
  expect(read(hash)).toMatchObject({ indexes: [{ table: "users", columns: ["city"] }] });
});

test("a link cannot ask for endless indexes", () => {
  const shared = read(`#sql=SELECT${"&index=users:city".repeat(50)}`);
  expect(shared?.kind === "query" && shared.indexes).toHaveLength(8);
});
