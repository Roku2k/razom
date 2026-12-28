"use client";

import { useEffect, useRef, useState } from "react";
import { PageShell } from "@/components/page-shell";
import { primaryClass } from "@/components/profile/styles";
import { ReloadOnReturn } from "@/components/reload-on-return";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { Menu } from "./menu";
import { isGone, usePost } from "./use-post";

const boxClass = "rounded-2xl bg-surface-sunken p-4 text-[15px] leading-normal font-bold";

/** The leave page (spec 06-confirm-leave, section 7). It gets nothing about the other members. */
export function LeavePage({
  lang,
  breakfastId,
  start,
  late,
  joinAgain,
}: {
  lang: Locale;
  breakfastId: string;
  /** The day and time in words. */
  start: string;
  /** Leaving counts as a no-show. */
  late: boolean;
  /** The date from which the user can join again, in words. */
  joinAgain: string;
}) {
  const t = getTranslator(lang);
  const [warned, setWarned] = useState(late);
  const [left, setLeft] = useState<{ noShow: boolean } | null>(null);
  const { busy, failed, post } = usePost(lang);
  const doneTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (left) doneTitle.current?.focus();
  }, [left]);

  const leave = () =>
    post(`/api/v1/breakfasts/${breakfastId}/leave`, warned ? { acceptNoShow: true } : {}, ({ status, code, json }) => {
      if (status === 200) setLeft({ noShow: json.noShowRecorded === true });
      else if (code === "NO_SHOW_WARNING") setWarned(true);
      else if (code === "ALREADY_STARTED" || code === "CANNOT_LEAVE_AFTER_ARRIVAL") return "group";
      else return isGone(code) && "home";
      return true;
    });

  const week = <p className="text-sm leading-normal text-ink-muted">{t("leave.week", { date: joinAgain })}</p>;

  return (
    <PageShell lang={lang} menu={<Menu lang={lang} current="group" hasGroup={!left} />}>
      <ReloadOnReturn />
      <div className="flex flex-1 flex-col gap-4">
        {left ? (
          <>
            <h1 ref={doneTitle} tabIndex={-1} className="text-[22px] font-extrabold outline-none">
              {t("leave.done")}
            </h1>
            <p className={boxClass}>{t(left.noShow ? "leave.doneNoShow" : "leave.doneFree")}</p>
            {week}
            <a href={`/${lang}/home`} className={primaryClass}>
              {t("leave.toHome")}
            </a>
          </>
        ) : (
          <>
            <div>
              <h1 className="text-[22px] font-extrabold">{t("leave.title")}</h1>
              <p className="mt-1 text-sm text-ink-muted">{start}</p>
            </div>
            {warned ? (
              // An alert only when it appears after a tap.
              <p role={late ? undefined : "alert"} className={`${boxClass} text-danger`}>
                {t("leave.noShow")}
              </p>
            ) : (
              <p className={boxClass}>{t("leave.free")}</p>
            )}
            {week}
            <p className="text-sm leading-normal text-ink-muted">{t("leave.quiet")}</p>
            {failed && (
              <p role="alert" className="text-center text-[13px] font-semibold text-danger">
                {t("errors.SERVICE_UNAVAILABLE")}
              </p>
            )}
            <button type="button" onClick={() => void leave()} disabled={busy} className={primaryClass}>
              {busy ? t("leave.leaving") : t("leave.confirm")}
            </button>
            <a
              href={`/${lang}/group`}
              className="flex min-h-11 items-center justify-center text-sm font-semibold underline underline-offset-4"
            >
              {t("leave.stay")}
            </a>
          </>
        )}
      </div>
    </PageShell>
  );
}
