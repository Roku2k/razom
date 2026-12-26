import { getTranslator } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import { ApiError, NotConfiguredError } from "./http";
import type { Flow } from "./validate";

export const SEND_TIMEOUT_MS = 10_000;
const DEFAULT_FROM = "Razom <onboarding@resend.dev>";

export function flowKey(flow: Flow): string {
  const key = flow === "telegram" ? process.env.TELEGRAM_GATEWAY_TOKEN : process.env.RESEND_API_KEY;
  if (!key?.trim()) throw new NotConfiguredError();
  return key.trim();
}

/** fetch with a 10 second limit and no retry. Any failure to get an answer is "TIMEOUT". */
async function timedFetch(
  doFetch: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response | "TIMEOUT"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    return await doFetch(url, { ...init, signal: controller.signal });
  } catch {
    return "TIMEOUT";
  } finally {
    clearTimeout(timer);
  }
}

/** Logs one line and throws the answer, or returns when the code was sent. */
export async function sendTelegram(
  doFetch: typeof fetch,
  log: (m: string) => void,
  phone: string,
  code: string,
): Promise<void> {
  const res = await timedFetch(doFetch, "https://gatewayapi.telegram.org/sendVerificationMessage", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${flowKey("telegram")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ phone_number: phone, code, ttl: 120 }),
  });
  if (res === "TIMEOUT") {
    log("Telegram send failed: TIMEOUT");
    throw new ApiError("SERVICE_UNAVAILABLE");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Unreadable answer: handled as UNKNOWN below.
  }
  const body = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  if (body.ok === true) return;
  const error =
    typeof body.error === "string" && /^[A-Z0-9_]{1,64}$/.test(body.error) ? body.error : "UNKNOWN";
  log(`Telegram send failed: ${error}`);
  if (error === "PHONE_NUMBER_NOT_FOUND" || error === "PHONE_NUMBER_NOT_AVAILABLE") {
    throw new ApiError("NO_TELEGRAM");
  }
  if (error === "PHONE_NUMBER_INVALID") throw new ApiError("INVALID_PHONE");
  throw new ApiError("SERVICE_UNAVAILABLE");
}

export async function sendEmail(
  doFetch: typeof fetch,
  log: (m: string) => void,
  locale: Locale,
  to: string,
  code: string,
): Promise<void> {
  const t = getTranslator(locale);
  const res = await timedFetch(doFetch, "https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${flowKey("email")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM?.trim() || DEFAULT_FROM,
      to,
      // The code is passed as text, so 0042 keeps its zeros.
      subject: t("codeEmail.subject", { code }),
      text: t("codeEmail.text", { code }),
    }),
  });
  if (res === "TIMEOUT") {
    log("Email send failed: TIMEOUT");
    throw new ApiError("SERVICE_UNAVAILABLE");
  }
  if (res.status < 200 || res.status >= 300) {
    log(`Email send failed: ${res.status}`);
    throw new ApiError("SERVICE_UNAVAILABLE");
  }
}
