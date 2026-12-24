import { expect, test } from "vitest";
import { bindQuery, createSampleTables, executeJoin, parseQuery } from "../engine";
import { describeJoin, describeJoinEnd } from "./describeJoin";
import { joinPlaybackAt, nextOuterRow } from "./joinPlayback";

const tables = createSampleTables();
const join = (sql: string, side?: "left" | "right") =>
  executeJoin(bindQuery(parseQuery(sql), tables), side);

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
    position = nextOuterRow(small.steps, position);
    const now = joinPlaybackAt(small.steps, position);
    expect(now.outer).toMatchObject({ page: 0, slot });
    expect(now.inner).toMatchObject({ page: null, slot: null, checked: [] });
    // By the second pass the page is in memory, so no page read comes first.
    const next = joinPlaybackAt(small.steps, position + (slot === 0 ? 2 : 1));
    expect(next.inner).toMatchObject({ page: 0, slot: 0 });
  }
  expect(nextOuterRow(small.steps, position)).toBe(small.steps.length);
});

test("sentences for skipped rows, full joins, LIMIT and joins that stop", () => {
  const one = join("SELECT o.id FROM users u JOIN orders o ON o.user_id = u.id WHERE u.id = 2");
  expect(describeJoin(joinPlaybackAt(one.steps, 2), one)).toBe(
    "Skipped row 1 on page 0 of u: it fails a condition, so there is no need to look at o.",
  );
  expect(describeJoinEnd(one)).toBe("Finished: 1 outer row × 50,000 inner rows = 50,000 comparisons.");
  expect(describeJoinEnd(small)).toContain("LIMIT was reached");
  const all = join("SELECT o.id FROM users u JOIN orders o ON o.user_id = u.id");
  expect(describeJoinEnd(all)).toContain(
    "Stopped after 200,000 comparisons. The full join needs 10,000 outer rows × 50,000 inner rows = 500,000,000",
  );
});
