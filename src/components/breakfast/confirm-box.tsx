import { CheckIcon } from "@/components/profile/icons";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { dayAndTime } from "@/lib/breakfast/dates";
import { isConfirmed, type Phase } from "@/lib/breakfast/phase";
import type { Breakfast } from "@/lib/breakfast/read";
import { FREE_LEAVE_ENDS } from "@/lib/breakfast/time";
import { ConfirmButton } from "./confirm-button";

/** The title of the box, also shown on `/home` (spec 06-confirm-leave, sections 5 and 6). */
export function phaseTitle(lang: Locale, phase: Phase, breakfast: Breakfast): string {
  const t = getTranslator(lang);
  if (phase === "confirm") return t("group.confirmBy", dayAndTime(new Date(breakfast.confirmDeadline)));
  return t(phase === "closed" ? "group.confirmClosed" : "group.confirmed");
}

export function ConfirmBox({ lang, breakfast, phase }: { lang: Locale; breakfast: Breakfast; phase: Phase }) {
  const t = getTranslator(lang);
  const freeUntil = dayAndTime(new Date(new Date(breakfast.startsAt).getTime() - FREE_LEAVE_ENDS));
  const text = {
    confirm: t("group.confirmWhy"),
    closed: t("group.confirmClosedText"),
    free: t("group.leaveFreeUntil", freeUntil),
    late: t("group.leaveIsNoShow"),
    fixed: null,
  }[phase];

  return (
    <section className="mt-4 flex flex-col gap-1.5 rounded-2xl border-[1.5px] border-sun bg-sun-soft p-4">
      <h2 className={`flex items-center gap-2 text-[15px] font-extrabold ${isConfirmed(phase) ? "text-success" : ""}`}>
        {isConfirmed(phase) && <CheckIcon />}
        {phaseTitle(lang, phase, breakfast)}
      </h2>
      {text && <p className="text-sm leading-normal text-ink-muted">{text}</p>}
      {phase === "confirm" && <ConfirmButton lang={lang} breakfastId={breakfast.id} />}
    </section>
  );
}
