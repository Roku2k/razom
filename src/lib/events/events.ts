import { getDb, isDatabaseConfigured } from "@/db";
import { events } from "@/db/schema";

export const EVENT_TIMEOUT_MS = 2000;

type U = { userId: string };
type B = { breakfastId: string };

/** The 13 events and the fields each one requires (spec 13, section 3). */
export type EventInput =
  | ({ name: "code_verified" } & U)
  | ({ name: "profile_completed" } & U)
  | ({ name: "joined" } & U & B)
  | ({ name: "confirmed" } & U & B)
  | ({ name: "left" } & U & B)
  | ({ name: "removed_unconfirmed" } & U & B)
  | ({ name: "cancelled" } & B)
  | ({ name: "venue_revealed" } & B)
  | ({ name: "checked_in" } & U & B)
  | ({ name: "no_show" } & U & B)
  | ({ name: "held" } & B)
  | ({ name: "rated"; rating: number } & U & B)
  | ({ name: "reported" } & U & B);

type Shape = { user: boolean; breakfast: boolean; rating: boolean };
const U_ = { user: true, breakfast: false, rating: false };
const UB = { user: true, breakfast: true, rating: false };
const B_ = { user: false, breakfast: true, rating: false };

const SHAPES: Record<EventInput["name"], Shape> = {
  code_verified: U_,
  profile_completed: U_,
  joined: UB,
  confirmed: UB,
  left: UB,
  removed_unconfirmed: UB,
  cancelled: B_,
  venue_revealed: B_,
  checked_in: UB,
  no_show: UB,
  held: B_,
  rated: { user: true, breakfast: true, rating: true },
  reported: UB,
};

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const KNOWN_KEYS = new Set(["name", "userId", "breakfastId", "rating"]);

export type EventRow = {
  name: string;
  userId: string | null;
  breakfastId: string | null;
  rating: number | null;
};

const given = (v: unknown) => v !== undefined && v !== null;

/** Returns the row to save, or null if the event is not valid. */
export function validateEvent(event: unknown): EventRow | null {
  if (typeof event !== "object" || event === null || Array.isArray(event)) return null;
  const e = event as Record<string, unknown>;
  if (Object.keys(e).some((k) => !KNOWN_KEYS.has(k))) return null;
  if (typeof e.name !== "string" || !Object.hasOwn(SHAPES, e.name)) return null;
  const shape = SHAPES[e.name as EventInput["name"]];

  const id = (value: unknown, required: boolean): string | null | false => {
    if (!given(value)) return required ? false : null;
    if (!required) return false;
    return typeof value === "string" && ID_PATTERN.test(value) ? value : false;
  };
  const userId = id(e.userId, shape.user);
  const breakfastId = id(e.breakfastId, shape.breakfast);
  if (userId === false || breakfastId === false) return null;

  let rating: number | null = null;
  if (given(e.rating)) {
    if (!shape.rating) return null;
    if (typeof e.rating !== "number" || !Number.isInteger(e.rating)) return null;
    if (e.rating < 1 || e.rating > 5) return null;
    rating = e.rating;
  } else if (shape.rating) {
    return null;
  }
  return { name: e.name, userId, breakfastId, rating };
}

export type EventDeps = {
  configured?: () => boolean;
  insert?: (row: EventRow) => Promise<unknown>;
  timeoutMs?: number;
};

const defaultInsert = (row: EventRow) => getDb().insert(events).values(row);

/**
 * Records one funnel step. Never throws and returns nothing. Call it after the
 * feature's own change is saved, outside its transaction, and await it.
 * Log texts are fixed: never the event, an ID or the error message.
 */
export async function logEvent(event: EventInput, deps: EventDeps = {}): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const row = validateEvent(event);
    if (!row) {
      console.error("Event rejected");
      return;
    }
    if (!(deps.configured ?? isDatabaseConfigured)()) return;
    const saving = Promise.resolve().then(() => (deps.insert ?? defaultInsert)(row));
    // A failure after the timeout must not become an unhandled rejection.
    saving.catch(() => {});
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), deps.timeoutMs ?? EVENT_TIMEOUT_MS);
    });
    await Promise.race([saving, timeout]);
  } catch {
    console.error("Event not saved");
  } finally {
    clearTimeout(timer);
  }
}
