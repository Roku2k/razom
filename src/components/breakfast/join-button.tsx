"use client";

import { useRef, useState } from "react";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { mondayInWords } from "@/lib/breakfast/dates";
import { navigate } from "@/lib/navigate";
import { requestJson } from "@/lib/request";
import { REQUEST_TIMEOUT_MS } from "@/lib/sign-in/api";

const HINT_ID = "join-hint";

/** The Join button (spec 05-join-screens, section 5.1). `nextAvailableWeek` is set when the weekly limit is reached. */
export function JoinButton({ lang, nextAvailableWeek }: { lang: Locale; nextAvailableWeek: string | null }) {
  const t = getTranslator(lang);
  const [week, setWeek] = useState(nextAvailableWeek);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);

  async function join() {
    if (running.current || week) return;
    running.current = true;
    setBusy(true);
    setFailed(false);
    const answer = await requestJson(
      "/api/v1/breakfasts/join",
      { method: "POST", headers: { "Accept-Language": lang } },
      REQUEST_TIMEOUT_MS,
    );
    const status = answer?.status;
    const error = answer?.error ?? {};
    // The page stays locked until the next one opens.
    if (status === 201 || (status === 409 && error.code === "ALREADY_JOINED")) return navigate(`/${lang}/group`);
    if (status === 422 && error.code === "PROFILE_INCOMPLETE") return navigate(`/${lang}/home`);
    if (status === 401 || status === 403) return navigate(`/${lang}/sign-up`);

    running.current = false;
    setBusy(false);
    if (status === 409 && error.code === "WEEKLY_LIMIT_REACHED" && typeof error.nextAvailableWeek === "string") {
      setWeek(error.nextAvailableWeek);
    } else {
      setFailed(true);
    }
  }

  return (
    <div>
      {failed && (
        <p role="alert" className="mb-3 rounded-xl bg-surface-raised p-3 text-center text-[13px] font-semibold text-danger">
          {t("errors.SERVICE_UNAVAILABLE")}
        </p>
      )}
      <button
        type="button"
        onClick={() => void join()}
        disabled={busy}
        aria-disabled={week ? true : undefined}
        aria-describedby={week ? HINT_ID : undefined}
        className={`flex min-h-14 w-full items-center justify-center rounded-2xl px-4 text-base font-extrabold ${
          week ? "cursor-not-allowed bg-ink-muted text-on-ink-muted" : "bg-sun text-ink disabled:opacity-60"
        }`}
      >
        {busy ? t("home.joining") : t("home.join")}
      </button>
      {week && (
        // A status only when it appears after a tap, not when the page opens with it.
        <p id={HINT_ID} role={nextAvailableWeek ? undefined : "status"} className="mt-3 text-center text-sm text-on-ink-muted">
          {t("home.joinAgain", { date: mondayInWords(week, lang) })}
        </p>
      )}
    </div>
  );
}
