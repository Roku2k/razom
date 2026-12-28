import { randomUUID } from "node:crypto";
import { and, count, inArray } from "drizzle-orm";
import { breakfasts, memberships } from "@/db/schema";
import { now } from "@/lib/auth/clock";
import type { AuthDeps } from "@/lib/auth/deps";
import { guarded } from "@/lib/auth/guarded";
import { ApiError, jsonResponse } from "@/lib/auth/http";
import { profileComplete } from "@/lib/profile/complete";
import { changeBreakfasts, record, runDueChecks } from "./checks";
import type { Tx } from "./lock";
import { ACTIVE } from "./members";
import { chooseFor } from "./open";
import { iso, isUpcoming, LOG_BREAKFAST_FAILED, readBreakfast, readMine, UUID, weeklyLimit } from "./read";
import { isOver } from "./time";

/** Checks 3 and 4 of section 4.1. */
async function checkMayJoin(tx: Tx, userId: string, at: Date): Promise<void> {
  const mine = await readMine(tx, userId);
  if (mine.some((b) => isUpcoming(b, at))) throw new ApiError("ALREADY_JOINED");
  const nextAvailableWeek = weeklyLimit(mine, at);
  if (nextAvailableWeek) throw new ApiError("WEEKLY_LIMIT_REACHED", { nextAvailableWeek });
}

/** POST /api/v1/breakfasts/join (spec 05, section 4). */
export function handleJoin(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, LOG_BREAKFAST_FAILED, async ({ deps, user, db }) => {
    if (!(await profileComplete(db, user))) throw new ApiError("PROFILE_INCOMPLETE");

    const joined = await changeBreakfasts(db, deps, async (tx, at) => {
      await checkMayJoin(tx, user.id, at);

      const { choice } = await chooseFor(tx, user, at);
      let breakfastId: string;
      if ("join" in choice) {
        breakfastId = choice.join;
      } else {
        breakfastId = randomUUID();
        await tx.insert(breakfasts).values({ id: breakfastId, startsAt: choice.createAt, createdAt: at });
      }
      await tx.insert(memberships).values({ id: randomUUID(), breakfastId, userId: user.id, joinedAt: at });
      return (await readBreakfast(tx, breakfastId, user))!;
    });

    await record(deps, { name: "joined", userId: user.id, breakfastId: joined.id });
    return jsonResponse(joined, 201);
  });
}

/** GET /api/v1/breakfasts/{id} (spec 05, section 5.1). */
export function handleGetBreakfast(request: Request, id: string, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, LOG_BREAKFAST_FAILED, async ({ deps, user, db }) => {
    await runDueChecks(db, deps);
    const breakfast = UUID.test(id) ? await readBreakfast(db, id.toLowerCase(), user) : null;
    if (!breakfast) throw new ApiError("NOT_FOUND");
    return jsonResponse(breakfast);
  });
}

/** GET /api/v1/me/breakfasts (spec 05, section 5.2). */
export function handleListMyBreakfasts(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, LOG_BREAKFAST_FAILED, async ({ deps, user, db }) => {
    await runDueChecks(db, deps);
    const mine = await readMine(db, user.id);
    if (mine.length === 0) return jsonResponse({ upcoming: [], past: [] });

    const counts = await db
      .select({ breakfastId: memberships.breakfastId, members: count() })
      .from(memberships)
      .where(
        and(
          inArray(
            memberships.breakfastId,
            mine.map((b) => b.id),
          ),
          inArray(memberships.status, ACTIVE),
        ),
      )
      .groupBy(memberships.breakfastId);

    const at = now();
    const summary = (b: (typeof mine)[number]) => ({
      id: b.id,
      status: b.status,
      myStatus: b.myStatus,
      startsAt: iso(b.startsAt),
      membersCount: counts.find((c) => c.breakfastId === b.id)?.members ?? 0,
    });
    const past = mine.filter((b) => isOver(b.startsAt, at));
    const upcoming = mine.filter((b) => isUpcoming(b, at));
    return jsonResponse({ upcoming: upcoming.map(summary), past: past.map(summary) });
  });
}
