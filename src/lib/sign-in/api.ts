import type { Locale } from "@/i18n/config";

/** Spec 01-sign-in-screens, section 5: no answer in 20 seconds counts as no connection. */
export const REQUEST_TIMEOUT_MS = 20_000;

export type ApiAnswer = {
  status: number;
  /** The error's code, if the answer has one. */
  code: string | null;
  retryAfter: number | null;
  attemptsLeft: number | null;
  resendAfter: number | null;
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
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, REQUEST_TIMEOUT_MS);
  });
  const request = fetch(`/api/v1/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept-Language": lang },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: controller.signal,
  })
    .then(async (response): Promise<ApiAnswer> => {
      let json: unknown = null;
      try {
        json = await response.json();
      } catch {
        // No body, or not JSON.
      }
      const root = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
      const error = (root.error && typeof root.error === "object" ? root.error : {}) as Record<
        string,
        unknown
      >;
      return {
        status: response.status,
        code: typeof error.code === "string" ? error.code : null,
        retryAfter: num(error.retryAfter),
        attemptsLeft: num(error.attemptsLeft),
        resendAfter: num(root.resendAfter),
      };
    })
    .catch(() => null);
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
