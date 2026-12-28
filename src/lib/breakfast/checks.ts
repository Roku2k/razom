import { and, eq, inArray, lte, or } from "drizzle-orm";
import { breakfasts, memberships, users } from "@/db/schema";
import { now } from "@/lib/auth/clock";
import type { AuthDeps, Db } from "@/lib/auth/deps";
import { ApiError } from "@/lib/auth/http";
import { takeLock, type Tx } from "./lock";
import { CONFIRM_CLOSES, JOIN_CLOSES } from "./time";

/** The checks 24 and 12 hours before the start (spec 07-checks, sections 3 and 4). They have no timer. */

export type CancelReason = "NOT_ENOUGH_JOINED" | "NOT_ENOUGH_CONFIRMED" | "NO_WOMEN";

const NEEDED = 3;

type Checked = { status: string; startsAt: Date };
type CheckedMember = { status: string; gender: string | null };
type Result = { status: string; cancelReason: CancelReason | null };

/** The status after every check that is due at this moment, also when both are. */
export function check({ status, startsAt }: Checked, members: readonly CheckedMember[], at: Date): Result {
  const isDue = (span: number) => at.getTime() >= startsAt.getTime() - span;
  const cancelled = (cancelReason: CancelReason) => ({ status: "cancelled", cancelReason });
  const confirmed = members.filter((m) => m.status === "confirmed");

  if (status === "forming" && isDue(JOIN_CLOSES)) {
    const joined = members.filter((m) => m.status === "joined");
    if (joined.length + confirmed.length < NEEDED) return cancelled("NOT_ENOUGH_JOINED");
    status = "scheduled";
  }
  if (status === "scheduled" && isDue(CONFIRM_CLOSES)) {
    if (confirmed.length < NEEDED) return cancelled("NOT_ENOUGH_CONFIRMED");
    if (!confirmed.some((m) => m.gender === "female")) return cancelled("NO_WOMEN");
    status = "confirmed";
  }
  return { status, cancelReason: null };
}

const isDue = (at: Date) => {
  const startsWithin = (span: number) => lte(breakfasts.startsAt, new Date(at.getTime() + span));
  return or(
    and(eq(breakfasts.status, "forming"), startsWithin(JOIN_CLOSES)),
    and(eq(breakfasts.status, "scheduled"), startsWithin(CONFIRM_CLOSES)),
  );
};

type LogEvent = NonNullable<AuthDeps["logEvent"]>;
type Event = Parameters<LogEvent>[0];

/** Runs every due check of every breakfast. The events are for after the transaction. */
async function runChecks(tx: Tx, at: Date): Promise<Event[]> {
  const due = await tx.select().from(breakfasts).where(isDue(at));
  if (due.length === 0) return [];
  const members = await tx
    .select({
      id: memberships.id,
      breakfastId: memberships.breakfastId,
      userId: memberships.userId,
      status: memberships.status,
      gender: users.gender,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      inArray(
        memberships.breakfastId,
        due.map((b) => b.id),
      ),
    );

  const events: Event[] = [];
  for (const breakfast of due) {
    const group = members.filter((m) => m.breakfastId === breakfast.id);
    const result = check(breakfast, group, at);
    await tx.update(breakfasts).set(result).where(eq(breakfasts.id, breakfast.id));
    if (result.status === "cancelled") events.push({ name: "cancelled", breakfastId: breakfast.id });
    if (result.status !== "confirmed") continue;

    const lost = group.filter((m) => m.status === "joined");
    for (const member of lost) {
      await tx.update(memberships).set({ status: "lost_spot" }).where(eq(memberships.id, member.id));
      events.push({ name: "removed_unconfirmed", userId: member.userId, breakfastId: breakfast.id });
    }
  }
  return events;
}

type Deps = { logEvent: LogEvent };

/**
 * A transaction that changes a breakfast: the lock first, then the due checks, then `run`. An `ApiError` of `run` is thrown
 * after the transaction, so that the checks stay saved. `run` must therefore throw it before it saves anything.
 */
export async function changeBreakfasts<T>(db: Db, deps: Deps, run: (tx: Tx, at: Date) => Promise<T>): Promise<T> {
  const { events, outcome } = await db.transaction(async (tx) => {
    await takeLock(tx);
    const at = now();
    const events = await runChecks(tx, at);
    try {
      return { events, outcome: { value: await run(tx, at) } };
    } catch (error) {
      if (error instanceof ApiError) return { events, outcome: { error } };
      throw error;
    }
  });
  for (const event of events) await record(deps, event);
  if ("error" in outcome) throw outcome.error;
  return outcome.value;
}

/** Before anything reads a breakfast. Without a due check this is one query. */
export async function runDueChecks(db: Db, deps: Deps): Promise<void> {
  const [due] = await db.select({ id: breakfasts.id }).from(breakfasts).where(isDue(now())).limit(1);
  if (due) await changeBreakfasts(db, deps, async () => {});
}

/** An event that cannot be saved never changes the answer (spec 13). */
export async function record(deps: Deps, event: Event): Promise<void> {
  try {
    await deps.logEvent(event);
  } catch {
    // What happened is saved, with or without the event.
  }
}
