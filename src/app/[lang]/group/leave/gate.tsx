import { redirect } from "next/navigation";
import { LeavePage } from "@/components/breakfast/leave-page";
import { PageShell } from "@/components/page-shell";
import { ServiceError } from "@/components/profile/service-error";
import { ReloadOnReturn } from "@/components/reload-on-return";
import type { Locale } from "@/i18n/config";
import { now } from "@/lib/auth/clock";
import { mondayInWords, startInWords } from "@/lib/breakfast/dates";
import { canLeave, phaseOf } from "@/lib/breakfast/phase";
import { signedInPage } from "../../signed-in-page";

/** Decides on the server, for each request, what `/group/leave` shows (spec 06-confirm-leave, section 7). */
export async function LeaveGate({ lang }: { lang: Locale }) {
  const page = await signedInPage(lang);
  if (!page) {
    return (
      <PageShell lang={lang}>
        <ReloadOnReturn />
        <ServiceError lang={lang} />
      </PageShell>
    );
  }
  const { breakfast, nextAvailableWeek } = page;
  // With an upcoming breakfast the week is always used, so the date is there.
  if (!breakfast || !nextAvailableWeek) redirect(`/${lang}/home`);

  const startsAt = new Date(breakfast.startsAt);
  const at = now();
  if (!canLeave(breakfast.myStatus, startsAt, at)) redirect(`/${lang}/group`);
  return (
    <LeavePage
      lang={lang}
      breakfastId={breakfast.id}
      start={startInWords(breakfast.startsAt, lang)}
      late={phaseOf(breakfast.myStatus, startsAt, at) === "late"}
      joinAgain={mondayInWords(nextAvailableWeek, lang)}
    />
  );
}
