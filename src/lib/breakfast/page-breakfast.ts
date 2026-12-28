import { now } from "@/lib/auth/clock";
import { requireDb, resolveDeps } from "@/lib/auth/deps";
import type { SignedInUser } from "@/lib/auth/session";
import { isUpcoming, LOG_BREAKFAST_FAILED, readBreakfast, readMine, weeklyLimit, type Breakfast } from "./read";

export type PageBreakfast = {
  /** The upcoming breakfast with its group. */
  breakfast: Breakfast | null;
  /** The Saturday (`YYYY-MM-DD`) of the week when the user can join again, or null if joining is possible now. */
  nextAvailableWeek: string | null;
};

/** For a page: the same answers as the API gives, without a request to it. Null if it cannot be read. */
export async function currentBreakfast(user: SignedInUser): Promise<PageBreakfast | null> {
  const deps = resolveDeps();
  try {
    const db = requireDb(deps);
    const at = now();
    const mine = await readMine(db, user.id);
    const upcoming = mine.find((b) => isUpcoming(b, at));
    return {
      breakfast: upcoming ? await readBreakfast(db, upcoming.id, user) : null,
      nextAvailableWeek: weeklyLimit(mine, at),
    };
  } catch {
    deps.log(LOG_BREAKFAST_FAILED);
    return null;
  }
}
