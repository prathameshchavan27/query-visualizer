import { expect, test } from "vitest";
import {
  bindQuery,
  createSampleTables,
  executeJoin,
  parseQuery,
  type JoinMethod,
} from "../engine";
import { describeJoin, describeJoinEnd } from "./describeJoin";
import { joinPlaybackAt, nextPhase, nextRow } from "./joinPlayback";

const tables = createSampleTables();
const join = (sql: string, method?: JoinMethod) =>
  executeJoin(bindQuery(parseQuery(sql), tables), { method });

const small = join("SELECT u.id, c.state FROM users u JOIN cities c ON c.name = u.city LIMIT 3");

test("the end matches the result", () => {
  const end = joinPlaybackAt(small.steps, small.steps.length);
  expect(end).toMatchObject({
    comparisons: small.comparisons,
    outerRowsKept: 3,
    matches: 3,
    rowsReturned: 3,
  });
  expect(end.lastReturned).toMatchObject({ outer: { page: 0, slot: 2 } });
});

test("the inner loop starts again for each outer row", () => {
  let position = 0;
  for (let slot = 0; slot < 3; slot++) {
    position = nextRow(small.steps, position);
    const now = joinPlaybackAt(small.steps, position);
    expect(now.outer).toMatchObject({ page: 0, slot });
    expect(now.inner).toMatchObject({ page: null, slot: null, checked: [] });
    // By the second pass the page is in memory, so no page read comes first.
    const next = joinPlaybackAt(small.steps, position + (slot === 0 ? 2 : 1));
    expect(next.inner).toMatchObject({ page: 0, slot: 0 });
  }
  expect(nextRow(small.steps, position)).toBe(small.steps.length);
});

test("sentences for skipped rows, full joins, LIMIT and joins that stop", () => {
  const one = join("SELECT o.id FROM users u JOIN orders o ON o.user_id = u.id WHERE u.id = 2");
  expect(describeJoin(joinPlaybackAt(one.steps, 2), one)).toBe(
    "Skip this row of u. It fails a condition, so nothing in o can change that.",
  );
  expect(describeJoinEnd(one)).toBe("Found 8 rows by comparing 1 row of u with 50,000 rows of o. That is 50,000 comparisons.");
  expect(describeJoinEnd(small)).toBe("Found 3 rows after 11 comparisons, then stopped early because of LIMIT.");
  const all = join("SELECT o.id FROM users u JOIN orders o ON o.user_id = u.id");
  expect(describeJoinEnd(all)).toContain(
    "Comparing 10,000 rows of u with 50,000 rows of o takes 500,000,000 comparisons.",
  );
});

const EVERYONE = "SELECT u.id FROM users u JOIN cities c ON c.name = u.city";

test("a hash join: build, then probe", () => {
  const run = join(EVERYONE, "hash");
  if (run.detail.method !== "hash") throw new Error("Expected a hash join");
  const probe = nextPhase(run.steps, 0);
  const built = joinPlaybackAt(run.steps, probe);
  expect(built).toMatchObject({ rowsHashed: 5, probing: true, comparisons: 0, bucket: null });
  expect(built.bucketsFilled.size).toBe(run.detail.buckets.filter((b) => b.length > 0).length);
  expect(describeJoin(built, run)).toContain("hold 5 rows of c");

  const first = joinPlaybackAt(run.steps, nextRow(run.steps, probe));
  expect(first.outer).toMatchObject({ page: 0, slot: 0 });
  expect(first.bucket).not.toBeNull();
  const end = joinPlaybackAt(run.steps, run.steps.length);
  expect(end).toMatchObject({ comparisons: run.comparisons, outerRowsKept: 10_000, rowsReturned: 10_000 });
  expect(describeJoinEnd(run)).toBe(
    "Found 10,000 rows with 10,000 comparisons, because each row looked in only one bucket. A nested loop needs 50,000.",
  );
  const limited = join(`${EVERYONE} LIMIT 3`, "hash");
  expect(describeJoinEnd(limited)).toContain("It stopped early because of LIMIT");
});

test("a merge join: sort both sides, then walk down them", () => {
  const run = join(EVERYONE, "merge");
  const sorted = nextPhase(run.steps, nextPhase(run.steps, 0));
  expect(joinPlaybackAt(run.steps, sorted)).toMatchObject({ sidesSorted: 2, place: null, comparisons: 0 });
  const first = joinPlaybackAt(run.steps, sorted + 1);
  expect(first.place).toMatchObject({ outer: 0, inner: 0 });
  expect(describeJoin(first, run)).toContain("Both lists are at Delhi: a match");
  const end = joinPlaybackAt(run.steps, run.steps.length);
  expect(end).toMatchObject({ comparisons: run.comparisons, rowsReturned: 10_000 });
  expect(describeJoinEnd(run)).toContain("to sort the tables");
});
