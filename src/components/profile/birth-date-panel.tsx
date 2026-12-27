"use client";

import { useEffect, useRef } from "react";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { ageOf, birthDateInWords } from "@/lib/profile/birth-date";
import { linkClass, primaryClass } from "./styles";

const TITLE_ID = "birth-date-panel-title";

/** The last check of the birth date before it is saved for good (section 5.2). */
export function BirthDatePanel({
  lang,
  birthDate,
  saving,
  onYes,
  onNo,
}: {
  lang: Locale;
  /** `YYYY-MM-DD` */
  birthDate: string;
  saving: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const t = getTranslator(lang);
  const panel = useRef<HTMLDivElement>(null);

  // The focus starts in the panel. While saving both buttons are disabled, so the panel holds it.
  useEffect(() => panel.current?.focus(), [saving]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (!saving) onNo();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const buttons = [...panel.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.shiftKey ? (index <= 0 ? buttons.length - 1 : index - 1) : (index + 1) % buttons.length;
      event.preventDefault();
      (buttons[next] ?? panel.current).focus();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [saving, onNo]);

  return (
    <div
      className="fixed inset-0 flex items-end justify-center overflow-y-auto bg-ink/50"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onNo();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        tabIndex={-1}
        className="w-full max-w-[390px] rounded-t-3xl bg-surface-raised px-6 pt-7 pb-5 outline-none"
      >
        <h2 id={TITLE_ID} className="text-[22px] leading-tight font-extrabold tracking-[-0.02em]">
          {t("profile.checkTitle")}
        </h2>
        <div className="mt-4 rounded-2xl bg-sun-tint p-4 text-center">
          <p className="text-[22px] font-extrabold">{birthDateInWords(birthDate, lang)}</p>
          <p className="mt-1 text-sm">{t("profile.checkAge", { age: ageOf(birthDate) })}</p>
        </div>
        <p className="mt-4 text-[15px] text-ink-muted">{t("profile.checkText")}</p>
        <button type="button" disabled={saving} onClick={onYes} className={`${primaryClass} mt-4`}>
          {saving ? t("profile.saving") : t("profile.checkYes")}
        </button>
        <button type="button" disabled={saving} onClick={onNo} className={linkClass}>
          {t("profile.checkNo")}
        </button>
      </div>
    </div>
  );
}
