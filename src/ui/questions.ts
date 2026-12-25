// The questions in the Learn menu. Each one is a query that shows one idea.

export interface Question {
  label: string;
  sql: string;
  /** Whether it is best seen as a race between an index and a full scan. */
  race?: boolean;
}

export const questionGroups: readonly { name: string; questions: readonly Question[] }[] = [
  {
    name: "Finding rows",
    questions: [
      { label: "Find everyone in Pune: how a full scan works", sql: "SELECT name, city\nFROM users\nWHERE city = 'Pune'" },
      { label: "Find one user by id: why an index is fast", sql: "SELECT id, name\nFROM users\nWHERE id = 6250", race: true },
      { label: "Find one user's orders: an index with several matches", sql: "SELECT id, amount\nFROM orders\nWHERE user_id = 42", race: true },
      { label: "Find everyone in Mumbai: when an index is slower", sql: "SELECT name, city\nFROM users\nWHERE city = 'Mumbai'", race: true },
      { label: "Find just one person in Mumbai: how LIMIT saves work", sql: "SELECT name, city\nFROM users\nWHERE city = 'Mumbai'\nLIMIT 1", race: true },
    ],
  },
  {
    name: "Combining two tables",
    questions: [
      { label: "Match three users with their cities: how a join works", sql: "SELECT users.name, users.city, cities.state\nFROM users\nJOIN cities ON cities.name = users.city\nLIMIT 3" },
      { label: "Match every user with a city: how a hash table helps", sql: "SELECT cities.state, users.name\nFROM cities\nJOIN users ON users.city = cities.name" },
      { label: "List one user's orders by name: a join with a condition", sql: "SELECT users.name, orders.amount\nFROM users\nJOIN orders ON orders.user_id = users.id\nWHERE users.id = 42" },
      { label: "Match every order with its user: why the method matters", sql: "SELECT users.name, orders.amount\nFROM users\nJOIN orders ON orders.user_id = users.id" },
    ],
  },
];

export const questions = questionGroups.flatMap((group) => group.questions);

/** A working query to change, for people who want to write their own. */
export const OWN_QUERY = "SELECT *\nFROM users\nLIMIT 10";
