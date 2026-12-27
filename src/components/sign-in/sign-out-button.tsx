"use client";

import { useRef, useState } from "react";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { navigate } from "@/lib/navigate";
import { clearKept } from "@/lib/profile/kept-values";
import { postAuth } from "@/lib/sign-in/api";

/** Sign out (spec 01-sign-in-screens, section 4): 204 or 401 opens the home page. */
export function SignOutButton({ lang, disabled = false }: { lang: Locale; disabled?: boolean }) {
  const t = getTranslator(lang);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);

  async function signOut() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailed(false);
    const answer = await postAuth("logout", lang);
    if (answer?.status === 204 || answer?.status === 401) {
      clearKept();
      navigate(`/${lang}`);
      return;
    }
    running.current = false;
    setBusy(false);
    setFailed(true);
  }

  return (
    <>
      {failed && (
        <p role="alert" className="mt-3 text-center text-[13px] font-semibold text-danger">
          {t("errors.SERVICE_UNAVAILABLE")}
        </p>
      )}
      <button
        type="button"
        onClick={() => void signOut()}
        disabled={busy || disabled}
        className="mt-3 flex min-h-11 w-full items-center justify-center text-sm font-semibold underline underline-offset-4 disabled:opacity-60"
      >
        {t("account.signOut")}
      </button>
    </>
  );
}
