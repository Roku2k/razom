import { and, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { memberships } from "@/db/schema";
import type { Db } from "@/lib/auth/deps";

/** Members who hold a spot and see the group (spec 05, section 3). */
export const ACTIVE = ["joined", "confirmed", "arrived", "no_show"] as const;

export const isActive = (status: string) => (ACTIVE as readonly string[]).includes(status);

/** True if both are active members of the same breakfast. */
export async function shareBreakfast(db: Pick<Db, "select">, userId: string, otherId: string): Promise<boolean> {
  const other = alias(memberships, "other");
  const [row] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .innerJoin(other, eq(other.breakfastId, memberships.breakfastId))
    .where(
      and(
        eq(memberships.userId, userId),
        inArray(memberships.status, ACTIVE),
        eq(other.userId, otherId),
        inArray(other.status, ACTIVE),
      ),
    )
    .limit(1);
  return row !== undefined;
}
