import { CONFIRM_CLOSES, FREE_LEAVE_ENDS } from "./time";

/** What a member can do at this moment (spec 06-confirm-leave, sections 3 and 5). The API and the pages use the same rules. */

/** `confirm`: can confirm. `closed`: too late to. The others are confirmed: leaving is `free`, a no-show (`late`) or impossible (`fixed`). */
export type Phase = "confirm" | "closed" | "free" | "late" | "fixed";

const before = (startsAt: Date, at: Date, span: number) => at.getTime() < startsAt.getTime() - span;

export const hasStarted = (startsAt: Date, at: Date) => !before(startsAt, at, 0);

export const canLeave = (status: string, startsAt: Date, at: Date) => status !== "arrived" && !hasStarted(startsAt, at);

export function phaseOf(status: string, startsAt: Date, at: Date): Phase {
  if (status === "joined") return before(startsAt, at, CONFIRM_CLOSES) ? "confirm" : "closed";
  if (!canLeave(status, startsAt, at)) return "fixed";
  return before(startsAt, at, FREE_LEAVE_ENDS) ? "free" : "late";
}

export const isConfirmed = (phase: Phase) => phase !== "confirm" && phase !== "closed";
