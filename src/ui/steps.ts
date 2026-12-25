// The steps a query goes through on screen, in order.

export type StepId = "tables" | "read" | "choose" | "run" | "result";

export const STEPS: Record<StepId, { name: string; about: string }> = {
  tables: {
    name: "Tables",
    about: "Look through the data here, and add or remove indexes.",
  },
  read: {
    name: "Read the query",
    about: "First the database splits your text into parts, to work out what you are asking for.",
  },
  choose: {
    name: "Choose a method",
    about: "There can be several ways to find the same rows. The database guesses the cost of each one, and picks the cheapest.",
  },
  run: {
    name: "Run it",
    about: "Now it does the work. Each square is a page: a block of rows that is always read together.",
  },
  result: {
    name: "What happened",
    about: "Here is your answer, and how much work it took.",
  },
};

export const LEARN_STEPS: readonly StepId[] = ["read", "choose", "run", "result"];
export const CHALLENGE_STEPS: readonly StepId[] = ["tables", ...LEARN_STEPS];
