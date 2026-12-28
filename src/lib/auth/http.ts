import { defaultLocale, type Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_PHONE"
  | "INVALID_EMAIL"
  | "NO_TELEGRAM"
  | "TOO_MANY_REQUESTS"
  | "INVALID_CODE"
  | "TOO_MANY_ATTEMPTS"
  | "CODE_EXPIRED"
  | "ACCOUNT_REMOVED"
  | "UNAUTHORIZED"
  | "SERVICE_UNAVAILABLE"
  | "BIRTHDATE_LOCKED"
  | "GENDER_LOCKED"
  | "EMAIL_LOCKED"
  | "IMAGE_TOO_SMALL"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FORMAT"
  | "NOT_FOUND"
  | "PROFILE_INCOMPLETE"
  | "ALREADY_JOINED"
  | "WEEKLY_LIMIT_REACHED"
  | "NOT_A_MEMBER"
  | "BREAKFAST_CANCELLED"
  | "ALREADY_CONFIRMED"
  | "CONFIRM_CLOSED"
  | "ALREADY_STARTED"
  | "CANNOT_LEAVE_AFTER_ARRIVAL"
  | "NO_SHOW_WARNING";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  INVALID_PHONE: 400,
  INVALID_EMAIL: 400,
  NO_TELEGRAM: 422,
  TOO_MANY_REQUESTS: 429,
  INVALID_CODE: 400,
  TOO_MANY_ATTEMPTS: 429,
  CODE_EXPIRED: 410,
  ACCOUNT_REMOVED: 403,
  UNAUTHORIZED: 401,
  SERVICE_UNAVAILABLE: 503,
  BIRTHDATE_LOCKED: 409,
  GENDER_LOCKED: 409,
  EMAIL_LOCKED: 409,
  IMAGE_TOO_SMALL: 400,
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_FORMAT: 415,
  NOT_FOUND: 404,
  PROFILE_INCOMPLETE: 422,
  ALREADY_JOINED: 409,
  WEEKLY_LIMIT_REACHED: 409,
  NOT_A_MEMBER: 403,
  BREAKFAST_CANCELLED: 409,
  ALREADY_CONFIRMED: 409,
  CONFIRM_CLOSED: 409,
  ALREADY_STARTED: 409,
  CANNOT_LEAVE_AFTER_ARRIVAL: 409,
  NO_SHOW_WARNING: 409,
};

type Extra = {
  retryAfter?: number;
  attemptsLeft?: number;
  fields?: Record<string, string>;
  nextAvailableWeek?: string;
};

/** Thrown inside a handler to stop with this answer. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly extra: Extra = {},
  ) {
    super(code);
  }
}

export const NO_STORE = { "Cache-Control": "no-store" };

/** "en" only if the header is exactly `en`, otherwise "uk" (spec 01, section 3). */
export function requestLanguage(request: Request): Locale {
  return request.headers.get("accept-language") === "en" ? "en" : defaultLocale;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function errorResponse(
  code: ErrorCode,
  locale: Locale,
  extra: Extra = {},
): Response {
  const message = getTranslator(locale)(`errors.${code}`);
  return jsonResponse({ error: { code, message, ...extra } }, STATUS[code]);
}

export function noContent(): Response {
  return new Response(null, { status: 204, headers: NO_STORE });
}

export const LOG_NOT_CONFIGURED = "Sign-in is not configured";
export const LOG_FAILED = "Sign-in failed";

/** Thrown when the database or a setting is missing. The handler logs the fixed line. */
export class NotConfiguredError extends Error {}

/**
 * Turns any thrown value into the answer, with exactly one log line for failures that
 * have none yet. Never logs the text of an exception.
 */
export function failureResponse(
  error: unknown,
  locale: Locale,
  log: (m: string) => void,
  /** Replaces both fixed lines, for features with their own (spec 02: `Profile request failed`). */
  failedLine?: string,
): Response {
  if (error instanceof ApiError) return errorResponse(error.code, locale, error.extra);
  log(failedLine ?? (error instanceof NotConfiguredError ? LOG_NOT_CONFIGURED : LOG_FAILED));
  return errorResponse("SERVICE_UNAVAILABLE", locale);
}
