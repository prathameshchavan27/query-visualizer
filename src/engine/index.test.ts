import { expect, test } from "vitest";
import { stages } from "./index";

test("a query is parsed, planned, run, then animated", () => {
  expect(stages.map((stage) => stage.name)).toEqual([
    "Parser",
    "Planner",
    "Engine",
    "Animation",
  ]);
});
