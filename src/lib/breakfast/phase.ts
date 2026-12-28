import { FREE_LEAVE_ENDS } from "./time";

/** What a member can do at this moment (spec 06-confirm-leave, sections 3 and 5). The API and the pages use the same rules. */

/** `confirm`: can confirm; the 12 h check takes the spot away when that ends (spec 07-checks). The others are confirmed: leaving is `free`, a no-show (`late`) or impossible (`fixed`). */
export type Phase = "confirm" | "free" | "late" | "fixed";

const before = (startsAt: Date, at: Date, span: number) => at.getTime() < startsAt.getTime() - span;

export const hasStarted = (startsAt: Date, at: Date) => !before(startsAt, at, 0);

export const canLeave = (status: string, startsAt: Date, at: Date) => status !== "arrived" && !hasStarted(startsAt, at);

export function phaseOf(status: string, startsAt: Date, at: Date): Phase {
  if (status === "joined") return "confirm";
  if (!canLeave(status, startsAt, at)) return "fixed";
  return before(startsAt, at, FREE_LEAVE_ENDS) ? "free" : "late";
}

export const isConfirmed = (phase: Phase) => phase !== "confirm";
