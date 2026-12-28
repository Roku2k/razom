import { and, eq } from "drizzle-orm";
import { breakfasts, memberships } from "@/db/schema";
import type { AuthDeps } from "@/lib/auth/deps";
import { guarded } from "@/lib/auth/guarded";
import { ApiError, jsonResponse, type ErrorCode } from "@/lib/auth/http";
import { changeBreakfasts, record } from "./checks";
import type { Tx } from "./lock";
import { isActive } from "./members";
import { canLeave, hasStarted, phaseOf } from "./phase";
import { LOG_BREAKFAST_FAILED, readBreakfast, UUID } from "./read";

/**
 * Checks 2 to 4 of section 4.1: the user's own row in a breakfast that is not cancelled. `lostSpot` is the answer for a member
 * who did not confirm in time (spec 07-checks, section 6).
 */
async function findMine(tx: Tx, id: string, userId: string, lostSpot: ErrorCode) {
  const [row] = UUID.test(id)
    ? await tx
        .select({
          breakfastId: breakfasts.id,
          startsAt: breakfasts.startsAt,
          breakfastStatus: breakfasts.status,
          memberId: memberships.id,
          status: memberships.status,
        })
        .from(breakfasts)
        .leftJoin(memberships, and(eq(memberships.breakfastId, breakfasts.id), eq(memberships.userId, userId)))
        .where(eq(breakfasts.id, id))
    : [];
  if (!row) throw new ApiError("NOT_FOUND");
  const { memberId, status } = row;
  if (status === "lost_spot") throw new ApiError(lostSpot);
  if (!memberId || !status || !isActive(status)) throw new ApiError("NOT_A_MEMBER");
  if (row.breakfastStatus === "cancelled") throw new ApiError("BREAKFAST_CANCELLED");
  return { ...row, memberId, status };
}

/** POST /api/v1/breakfasts/{id}/confirm (spec 06, section 4.1). */
export function handleConfirm(request: Request, id: string, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, LOG_BREAKFAST_FAILED, async ({ deps, user, db }) => {
    const breakfast = await changeBreakfasts(db, deps, async (tx, at) => {
      const mine = await findMine(tx, id, user.id, "CONFIRM_CLOSED");
      if (mine.status !== "joined") throw new ApiError("ALREADY_CONFIRMED");
      await tx.update(memberships).set({ status: "confirmed", confirmedAt: at }).where(eq(memberships.id, mine.memberId));
      return (await readBreakfast(tx, mine.breakfastId, user))!;
    });
    await record(deps, { name: "confirmed", userId: user.id, breakfastId: breakfast.id });
    return jsonResponse(breakfast);
  });
}

/** True only if the person has seen the warning: the body says exactly `{"acceptNoShow": true}`. */
async function readAcceptNoShow(request: Request): Promise<boolean> {
  try {
    const body: unknown = await request.json();
    return typeof body === "object" && body !== null && "acceptNoShow" in body && body.acceptNoShow === true;
  } catch {
    return false;
  }
}

/** POST /api/v1/breakfasts/{id}/leave (spec 06, section 4.2). */
export function handleLeave(request: Request, id: string, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, LOG_BREAKFAST_FAILED, async ({ deps, user, db }) => {
    const acceptNoShow = await readAcceptNoShow(request);
    const { breakfastId, noShowRecorded } = await changeBreakfasts(db, deps, async (tx, at) => {
      const mine = await findMine(tx, id, user.id, "NOT_A_MEMBER");
      if (hasStarted(mine.startsAt, at)) throw new ApiError("ALREADY_STARTED");
      if (!canLeave(mine.status, mine.startsAt, at)) throw new ApiError("CANNOT_LEAVE_AFTER_ARRIVAL");
      const late = phaseOf(mine.status, mine.startsAt, at) === "late";
      if (late && !acceptNoShow) throw new ApiError("NO_SHOW_WARNING");
      await tx.update(memberships).set({ status: "left", leftAt: at }).where(eq(memberships.id, mine.memberId));
      return { breakfastId: mine.breakfastId, noShowRecorded: late };
    });
    await record(deps, { name: "left", userId: user.id, breakfastId });
    if (noShowRecorded) await record(deps, { name: "no_show", userId: user.id, breakfastId });
    // F-04 adds the pauses.
    return jsonResponse({ noShowRecorded, status: "active", pausedUntil: null });
  });
}
