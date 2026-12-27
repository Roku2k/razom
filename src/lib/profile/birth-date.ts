import type { Locale } from "@/i18n/config";
import { ageOn, kyivToday, parseDate } from "./fields";

/** 8 digits as `14.05.1993`; fewer digits as far as they go. */
function withDots(digits: string): string {
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join(".");
}

const digitsOf = (text: string) => text.replace(/[^0-9]/g, "");

/** `forward` is the Delete key; `autofill` is the browser filling in the whole field. */
export type BirthDateChange = "typing" | "forward" | "paste" | "autofill";

/**
 * What the birth date field shows after a change, and where the cursor is then (spec
 * 02-profile-screens, section 5.1). `before` is the text before the change; `text` and `cursor` are
 * the field after it.
 */
export function editBirthDate(
  before: string,
  text: string,
  cursor: number,
  change: BirthDateChange,
): { shown: string; cursor: number } {
  // The new text is what stands between the unchanged start and the cursor.
  let start = 0;
  let after = "";
  if (change !== "autofill") {
    after = text.slice(cursor);
    const longest = Math.min(cursor, before.length - after.length);
    while (start < longest && text[start] === before[start]) start++;
  }
  const added = text.slice(start, change === "autofill" ? text.length : cursor);
  const right = digitsOf(after);
  // A dot typed in the middle is ignored.
  const dotsCount = change !== "typing" || right === "";

  let left = digitsOf(text.slice(0, start));
  for (const char of added) {
    if (left.length + right.length >= 8) break;
    if (/[0-9]/.test(char)) left += char;
    // A dot after one digit of the day or the month puts a 0 before it. Any other dot is ignored.
    else if (char === "." && dotsCount && (left.length === 1 || left.length === 3)) {
      left = `${left.slice(0, -1)}0${left.slice(-1)}`;
    }
  }
  const shown = withDots(left + right);
  const place = withDots(left).length;
  // Delete right before a dot removes only the dot, which comes back: the cursor steps over it.
  return { shown, cursor: change === "forward" && shown === before ? place + 1 : place };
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
