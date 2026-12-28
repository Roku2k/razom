import { kyivDate } from "@/lib/profile/fields";

export const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Joining closes this long before the start. */
export const JOIN_CLOSES = 24 * HOUR;
/** Leaving a confirmed spot is a no-show from this long before the start on. */
export const FREE_LEAVE_ENDS = 24 * HOUR;
/** Confirming closes this long before the start. */
export const CONFIRM_CLOSES = 12 * HOUR;
/** A new breakfast starts at least this far away, so it has 24 hours to find people. */
export const NEW_BREAKFAST = 48 * HOUR;
/** The breakfast window closes this long after the start; then the breakfast is over. */
export const WINDOW_CLOSES = HOUR / 2;

export const isOver = (startsAt: Date, at: Date) => at.getTime() >= startsAt.getTime() + WINDOW_CLOSES;

/** A calendar day in Kyiv, as midnight UTC of that date, so that days can be counted. */
function kyivDay(at: Date): number {
  const [year, month, day] = kyivDate(at);
  return Date.UTC(year, month - 1, day);
}

const kyivHour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", hour: "2-digit", hourCycle: "h23" });

/** 11:00 in Kyiv on this day: 08:00 UTC in summer, 09:00 UTC in winter. */
function elevenOn(day: number): Date {
  const summer = new Date(day + 8 * HOUR);
  return kyivHour.format(summer) === "11" ? summer : new Date(day + 9 * HOUR);
}

/** The first Saturday or Sunday at 11:00 that is far enough away for a new breakfast. */
export function firstNewSlot(at: Date): Date {
  for (let day = kyivDay(at); ; day += DAY) {
    const weekday = new Date(day).getUTCDay();
    if (weekday !== 6 && weekday !== 0) continue;
    const slot = elevenOn(day);
    if (slot.getTime() - at.getTime() >= NEW_BREAKFAST) return slot;
  }
}

/** The breakfast week (Monday to Sunday in Kyiv) of a moment, as the day of its Saturday. */
export function saturdayOfWeek(at: Date): number {
  const day = kyivDay(at);
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7;
  return day + (5 - sinceMonday) * DAY;
}

/** `YYYY-MM-DD` of the Saturday one week later. */
export const nextSaturday = (saturday: number) => new Date(saturday + 7 * DAY).toISOString().slice(0, 10);
