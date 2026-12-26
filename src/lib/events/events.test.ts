import { readFileSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { events } from "@/db/schema";
import { logEvent, type EventInput, type EventRow } from "./events";

const SECRET = "postgres://user:pass@host/db";

type Spec = { name: string; user: boolean; breakfast: boolean; rating?: boolean };
const SPECS: Spec[] = [
  { name: "code_verified", user: true, breakfast: false },
  { name: "profile_completed", user: true, breakfast: false },
  { name: "joined", user: true, breakfast: true },
  { name: "confirmed", user: true, breakfast: true },
  { name: "left", user: true, breakfast: true },
  { name: "removed_unconfirmed", user: true, breakfast: true },
  { name: "cancelled", user: false, breakfast: true },
  { name: "venue_revealed", user: false, breakfast: true },
  { name: "checked_in", user: true, breakfast: true },
  { name: "no_show", user: true, breakfast: true },
  { name: "held", user: false, breakfast: true },
  { name: "rated", user: true, breakfast: true, rating: true },
  { name: "reported", user: true, breakfast: true },
];

const valid = (s: Spec): Record<string, unknown> => ({
  name: s.name,
  ...(s.user ? { userId: "u1" } : {}),
  ...(s.breakfast ? { breakfastId: "b1" } : {}),
  ...(s.rating ? { rating: 4 } : {}),
});

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function setup() {
  const insert = vi.fn<(row: EventRow) => Promise<undefined>>(async () => undefined);
  const call = (event: unknown) =>
    logEvent(event as EventInput, { configured: () => true, insert });
  return { insert, call };
}
const logged = () => errorSpy.mock.calls.map((c: unknown[]) => c[0]);

describe("event log", () => {
  it("AC-13-1: a valid event of each of the 13 names saves exactly one row", async () => {
    expect(SPECS).toHaveLength(13);
    for (const s of SPECS) {
      const { insert, call } = setup();
      await call(valid(s));
      expect(insert).toHaveBeenCalledTimes(1);
      expect(insert).toHaveBeenCalledWith({
        name: s.name,
        userId: s.user ? "u1" : null,
        breakfastId: s.breakfast ? "b1" : null,
        rating: s.rating ? 4 : null,
      });
    }
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("AC-13-1: null counts as not given", async () => {
    const { insert, call } = setup();
    await call({ name: "held", breakfastId: "b1", userId: null, rating: undefined });
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("AC-13-2: a name not in the list saves nothing and logs Event rejected", async () => {
    const { insert, call } = setup();
    await call({ name: "dancing", userId: "u1" });
    await call({ name: "toString", userId: "u1" });
    await call({});
    expect(insert).not.toHaveBeenCalled();
    expect(logged()).toEqual(["Event rejected", "Event rejected", "Event rejected"]);
  });

  it("AC-13-3: missing required, extra 'no' or unknown field saves nothing", async () => {
    for (const s of SPECS) {
      const { insert, call } = setup();
      const attempts: Record<string, unknown>[] = [];
      if (s.user) attempts.push({ ...valid(s), userId: undefined });
      if (s.breakfast) attempts.push({ ...valid(s), breakfastId: undefined });
      if (s.rating) attempts.push({ ...valid(s), rating: undefined });
      if (!s.user) attempts.push({ ...valid(s), userId: "u1" });
      if (!s.breakfast) attempts.push({ ...valid(s), breakfastId: "b1" });
      if (!s.rating) attempts.push({ ...valid(s), rating: 3 });
      attempts.push({ ...valid(s), email: "a@b.co" });
      errorSpy.mockClear();
      for (const a of attempts) await call(a);
      expect(insert).not.toHaveBeenCalled();
      expect(logged()).toEqual(attempts.map(() => "Event rejected"));
    }
  });

  it("AC-13-4: bad IDs are rejected, IDs of 1 or 64 allowed characters are saved", async () => {
    const bad = ["a@b.co", "+380501234567", "has space", "", "a".repeat(65), 5, {}];
    for (const id of bad) {
      const { insert, call } = setup();
      errorSpy.mockClear();
      await call({ name: "joined", userId: id, breakfastId: "b1" });
      await call({ name: "joined", userId: "u1", breakfastId: id });
      expect(insert).not.toHaveBeenCalled();
      expect(logged()).toEqual(["Event rejected", "Event rejected"]);
    }
    for (const id of ["a", "A-z_0".repeat(12) + "abcd"]) {
      const { insert, call } = setup();
      await call({ name: "joined", userId: id, breakfastId: id });
      expect(insert).toHaveBeenCalledTimes(1);
    }
  });

  it("AC-13-5: rating must be a whole number from 1 to 5", async () => {
    for (const rating of [0, 6, 4.5, "4", NaN]) {
      const { insert, call } = setup();
      errorSpy.mockClear();
      await call({ name: "rated", userId: "u1", breakfastId: "b1", rating });
      expect(insert).not.toHaveBeenCalled();
      expect(logged()).toEqual(["Event rejected"]);
    }
    for (const rating of [1, 5]) {
      const { insert, call } = setup();
      await call({ name: "rated", userId: "u1", breakfastId: "b1", rating });
      expect(insert).toHaveBeenCalledTimes(1);
    }
  });

  it("AC-13-6: a database error with a connection string does not throw or leak", async () => {
    const insert = vi.fn(async () => {
      throw new Error(`cannot connect to ${SECRET}`);
    });
    await expect(
      logEvent({ name: "held", breakfastId: "b1" }, { configured: () => true, insert }),
    ).resolves.toBeUndefined();
    expect(logged()).toEqual(["Event not saved"]);
    expect(errorSpy.mock.calls).toEqual([["Event not saved"]]);
  });

  it("AC-13-7: no answer after 2 seconds logs Event not saved; a later failure is silent", async () => {
    vi.useFakeTimers();
    let fail: (e: Error) => void = () => {};
    const insert = vi.fn(() => new Promise<never>((_, reject) => (fail = reject)));
    const p = logEvent({ name: "held", breakfastId: "b1" }, { configured: () => true, insert });
    await vi.advanceTimersByTimeAsync(1999);
    expect(errorSpy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBeUndefined();
    expect(logged()).toEqual(["Event not saved"]);
    fail(new Error(SECRET));
    await vi.advanceTimersByTimeAsync(10);
    expect(logged()).toEqual(["Event not saved"]);
  });

  it("AC-13-8: missing or empty DATABASE_URL does nothing, logs nothing, no connection", async () => {
    const insert = vi.fn();
    for (const value of ["", "   "]) {
      vi.stubEnv("DATABASE_URL", value);
      await expect(logEvent({ name: "held", breakfastId: "b1" }, { insert })).resolves.toBeUndefined();
    }
    // With the real database code and no URL, getDb must not even be reached.
    await expect(logEvent({ name: "held", breakfastId: "b1" })).resolves.toBeUndefined();
    expect(insert).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("AC-13-9: the events table has exactly the six columns of section 4", () => {
    const cfg = getTableConfig(events);
    expect(cfg.name).toBe("events");
    const cols = Object.fromEntries(
      cfg.columns.map((c) => [
        c.name,
        { type: c.getSQLType(), notNull: c.notNull, hasDefault: c.hasDefault },
      ]),
    );
    expect(cols).toEqual({
      id: { type: "bigint", notNull: true, hasDefault: true },
      name: { type: "text", notNull: true, hasDefault: false },
      user_id: { type: "text", notNull: false, hasDefault: false },
      breakfast_id: { type: "text", notNull: false, hasDefault: false },
      rating: { type: "smallint", notNull: false, hasDefault: false },
      occurred_at: { type: "timestamp with time zone", notNull: true, hasDefault: true },
    });
    expect(cfg.columns.find((c) => c.name === "id")?.primary).toBe(true);
    expect(cfg.columns.find((c) => c.name === "id")?.generatedIdentity?.type).toBe("always");
    expect(cfg.foreignKeys).toHaveLength(0);
    expect(cfg.indexes).toHaveLength(0);
  });

  it("AC-13-10: the new migration has one CREATE TABLE for events and nothing else", () => {
    const sql = readFileSync("src/db/migrations/0001_events.sql", "utf8");
    expect(sql.match(/CREATE TABLE/gi)).toHaveLength(1);
    expect(sql).toMatch(/CREATE TABLE "events"/);
    for (const word of ["ALTER", "DROP", "INSERT", "UPDATE", "DELETE"]) {
      expect(sql).not.toMatch(new RegExp(`\\b${word}\\b`, "i"));
    }
  });
});
