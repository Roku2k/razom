import { and, eq, gt, inArray } from "drizzle-orm";
import { breakfasts, memberships, users } from "@/db/schema";
import type { Db } from "@/lib/auth/deps";
import type { SignedInUser } from "@/lib/auth/session";
import { chooseBreakfast, type Choice, type OpenBreakfast } from "./choose";
import { ACTIVE } from "./members";
import { JOIN_CLOSES } from "./time";

type Reader = Pick<Db, "select">;

/** Every breakfast that can still be joined, with its active members. */
async function findOpen(db: Reader, at: Date): Promise<OpenBreakfast[]> {
  const open = await db
    .select()
    .from(breakfasts)
    .where(and(eq(breakfasts.status, "forming"), gt(breakfasts.startsAt, new Date(at.getTime() + JOIN_CLOSES))));
  if (open.length === 0) return [];
  const members = await db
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

/** What joining does for this user at this moment, and the breakfast if there is one already. */
export async function chooseFor(db: Reader, user: SignedInUser, at: Date): Promise<{ choice: Choice; found?: OpenBreakfast }> {
  const open = await findOpen(db, at);
  const person = { userId: user.id, gender: user.gender, interests: user.interests };
  const choice = chooseBreakfast(person, open, new Set(), at);
  return { choice, found: "join" in choice ? open.find((b) => b.id === choice.join) : undefined };
}
