import type { Locale } from "@/i18n/config";
import { ageOn, kyivToday, parseDate } from "./fields";

/** What the birth date field shows for a typed or pasted text (spec 02-profile-screens, section 5.1). */
export function formatBirthDate(text: string): string {
  let digits = "";
  for (const char of text) {
    if (/[0-9]/.test(char)) digits += char;
    // A dot after one digit of the day or the month puts a 0 before it. Any other dot is ignored.
    else if (char === "." && (digits.length === 1 || digits.length === 3)) {
      digits = `${digits.slice(0, -1)}0${digits.slice(-1)}`;
    }
  }
  digits = digits.slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join(".");
}

/** `14.05.1993` becomes `1993-05-14`. An unfinished date becomes an empty text. */
export function birthDateToIso(shown: string): string {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(shown);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

/** `1993-05-14` becomes `14.05.1993`. */
export function birthDateFromIso(iso: string): string {
  return iso.split("-").reverse().join(".");
}

/** Full years today in Kyiv, for a real date as `YYYY-MM-DD`. */
export function ageOf(iso: string): number {
  const birth = parseDate(iso);
  if (!birth) throw new Error("not a date");
  return ageOn(birth, kyivToday());
}

/** `14 травня 1993` or `14 May 1993`. */
export function birthDateInWords(iso: string, lang: Locale): string {
  return new Intl.DateTimeFormat(lang === "uk" ? "uk" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(new Date(`${iso}T00:00:00Z`))
    .replace(/\s*р\.$/, "");
}
