import { firstNewSlot, JOIN_CLOSES } from "./time";

export const MAX_MEMBERS = 5;
export const MAX_PER_GENDER = 3;

export type Person = { userId: string; gender: string | null; interests: readonly string[] };

export type OpenBreakfast = {
  id: string;
  startsAt: Date;
  status: string;
  createdAt: Date;
  /** The active members only. */
  members: readonly Person[];
};

export type Choice = { join: string } | { createAt: Date };

/**
 * The breakfast that a user joins, or the slot for a new one (spec 05, section 4.3).
 * `keepApart` has the IDs of the people who reported the user or were reported by the user (F-11).
 */
export function chooseBreakfast(
  user: Person,
  breakfasts: readonly OpenBreakfast[],
  keepApart: ReadonlySet<string>,
  at: Date,
): Choice {
  const suitable = breakfasts.filter(
    (b) =>
      b.status === "forming" &&
      b.startsAt.getTime() - at.getTime() > JOIN_CLOSES &&
      b.members.length < MAX_MEMBERS &&
      b.members.filter((m) => m.gender === user.gender).length < MAX_PER_GENDER &&
      !b.members.some((m) => keepApart.has(m.userId)),
  );
  const shared = (b: OpenBreakfast) =>
    user.interests.filter((interest) => b.members.some((m) => m.interests.includes(interest))).length;

  const [best] = suitable.sort(
    (a, b) =>
      a.startsAt.getTime() - b.startsAt.getTime() ||
      b.members.length - a.members.length ||
      shared(b) - shared(a) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      (a.id < b.id ? -1 : 1),
  );
  return best ? { join: best.id } : { createAt: firstNewSlot(at) };
}
