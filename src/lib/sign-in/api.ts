import type { Locale } from "@/i18n/config";
import { requestJson } from "@/lib/request";

/** Spec 01-sign-in-screens, section 5: no answer in 20 seconds counts as no connection. */
export const REQUEST_TIMEOUT_MS = 20_000;

export type ApiAnswer = {
  status: number;
  /** The error's code, if the answer has one. */
  code: string | null;
  retryAfter: number | null;
  attemptsLeft: number | null;
  resendAfter: number | null;
  /** Only in the answer of `/verify`. */
  isNewUser: boolean;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Calls one of the auth endpoints. Sets `Accept-Language` to exactly `uk` or `en`. Returns null
 * for no connection or no answer in 20 seconds. Never logs and never reads the token.
 */
export async function postAuth(
  path: "code" | "verify" | "logout",
  lang: Locale,
  body?: Record<string, string>,
): Promise<ApiAnswer | null> {
  const answer = await requestJson(
    `/api/v1/auth/${path}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept-Language": lang },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    REQUEST_TIMEOUT_MS,
  );
  if (!answer) return null;
  const { json, error } = answer;
  return {
    status: answer.status,
    code: typeof error.code === "string" ? error.code : null,
    retryAfter: num(error.retryAfter),
    attemptsLeft: num(error.attemptsLeft),
    resendAfter: num(json.resendAfter),
    isNewUser: json.isNewUser === true,
  };
}
