"use client";

import { primaryClass } from "@/components/profile/styles";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { isGone, usePost } from "./use-post";

/** After an answer the group page opens again, so the server always decides what the box says (spec 06-confirm-leave, section 5). */
export function ConfirmButton({ lang, breakfastId }: { lang: Locale; breakfastId: string }) {
  const t = getTranslator(lang);
  const { busy, failed, post } = usePost(lang);

  const confirm = () =>
    post(`/api/v1/breakfasts/${breakfastId}/confirm`, undefined, ({ status, code }) => {
      if (status === 200 || code === "ALREADY_CONFIRMED" || code === "CONFIRM_CLOSED") return "group";
      return isGone(code) && "home";
    });

  return (
    <>
      {failed && (
        <p role="alert" className="mt-1 text-[13px] font-semibold text-danger">
          {t("errors.SERVICE_UNAVAILABLE")}
        </p>
      )}
      <button type="button" onClick={() => void confirm()} disabled={busy} className={`mt-2 ${primaryClass}`}>
        {busy ? t("group.confirming") : t("group.confirm")}
      </button>
    </>
  );
}
