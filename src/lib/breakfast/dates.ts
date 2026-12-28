import type { Locale } from "@/i18n/config";

/** Dates of a breakfast in words, always in Kyiv, whatever the phone says (spec 05-join-screens, section 7). */

const format = (at: Date, lang: Locale, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(lang === "uk" ? "uk" : "en-GB", { timeZone: "Europe/Kyiv", ...options }).format(at);

/** `9 січня` or `9 January`. */
const dayAndMonth = (at: Date, lang: Locale) => format(at, lang, { day: "numeric", month: "long" });

export const isSunday = (startsAt: string) => format(new Date(startsAt), "en", { weekday: "long" }) === "Sunday";

/** `Субота, 9 січня, 11:00` or `Saturday 9 January, 11:00`. */
export function startInWords(startsAt: string, lang: Locale): string {
  const at = new Date(startsAt);
  // In parts, because `Intl` versions differ on the comma after the English weekday.
  const weekday = format(at, lang, { weekday: "long" });
  const time = format(at, lang, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const start = weekday[0].toUpperCase() + weekday.slice(1) + (lang === "uk" ? "," : "");
  return `${start} ${dayAndMonth(at, lang)}, ${time}`;
}

/** For the texts with `{day}` and `{time}` (spec 06-confirm-leave, section 8): `fri`, `23:00`. */
export function dayAndTime(at: Date): { day: string; time: string } {
  return {
    day: format(at, "en", { weekday: "short" }).toLowerCase(),
    time: format(at, "en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  };
}

/** The Monday of the week of this Saturday (`YYYY-MM-DD`): `11 січня` or `11 January`. */
export function mondayInWords(saturday: string, lang: Locale): string {
  const noon = new Date(`${saturday}T10:00:00Z`);
  noon.setUTCDate(noon.getUTCDate() - 5);
  return dayAndMonth(noon, lang);
}
