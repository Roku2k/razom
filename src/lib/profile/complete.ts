import { eq } from "drizzle-orm";
import { photos, type users } from "@/db/schema";
import type { Db } from "@/lib/auth/deps";

/** The one log line of a failed profile request (spec 02, section 3). */
export const LOG_PROFILE_FAILED = "Profile request failed";

type Row = typeof users.$inferSelect;
type Reader = Pick<Db, "select">;

/** Complete = email, first name, birth date, gender, 3+ interests and a photo (spec 02, section 4). */
export function isProfileComplete(user: Row, hasPhoto: boolean): boolean {
  return (
    hasPhoto &&
    user.email !== null &&
    user.firstName !== null &&
    user.birthDate !== null &&
    user.gender !== null &&
    user.interests.length >= 3
  );
}

/** The photo ID only. This never reads `photos.data`. */
export async function findPhotoId(db: Reader, userId: string): Promise<string | null> {
  const [row] = await db.select({ id: photos.id }).from(photos).where(eq(photos.userId, userId)).limit(1);
  return row?.id ?? null;
}

export const photoUrl = (id: string | null) => (id === null ? null : `/api/v1/photos/${id}`);

export async function profileComplete(db: Reader, user: Row): Promise<boolean> {
  return isProfileComplete(user, (await findPhotoId(db, user.id)) !== null);
}
