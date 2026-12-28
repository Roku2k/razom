import { redirect } from "next/navigation";
import { ConfirmBox } from "@/components/breakfast/confirm-box";
import { MemberPhoto, MemberPhotos } from "@/components/breakfast/member-photos";
import { Menu } from "@/components/breakfast/menu";
import { PageShell } from "@/components/page-shell";
import { ServiceError } from "@/components/profile/service-error";
import { ReloadOnReturn } from "@/components/reload-on-return";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { now } from "@/lib/auth/clock";
import { isSunday, startInWords } from "@/lib/breakfast/dates";
import { canLeave, phaseOf } from "@/lib/breakfast/phase";
import type { Breakfast, Member } from "@/lib/breakfast/read";
import { INTERESTS } from "@/lib/profile/lists";
import { signedInPage } from "../signed-in-page";

const NEEDED = 3;

/** The interests that all members have, in the order of the list of the profile. */
function sharedInterests(members: Member[]): string[] {
  if (members.length < 2) return [];
  return INTERESTS.filter(({ id }) => members.every((m) => m.interests.includes(id))).map(({ id }) => id);
}

/** From the 24 h check on nobody can join, so nothing says that people are missing (spec 07-checks, section 8). */
function badge(status: string, needed: number) {
  if (status === "forming") return needed > 0 ? "group.looking" : "group.forming";
  return status === "scheduled" ? "group.waiting" : "group.on";
}

function BreakfastCard({ lang, breakfast }: { lang: Locale; breakfast: Breakfast }) {
  const t = getTranslator(lang);
  const { startsAt, status, members } = breakfast;
  const needed = status === "forming" ? NEEDED - members.length : 0;
  return (
    <section className="mt-5 flex flex-col gap-4 rounded-3xl bg-ink p-6 text-on-ink">
      <p className="self-start rounded-full bg-sun px-2.5 py-1.5 text-xs font-extrabold text-ink">
        {t(badge(status, needed))}
      </p>
      <div>
        <h2 className="text-[22px] leading-tight font-extrabold tracking-[-0.02em]">{startInWords(startsAt, lang)}</h2>
        <p className="mt-1 text-[15px] text-on-ink-muted">{t("home.place")}</p>
      </div>
      <MemberPhotos breakfast={breakfast} size="large" />
      <div className="text-[15px]">
        <p className="font-extrabold">{t("group.count", { count: members.length })}</p>
        {needed > 0 && <p className="mt-0.5 text-on-ink-muted">{t("group.needed", { count: needed })}</p>}
      </div>
    </section>
  );
}

function MemberCard({ lang, member }: { lang: Locale; member: Member }) {
  const t = getTranslator(lang);
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-surface-sunken p-4">
      <div className="flex items-center gap-3">
        <MemberPhoto url={member.photoUrl} alt={member.firstName ?? ""} className="h-14 w-14 shrink-0" />
        <div className="min-w-0">
          <h3 className="font-extrabold break-words">{member.isMe ? t("group.you") : `${member.firstName}, ${member.age}`}</h3>
          {member.jobLine && <p className="text-[13px] break-words text-ink-muted">{member.jobLine}</p>}
        </div>
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {member.interests.map((id) => (
          <li key={id} className="rounded-full bg-sun-tint px-3 py-1 text-[13px] font-semibold">
            {t(`interests.${id}` as "interests.running")}
          </li>
        ))}
      </ul>
      {member.icebreakers.map(({ questionId, answer }) => (
        <div key={questionId} className="rounded-xl bg-sun-soft p-3">
          <p className="text-[13px] text-ink-muted">{t(`icebreakers.${questionId}` as "icebreakers.ask_me")}</p>
          <p className="mt-0.5 text-sm font-bold break-words">{answer}</p>
        </div>
      ))}
    </li>
  );
}

/** Decides on the server, for each request, what `/group` shows (spec 05-join-screens, section 6). */
export async function GroupGate({ lang }: { lang: Locale }) {
  const page = await signedInPage(lang);
  if (!page) {
    return (
      <PageShell lang={lang}>
        <ReloadOnReturn />
        <ServiceError lang={lang} />
      </PageShell>
    );
  }
  const { breakfast } = page;
  if (!breakfast) redirect(`/${lang}/home`);

  const t = getTranslator(lang);
  const at = now();
  const startsAt = new Date(breakfast.startsAt);
  const shared = sharedInterests(breakfast.members).map((id) => t(`interests.${id}` as "interests.running"));
  const list = new Intl.ListFormat(lang === "uk" ? "uk" : "en-GB", { type: "conjunction" });
  // The interests are bold, so the text around them is taken apart.
  const [before, after] = t("group.shared", { interests: "\n" }).split("\n");
  return (
    <PageShell lang={lang} menu={<Menu lang={lang} current="group" hasGroup />}>
      <ReloadOnReturn />
      <div className="flex-1">
        <h1 className="text-[22px] font-extrabold">
          {t(isSunday(breakfast.startsAt) ? "group.titleSunday" : "group.titleSaturday")}
        </h1>
        <BreakfastCard lang={lang} breakfast={breakfast} />
        <ConfirmBox lang={lang} breakfast={breakfast} phase={phaseOf(breakfast.myStatus, startsAt, at)} />
        {shared.length > 0 && (
          <p className="mt-4 rounded-2xl bg-sun-tint px-4 py-3 text-sm">
            {before}
            <strong className="font-extrabold">{list.format(shared)}</strong>
            {after}
          </p>
        )}
        <h2 className="mt-6 text-[15px] font-extrabold">{t("group.members")}</h2>
        <ul className="mt-3 flex flex-col gap-3">
          {breakfast.members.map((member) => (
            <MemberCard key={member.memberId} lang={lang} member={member} />
          ))}
        </ul>
        {breakfast.status === "forming" && breakfast.members.length === 1 && (
          <p className="mt-4 text-center text-[13px] text-ink-muted">{t("group.alone")}</p>
        )}
        {canLeave(breakfast.myStatus, startsAt, at) && (
          <a
            href={`/${lang}/group/leave`}
            className="mt-4 flex min-h-11 items-center justify-center text-sm font-semibold underline underline-offset-4"
          >
            {t("group.leave")}
          </a>
        )}
      </div>
    </PageShell>
  );
}
