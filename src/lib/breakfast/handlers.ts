import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { breakfasts, memberships, photos, users } from "@/db/schema";
import { now } from "@/lib/auth/clock";
import type { AuthDeps, Db } from "@/lib/auth/deps";
import { guarded } from "@/lib/auth/guarded";
import { ApiError, jsonResponse } from "@/lib/auth/http";
import type { SignedInUser } from "@/lib/auth/session";
import { photoUrl, profileComplete } from "@/lib/profile/complete";
import { ageOn, kyivDate, parseDate } from "@/lib/profile/fields";
import { chooseBreakfast, type OpenBreakfast } from "./choose";
import { ACTIVE, isActive } from "./members";
import { HOUR, isOver, JOIN_CLOSES, nextSaturday, saturdayOfWeek } from "./time";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Reader = Pick<Db, "select">;

export const LOG_BREAKFAST_FAILED = "Breakfast request failed";

/** Any fixed number: every join takes this one lock, so joins run one after another. */
const JOIN_LOCK = 505;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ISO 8601 in UTC without milliseconds. */
const iso = (at: Date) => at.toISOString().replace(".000Z", "Z");

/** The user's own rows. Checks 3 and 4 of section 4.1. */
async function checkMayJoin(tx: Tx, userId: string, at: Date): Promise<void> {
  const mine = await tx
    .select({ status: memberships.status, startsAt: breakfasts.startsAt, breakfast: breakfasts.status })
    .from(memberships)
    .innerJoin(breakfasts, eq(breakfasts.id, memberships.breakfastId))
    .where(eq(memberships.userId, userId));
  const counted = mine.filter((m) => m.breakfast !== "cancelled");

  if (counted.some((m) => isActive(m.status) && !isOver(m.startsAt, at))) throw new ApiError("ALREADY_JOINED");

  const latest = Math.max(...counted.map((m) => saturdayOfWeek(m.startsAt)));
  if (latest >= saturdayOfWeek(at)) {
    throw new ApiError("WEEKLY_LIMIT_REACHED", { nextAvailableWeek: nextSaturday(latest) });
  }
}

/** Every breakfast that can still be joined, with its active members. */
async function findOpen(tx: Tx, at: Date): Promise<OpenBreakfast[]> {
  const open = await tx
    .select()
    .from(breakfasts)
    .where(and(eq(breakfasts.status, "forming"), gt(breakfasts.startsAt, new Date(at.getTime() + JOIN_CLOSES))));
  if (open.length === 0) return [];
  const members = await tx
    .select({
      breakfastId: memberships.breakfastId,
      userId: users.id,
      gender: users.gender,
      interests: users.interests,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        inArray(
          memberships.breakfastId,
          open.map((b) => b.id),
        ),
        inArray(memberships.status, ACTIVE),
      ),
    );
  return open.map((b) => ({ ...b, members: members.filter((m) => m.breakfastId === b.id) }));
}

/** The `Breakfast` of the API, for one of its active members. Null if there is no such breakfast. */
async function readBreakfast(db: Reader, id: string, user: SignedInUser) {
  const [breakfast] = await db.select().from(breakfasts).where(eq(breakfasts.id, id));
  if (!breakfast) return null;
  const rows = await db
    .select({
      memberId: memberships.id,
      status: memberships.status,
      userId: users.id,
      firstName: users.firstName,
      birthDate: users.birthDate,
      interests: users.interests,
      jobLine: users.jobLine,
      icebreakers: users.icebreakers,
      photoId: photos.id,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(photos, eq(photos.userId, users.id))
    .where(and(eq(memberships.breakfastId, id), inArray(memberships.status, ACTIVE)))
    .orderBy(asc(memberships.joinedAt), asc(memberships.id));

  const me = rows.find((r) => r.userId === user.id);
  if (!me) throw new ApiError("NOT_A_MEMBER");

  const today = kyivDate(now());
  return {
    id: breakfast.id,
    startsAt: iso(breakfast.startsAt),
    confirmDeadline: iso(new Date(breakfast.startsAt.getTime() - 12 * HOUR)),
    status: breakfast.status,
    // The specs of F-07 and F-08 replace these two.
    cancelReason: null,
    venue: null,
    myStatus: me.status,
    // Only these fields: never the phone, email, birth date, gender or user ID (FR-02.5).
    members: rows.map((r) => ({
      memberId: r.memberId,
      firstName: r.firstName,
      age: ageOn(parseDate(r.birthDate!)!, today),
      photoUrl: photoUrl(r.photoId),
      interests: r.interests,
      jobLine: r.jobLine,
      icebreakers: r.icebreakers,
      isMe: r === me,
    })),
  };
}

/** POST /api/v1/breakfasts/join (spec 05, section 4). */
export function handleJoin(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, LOG_BREAKFAST_FAILED, async ({ deps, user, db }) => {
    if (!(await profileComplete(db, user))) throw new ApiError("PROFILE_INCOMPLETE");

    const joined = await db.transaction(async (tx) => {
      // Before anything is read, so that the next join sees what this one saved.
      await tx.execute(sql`select pg_advisory_xact_lock(${JOIN_LOCK})`);
      const at = now();
      await checkMayJoin(tx, user.id, at);

      const person = { userId: user.id, gender: user.gender, interests: user.interests };
      const choice = chooseBreakfast(person, await findOpen(tx, at), new Set(), at);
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

    try {
      await deps.logEvent({ name: "joined", userId: user.id, breakfastId: joined.id });
    } catch {
      // The user has joined, with or without the event.
    }
    return jsonResponse(joined, 201);
  });
}

/** GET /api/v1/breakfasts/{id} (spec 05, section 5.1). */
export function handleGetBreakfast(request: Request, id: string, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, LOG_BREAKFAST_FAILED, async ({ user, db }) => {
    const breakfast = UUID.test(id) ? await readBreakfast(db, id.toLowerCase(), user) : null;
    if (!breakfast) throw new ApiError("NOT_FOUND");
    return jsonResponse(breakfast);
  });
}

/** GET /api/v1/me/breakfasts (spec 05, section 5.2). */
export function handleListMyBreakfasts(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, LOG_BREAKFAST_FAILED, async ({ user, db }) => {
    const mine = await db
      .select({
        id: breakfasts.id,
        startsAt: breakfasts.startsAt,
        status: breakfasts.status,
        myStatus: memberships.status,
      })
      .from(memberships)
      .innerJoin(breakfasts, eq(breakfasts.id, memberships.breakfastId))
      .where(eq(memberships.userId, user.id))
      .orderBy(desc(breakfasts.startsAt));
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
      ...b,
      startsAt: iso(b.startsAt),
      membersCount: counts.find((c) => c.breakfastId === b.id)?.members ?? 0,
    });
    const past = mine.filter((b) => isOver(b.startsAt, at));
    const upcoming = mine.filter((b) => !past.includes(b) && isActive(b.myStatus) && b.status !== "cancelled");
    return jsonResponse({ upcoming: upcoming.map(summary), past: past.map(summary) });
  });
}
