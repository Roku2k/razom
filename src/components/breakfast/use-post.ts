"use client";

import { useRef, useState } from "react";
import type { Locale } from "@/i18n/config";
import { navigate } from "@/lib/navigate";
import { requestJson } from "@/lib/request";
import { REQUEST_TIMEOUT_MS } from "@/lib/sign-in/api";

type Answer = { status: number; code: unknown; json: Record<string, unknown> };
/** A page to open (`home`), or true if the answer was shown, or false for the general error. */
type Result = "home" | "group" | boolean;

/** One request at a time, for the buttons of spec 06-confirm-leave. */
export function usePost(lang: Locale) {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function post(url: string, body: object | undefined, onAnswer: (answer: Answer) => Result) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailed(false);
    const headers: Record<string, string> = { "Accept-Language": lang };
    if (body) headers["Content-Type"] = "application/json";
    const init = { method: "POST", headers, body: body && JSON.stringify(body) };
    const answer = await requestJson(url, init, REQUEST_TIMEOUT_MS);
    const code = answer?.error.code;
    // The button stays locked until the next page opens.
    if (answer && (answer.status === 401 || code === "ACCOUNT_REMOVED")) return navigate(`/${lang}/sign-up`);
    const result = answer ? onAnswer({ status: answer.status, code, json: answer.json }) : false;
    if (typeof result === "string") return navigate(`/${lang}/${result}`);

    running.current = false;
    setBusy(false);
    setFailed(!result);
  }

  return { busy, failed, post };
}

/** Answers after which the breakfast is not the user's any more. */
export const isGone = (code: unknown) => code === "NOT_FOUND" || code === "NOT_A_MEMBER" || code === "BREAKFAST_CANCELLED";
