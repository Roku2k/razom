import { now } from "@/lib/auth/clock";
import { requireDb, resolveDeps } from "@/lib/auth/deps";
import type { SignedInUser } from "@/lib/auth/session";
import { runDueChecks } from "./checks";
import { isActive } from "./members";
import { chooseFor } from "./open";
import { iso, isUpcoming, LOG_BREAKFAST_FAILED, readBreakfast, readMine, weeklyLimit, type Breakfast, type Mine } from "./read";
import { CONFIRM_CLOSES, isOver } from "./time";

/** What happened to the breakfast that the user joined last (spec 07-checks, section 7). */
export type Notice = { startsAt: string } & (
  | { kind: "cancelled"; reason: string | null }
  | { kind: "lostSpot"; confirmDeadline: string }
);

export type PageBreakfast = {
  /** The upcoming breakfast with its group. */
  breakfast: Breakfast | null;
  /** The Saturday (`YYYY-MM-DD`) of the week when the user can join again, or null if joining is possible now. */
  nextAvailableWeek: string | null;
  notice: Notice | null;
  /** After a cancellation: the breakfast that the user would join now. Nothing that names it or its members. */
  offer: { startsAt: string; count: number } | null;
};

function findNotice(mine: Mine[], at: Date): Notice | null {
  const [last] = mine.toSorted((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime());
  if (!last || isOver(last.startsAt, at)) return null;
  const startsAt = iso(last.startsAt);
  if (last.myStatus === "lost_spot") {
    return { kind: "lostSpot", startsAt, confirmDeadline: iso(new Date(last.startsAt.getTime() - CONFIRM_CLOSES)) };
  }
  return last.status === "cancelled" && isActive(last.myStatus) ? { kind: "cancelled", startsAt, reason: last.cancelReason } : null;
}

/** For a page: the same answers as the API gives, without a request to it. Null if it cannot be read. */
export async function currentBreakfast(user: SignedInUser): Promise<PageBreakfast | null> {
  const deps = resolveDeps();
  try {
    const db = requireDb(deps);
    await runDueChecks(db, deps);
    const at = now();
    const mine = await readMine(db, user.id);
    const nextAvailableWeek = weeklyLimit(mine, at);
    const upcoming = mine.find((b) => isUpcoming(b, at));
    if (upcoming) {
      return { breakfast: await readBreakfast(db, upcoming.id, user), nextAvailableWeek, notice: null, offer: null };
    }
    const notice = findNotice(mine, at);
    const mayJoin = notice?.kind === "cancelled" && !nextAvailableWeek;
    const found = mayJoin ? (await chooseFor(db, user, at)).found : undefined;
    const offer = found ? { startsAt: iso(found.startsAt), count: found.members.length } : null;
    return { breakfast: null, nextAvailableWeek, notice, offer };
  } catch {
    deps.log(LOG_BREAKFAST_FAILED);
    return null;
  }
}
