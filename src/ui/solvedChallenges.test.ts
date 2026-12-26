import { expect, it } from "vitest";
import { addSolved, readSolved } from "./solvedChallenges";

const answer = { sql: "SELECT 1", indexes: [{ table: "users", columns: ["email"] }] };

it("reads answers back as they were saved", () => {
  const solved = new Map([["login", answer], ["extra-join", null]]);
  expect(readSolved(JSON.parse(JSON.stringify(Object.fromEntries(solved))))).toEqual(solved);
});

it("reads the older list of ids", () => {
  expect(readSolved(["login", 3])).toEqual(new Map([["login", null]]));
});

it("copes with anything else", () => {
  expect(readSolved(null).size).toBe(0);
  expect(readSolved("x").size).toBe(0);
  expect(readSolved({ login: { sql: 1 } })).toEqual(new Map([["login", null]]));
});

it("adds new challenges and missing answers, but keeps an answer it has", () => {
  const other = { sql: "SELECT 2", indexes: [] };
  const solved = new Map([["login", answer], ["extra-join", null]]);
  const more = new Map([["login", other], ["extra-join", other], ["which-column", other]]);
  expect(addSolved(solved, more)).toEqual(
    new Map([["login", answer], ["extra-join", other], ["which-column", other]]),
  );
});

it("gives back the same map when nothing is new", () => {
  const solved = new Map([["login", answer]]);
  expect(addSolved(solved, new Map([["login", null]]))).toBe(solved);
});
