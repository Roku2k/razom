import type { ReactNode } from "react";
import { ChevronIcon } from "@/components/sign-in/icons";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { navigate } from "@/lib/navigate";
import { titleClass } from "./styles";

type Props = {
  lang: Locale;
  step: 1 | 2 | 3;
  title: string;
  text: string;
  /** The address that the back button opens. */
  back: string;
  saving: boolean;
  /** True while a panel covers the page, so that nothing behind it can be used. */
  covered?: boolean;
  onSubmit: () => void;
  children: ReactNode;
  /** The error above the main button, the button and what follows. */
  footer: ReactNode;
};

/** The frame of the three steps: back button, progress bar and "1 of 3". No language switch. */
export function StepFrame({ lang, step, title, text, back, saving, covered, onSubmit, children, footer }: Props) {
  const t = getTranslator(lang);
  return (
    <main
      inert={covered}
      className="mx-auto flex min-h-dvh w-full max-w-[390px] flex-col px-6 pt-6 pb-7"
    >
      <div className="flex items-center gap-3.5">
        <button
          type="button"
          aria-label={t("profile.back")}
          disabled={saving}
          onClick={() => navigate(back)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-sunken disabled:opacity-60"
        >
          <ChevronIcon />
        </button>
        <div aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken">
          <div className="h-full rounded-full bg-sun" style={{ width: `${(step / 3) * 100}%` }} />
        </div>
        <span className="text-[13px] font-semibold text-ink-muted">{t("profile.step", { step })}</span>
      </div>
      <form
        noValidate
        className="flex flex-1 flex-col pt-6"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <h1 className={titleClass}>{title}</h1>
        <p className="mt-2 text-[15px] leading-normal text-ink-muted">{text}</p>
        <fieldset disabled={saving} className="mt-5 flex min-w-0 flex-col gap-5">
          {children}
        </fieldset>
        <div className="mt-auto pt-8">{footer}</div>
      </form>
    </main>
  );
}
