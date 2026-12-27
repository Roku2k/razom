import type { Locale } from "@/i18n/config";
import { ageOn, kyivToday, parseDate } from "./fields";

/** Keeps at most 8 digits and puts the dots. Only a new dot, from `start` to `end`, can add a 0. */
function format(text: string, start: number, end: number): string {
  let digits = "";
  for (let i = 0; i < text.length; i++) {
    if (/[0-9]/.test(text[i])) digits += text[i];
    // A dot after one digit of the day or the month puts a 0 before it. Any other dot is ignored.
    else if (text[i] === "." && i >= start && i < end && (digits.length === 1 || digits.length === 3)) {
      digits = `${digits.slice(0, -1)}0${digits.slice(-1)}`;
    }
  }
  digits = digits.slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join(".");
}

/**
 * What the birth date field shows after a change, and where the cursor is then (spec
 * 02-profile-screens, section 5.1). `before` is the text before the change, `text` and `caret` are
 * the field after it. After a paste every dot counts as new; otherwise only what was typed.
 */
export function editBirthDate(
  before: string,
  text: string,
  caret: number,
  pasted: boolean,
): { shown: string; caret: number } {
  let start = 0;
  let end = text.length;
  if (!pasted) {
    while (start < text.length && start < before.length && text[start] === before[start]) start++;
    let last = before.length;
    while (end > start && last > start && text[end - 1] === before[last - 1]) {
      end--;
      last--;
    }
  }
  return { shown: format(text, start, end), caret: format(text.slice(0, caret), start, end).length };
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
