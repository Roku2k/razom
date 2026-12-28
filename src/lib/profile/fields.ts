import { normalizeAddress } from "@/lib/auth/validate";
import { now } from "@/lib/auth/clock";
import { ICEBREAKER_ID_SET, INTEREST_IDS } from "./lists";

export const PROFILE_FIELDS = [
  "firstName",
  "birthDate",
  "gender",
  "email",
  "interests",
  "jobLine",
  "icebreakers",
  "language",
] as const;

/** `error` is the message key under `fieldErrors.` or `errors.`. */
export type FieldProblem = { field: string; key: string };

export type Changes = {
  firstName?: string;
  birthDate?: string;
  gender?: "female" | "male";
  email?: string;
  interests?: string[];
  jobLine?: string | null;
  icebreakers?: { questionId: string; answer: string }[];
  language?: "uk" | "en";
};

/** Control characters that are not whitespace, and lone surrogates. */
const UNSAFE = /(?!\s)\p{Cc}|\p{Cs}/gu;

/** Unsafe characters go, then NFC, then every run of whitespace becomes one space, then trimmed (spec 02, 4.1). */
export function tidy(text: string): string {
  return text.replace(UNSAFE, "").normalize("NFC").replace(/\s+/g, " ").trim();
}

const length = (text: string) => [...text].length;
const NAME = /^\p{L}[\p{L}\p{M} '’ʼ.-]*$/u;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The date in Europe/Kyiv as [year, month, day]. */
export function kyivDate(at: Date): [number, number, number] {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Kyiv",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return [get("year"), get("month"), get("day")];
}

/** Today in Europe/Kyiv, from the clock that tests can set. */
export const kyivToday = () => kyivDate(now());

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** A real date as [y, m, d], or null. */
export function parseDate(text: string): [number, number, number] | null {
  const m = DATE.exec(text);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(2000, mo - 1, d));
  check.setUTCFullYear(y);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return [y, mo, d];
}

/** Full years. Born on 29 February: the birthday is 1 March in other years. */
export function ageOn(birth: [number, number, number], today: [number, number, number]): number {
  const [by, bm, bd] = birth;
  const [ty, tm, td] = today;
  const [m, d] = bm === 2 && bd === 29 && !isLeap(ty) ? [3, 1] : [bm, bd];
  return ty - by - (tm < m || (tm === m && td < d) ? 1 : 0);
}

export type BirthDateCheck = "ok" | "birthDate" | "age";

/** `birthDate` = not a real date or in the future; `age` = outside 20–45. */
export function checkBirthDate(value: unknown): BirthDateCheck {
  if (typeof value !== "string") return "birthDate";
  const birth = parseDate(value);
  if (!birth) return "birthDate";
  const today = kyivToday();
  if (value > `${today[0]}-${String(today[1]).padStart(2, "0")}-${String(today[2]).padStart(2, "0")}`) {
    return "birthDate";
  }
  const age = ageOn(birth, today);
  return age >= 20 && age <= 45 ? "ok" : "age";
}

/**
 * Checks everything that does not need the saved profile. The age is not checked here: for the
 * birth date that is saved already it is skipped (FR-02.2). `birthDateOk` says the format is fine.
 */
export function validateChanges(body: Record<string, unknown>): {
  changes: Changes;
  problems: FieldProblem[];
  birthDateOk: boolean;
} {
  const changes: Changes = {};
  const problems: FieldProblem[] = [];
  const bad = (field: string, key: string) => problems.push({ field, key });
  let birthDateOk = false;

  if (Object.hasOwn(body, "firstName")) {
    const v = body.firstName;
    const t = typeof v === "string" ? tidy(v) : null;
    if (t !== null && length(t) >= 1 && length(t) <= 50 && NAME.test(t)) changes.firstName = t;
    else bad("firstName", "fieldErrors.firstName");
  }
  if (Object.hasOwn(body, "birthDate")) {
    const v = body.birthDate;
    if (typeof v === "string" && checkBirthDate(v) !== "birthDate") {
      changes.birthDate = v;
      birthDateOk = true;
    } else {
      bad("birthDate", "fieldErrors.birthDate");
    }
  }
  if (Object.hasOwn(body, "gender")) {
    const v = body.gender;
    if (v === "female" || v === "male") changes.gender = v;
    else bad("gender", "fieldErrors.gender");
  }
  if (Object.hasOwn(body, "email")) {
    try {
      changes.email = normalizeAddress("email", { email: body.email }).address;
    } catch {
      bad("email", "errors.INVALID_EMAIL");
    }
  }
  if (Object.hasOwn(body, "interests")) {
    const v = body.interests;
    if (
      Array.isArray(v) &&
      v.length >= 3 &&
      v.length <= 7 &&
      v.every((i) => typeof i === "string" && INTEREST_IDS.has(i)) &&
      new Set(v).size === v.length
    ) {
      changes.interests = v as string[];
    } else {
      bad("interests", "fieldErrors.interests");
    }
  }
  if (Object.hasOwn(body, "jobLine")) {
    const v = body.jobLine;
    const t = v === null ? "" : typeof v === "string" ? tidy(v) : null;
    if (t !== null && length(t) <= 80) changes.jobLine = t === "" ? null : t;
    else bad("jobLine", "fieldErrors.jobLine");
  }
  if (Object.hasOwn(body, "icebreakers")) {
    const v = body.icebreakers;
    const list: { questionId: string; answer: string }[] = [];
    let ok = Array.isArray(v) && v.length <= 2;
    if (ok) {
      for (const item of v as unknown[]) {
        const o = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : null;
        const answer = o && typeof o.answer === "string" ? tidy(o.answer) : "";
        if (
          !o ||
          typeof o.questionId !== "string" ||
          !ICEBREAKER_ID_SET.has(o.questionId) ||
          length(answer) < 1 ||
          length(answer) > 120
        ) {
          ok = false;
          break;
        }
        list.push({ questionId: o.questionId, answer });
      }
    }
    if (ok && new Set(list.map((i) => i.questionId)).size === list.length) changes.icebreakers = list;
    else bad("icebreakers", "fieldErrors.icebreakers");
  }
  if (Object.hasOwn(body, "language")) {
    const v = body.language;
    if (v === "uk" || v === "en") changes.language = v;
    else bad("language", "errors.VALIDATION_ERROR");
  }
  return { changes, problems, birthDateOk };
}
