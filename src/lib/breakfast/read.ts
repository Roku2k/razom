import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { breakfasts, memberships, photos, users } from "@/db/schema";
import { now } from "@/lib/auth/clock";
import type { Db } from "@/lib/auth/deps";
import { ApiError } from "@/lib/auth/http";
import type { SignedInUser } from "@/lib/auth/session";
import { photoUrl } from "@/lib/profile/complete";
import { ageOn, kyivDate, parseDate } from "@/lib/profile/fields";
import { ACTIVE, isActive } from "./members";
import { CONFIRM_CLOSES, isOver, nextSaturday, saturdayOfWeek } from "./time";

/** Reading breakfasts, the same for the API and the pages (spec 05, sections 4.1, 4.2 and 5). */

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Reader = Pick<Db, "select">;

export const LOG_BREAKFAST_FAILED = "Breakfast request failed";

/** ISO 8601 in UTC without milliseconds. */
export const iso = (at: Date) => at.toISOString().replace(".000Z", "Z");

/** Every breakfast the user ever joined, the latest start first. */
export function readMine(db: Reader, userId: string) {
  return db
    .select({
      id: breakfasts.id,
      startsAt: breakfasts.startsAt,
      status: breakfasts.status,
      cancelReason: breakfasts.cancelReason,
      myStatus: memberships.status,
      joinedAt: memberships.joinedAt,
    })
    .from(memberships)
    .innerJoin(breakfasts, eq(breakfasts.id, memberships.breakfastId))
    .where(eq(memberships.userId, userId))
    .orderBy(desc(breakfasts.startsAt));
}

export type Mine = Awaited<ReturnType<typeof readMine>>[number];

export const isUpcoming = (b: Mine, at: Date) =>
  isActive(b.myStatus) && b.status !== "cancelled" && !isOver(b.startsAt, at);

/** The Saturday (`YYYY-MM-DD`) of the week when the user can join again, or null without a limit. */
export function weeklyLimit(mine: Mine[], at: Date): string | null {
  const latest = Math.max(...mine.filter((b) => b.status !== "cancelled").map((b) => saturdayOfWeek(b.startsAt)));
  return latest >= saturdayOfWeek(at) ? nextSaturday(latest) : null;
}

/** The `Breakfast` of the API, for one of its active members. Null if there is no such breakfast. */
export async function readBreakfast(db: Reader, id: string, user: SignedInUser) {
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
    confirmDeadline: iso(new Date(breakfast.startsAt.getTime() - CONFIRM_CLOSES)),
    status: breakfast.status,
    cancelReason: breakfast.cancelReason,
    // The spec of F-08 replaces this.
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

export type Breakfast = NonNullable<Awaited<ReturnType<typeof readBreakfast>>>;
export type Member = Breakfast["members"][number];
