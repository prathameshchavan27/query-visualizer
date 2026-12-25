import { createIndex } from "./btree";
import { createTable, insertRow, type Table } from "./storage";

export const USER_COUNT = 10_000;
export const ORDER_COUNT = 50_000;

const FIRST_NAMES = ["Asha", "Ben", "Carla", "Dev", "Elif", "Farah", "Goran", "Hana", "Ivan", "Jaya", "Kofi", "Lena"];
const LAST_NAMES = ["Rao", "Smith", "Silva", "Patel", "Kaya", "Khan", "Novak", "Sato", "Petrov", "Mensah"];

// Repeated entries are more common. Uneven data matters later: an index helps
// a search for a rare value far more than a search for a common one.
const CITIES = ["Mumbai", "Mumbai", "Mumbai", "Mumbai", "Delhi", "Delhi", "Delhi", "Pune", "Pune", "Goa"];
const STATUSES = [...Array<string>(18).fill("delivered"), "shipped", "cancelled"];

/** Builds the same tables every time, so shared queries give the same results. */
export function createSampleTables(): Table[] {
  const random = seededRandom(42);
  const between = (min: number, max: number) =>
    min + Math.floor(random() * (max - min + 1));
  const pick = (list: readonly string[]) => list[between(0, list.length - 1)]!;

  const users = createTable("users", [
    { name: "id", type: "integer" },
    { name: "name", type: "text" },
    { name: "email", type: "text" },
    { name: "city", type: "text" },
    { name: "age", type: "integer" },
  ]);
  for (let id = 1; id <= USER_COUNT; id++) {
    const first = pick(FIRST_NAMES);
    const last = pick(LAST_NAMES);
    const email = `${first}.${last}.${id}@example.com`.toLowerCase();
    insertRow(users, [id, `${first} ${last}`, email, pick(CITIES), between(18, 75)]);
  }

  const orders = createTable("orders", [
    { name: "id", type: "integer" },
    { name: "user_id", type: "integer" },
    { name: "amount", type: "integer" },
    { name: "status", type: "text" },
  ]);
  for (let id = 1; id <= ORDER_COUNT; id++) {
    insertRow(orders, [id, between(1, USER_COUNT), between(50, 5000), pick(STATUSES)]);
  }

  // Small enough to follow every step of a join. Nobody lives in Jaipur.
  const cities = createTable("cities", [
    { name: "name", type: "text" },
    { name: "state", type: "text" },
  ]);
  for (const row of [
    ["Mumbai", "Maharashtra"],
    ["Delhi", "Delhi"],
    ["Pune", "Maharashtra"],
    ["Goa", "Goa"],
    ["Jaipur", "Rajasthan"],
  ]) {
    insertRow(cities, row);
  }

  createIndex(users, ["id"], true);
  createIndex(users, ["city"], false);
  createIndex(orders, ["id"], true);
  createIndex(orders, ["user_id"], false);
  return [users, orders, cities];
}

/** A small repeatable random number generator (mulberry32). */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
