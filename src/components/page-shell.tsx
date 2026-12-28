import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { LanguageSwitch } from "./language-switch";

export const buttonClass =
  "flex h-14 w-full items-center justify-center rounded-2xl bg-ink text-base font-bold text-on-ink";

/** Shared page frame: optional leading item top left, optional language switch top right, content at most 390 px wide, scrolls on low screens. */
export function PageShell({
  lang,
  leading,
  languageSwitch = false,
  menu,
  children,
}: {
  lang: Locale;
  /** Something at the top left, such as a back button. */
  leading?: ReactNode;
  /** Only the home page and `/account` have the switch (spec 14-languages, section 3.2). */
  languageSwitch?: boolean;
  /** The menu at the bottom (spec 05-join-screens, section 4). */
  menu?: ReactNode;
  children: ReactNode;
}) {
  const t = getTranslator(lang);
  return (
    <main className={`mx-auto flex min-h-dvh w-full max-w-[390px] flex-col px-6 pt-6 ${menu ? "" : "pb-7"}`}>
      {(leading || languageSwitch) && (
        <div className={`flex items-center ${leading ? "justify-between" : "justify-end"}`}>
          {leading}
          {languageSwitch && (
            <LanguageSwitch
              locale={lang}
              label={t("language.label")}
              names={{ uk: t("language.uk"), en: t("language.en") }}
              shortNames={{ uk: t("language.ukShort"), en: t("language.enShort") }}
            />
          )}
        </div>
      )}
      {children}
      {menu}
    </main>
  );
}
