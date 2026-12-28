import { phaseTitle } from "@/components/breakfast/confirm-box";
import { JoinButton } from "@/components/breakfast/join-button";
import { MemberPhotos } from "@/components/breakfast/member-photos";
import { Menu } from "@/components/breakfast/menu";
import { PageShell } from "@/components/page-shell";
import { CheckIcon } from "@/components/profile/icons";
import { LanguageSync } from "@/components/profile/language-sync";
import { ServiceError } from "@/components/profile/service-error";
import { primaryClass, titleClass } from "@/components/profile/styles";
import { ReloadOnReturn } from "@/components/reload-on-return";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { now } from "@/lib/auth/clock";
import { dayAndTime, startInWords } from "@/lib/breakfast/dates";
import { isConfirmed, phaseOf } from "@/lib/breakfast/phase";
import type { Notice, PageBreakfast } from "@/lib/breakfast/page-breakfast";
import type { Breakfast } from "@/lib/breakfast/read";
import { signedInPage } from "../signed-in-page";

function JoinCard({ lang, nextAvailableWeek }: { lang: Locale; nextAvailableWeek: string | null }) {
  const t = getTranslator(lang);
  return (
    <section className="mt-5 flex flex-col gap-4 rounded-3xl bg-ink p-6 text-on-ink">
      <h2 className={titleClass}>{t("home.joinTitle")}</h2>
      <p className="text-[15px] leading-normal text-on-ink-muted">{t("home.joinText")}</p>
      <JoinButton lang={lang} nextAvailableWeek={nextAvailableWeek} />
    </section>
  );
}

const REASONS = {
  NOT_ENOUGH_JOINED: "home.cancelledJoined",
  NOT_ENOUGH_CONFIRMED: "home.cancelledConfirmed",
  NO_WOMEN: "home.cancelledMix",
} as const;

/** What happened to the last breakfast (spec 07-checks, section 7). */
function NoticeBox({ lang, notice }: { lang: Locale; notice: Notice }) {
  const t = getTranslator(lang);
  const cancelled = notice.kind === "cancelled";
  const reason = cancelled ? REASONS[notice.reason as keyof typeof REASONS] : undefined;
  const texts = cancelled
    ? [reason && t(reason), t("home.cancelledFree")]
    : [t("home.lostSpotText", dayAndTime(new Date(notice.confirmDeadline)))];
  return (
    <section className="mt-5 flex flex-col gap-1.5 rounded-2xl border-[1.5px] border-sun bg-sun-soft p-4">
      <h2 className="text-lg leading-tight font-extrabold">{t(cancelled ? "home.cancelled" : "home.lostSpot")}</h2>
      <p className="text-sm font-bold">{startInWords(notice.startsAt, lang)}</p>
      {texts.map((text) => text && (
        <p key={text} className="text-sm leading-normal text-ink-muted">
          {text}
        </p>
      ))}
    </section>
  );
}

/** Another breakfast after a cancellation. The button is the usual one. */
function OfferCard({ lang, offer }: { lang: Locale; offer: NonNullable<PageBreakfast["offer"]> }) {
  const t = getTranslator(lang);
  return (
    <section className="mt-5 flex flex-col gap-4 rounded-3xl bg-ink p-6 text-on-ink">
      <h2 className="text-sm font-bold text-on-ink-muted">{t("home.offer")}</h2>
      <div>
        <p className="text-[22px] leading-tight font-extrabold tracking-[-0.02em]">{startInWords(offer.startsAt, lang)}</p>
        <p className="mt-1 text-[15px] text-on-ink-muted">{t("group.count", { count: offer.count })}</p>
      </div>
      <JoinButton lang={lang} nextAvailableWeek={null} />
    </section>
  );
}

function JoinedCard({ lang, breakfast }: { lang: Locale; breakfast: Breakfast }) {
  const t = getTranslator(lang);
  const phase = phaseOf(breakfast.myStatus, new Date(breakfast.startsAt), now());
  return (
    <section className="mt-5 flex flex-col gap-4 rounded-3xl bg-surface-sunken p-5">
      <p className="flex items-center gap-2 text-sm font-bold text-success">
        <CheckIcon />
        {t("home.joined")}
      </p>
      <div>
        <h2 className="text-[22px] leading-tight font-extrabold tracking-[-0.02em]">{startInWords(breakfast.startsAt, lang)}</h2>
        <p className="mt-1 text-sm text-ink-muted">{t("home.place")}</p>
      </div>
      <p className={`text-[15px] font-extrabold ${isConfirmed(phase) ? "text-success" : ""}`}>
        {phaseTitle(lang, phase, breakfast)}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <MemberPhotos breakfast={breakfast} size="small" />
        <p className="text-sm font-bold">{t("group.count", { count: breakfast.members.length })}</p>
      </div>
      <a href={`/${lang}/group`} className={primaryClass}>
        {t("home.seeGroup")}
      </a>
    </section>
  );
}

/** Decides on the server, for each request, what `/home` shows (spec 05-join-screens, section 5). */
export async function HomeGate({ lang }: { lang: Locale }) {
  const page = await signedInPage(lang);
  if (!page) {
    return (
      <PageShell lang={lang}>
        <ReloadOnReturn />
        <ServiceError lang={lang} />
      </PageShell>
    );
  }

  const t = getTranslator(lang);
  const { user, breakfast, nextAvailableWeek, notice, offer } = page;
  return (
    <PageShell lang={lang} menu={<Menu lang={lang} current="home" hasGroup={breakfast !== null} />}>
      <ReloadOnReturn />
      <LanguageSync lang={lang} saved={user.language} />
      <div className="flex-1">
        <p className="text-[13px] text-ink-muted">{t("home.city")}</p>
        <h1 className="text-[22px] font-extrabold break-words">{t("home.hello", { name: user.firstName ?? "" })}</h1>
        {notice && <NoticeBox lang={lang} notice={notice} />}
        {breakfast ? (
          <JoinedCard lang={lang} breakfast={breakfast} />
        ) : offer ? (
          <OfferCard lang={lang} offer={offer} />
        ) : (
          <JoinCard lang={lang} nextAvailableWeek={nextAvailableWeek} />
        )}
        <h2 className="mt-6 text-[15px] font-extrabold">{t("home.howTitle")}</h2>
        <ol className="mt-3 rounded-2xl bg-surface-sunken px-4 py-2">
          {(["how1", "how2", "how3"] as const).map((key, i) => (
            <li key={key} className="flex items-center gap-3 py-2.5 text-sm leading-snug">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sun-tint text-[13px] font-extrabold"
              >
                {i + 1}
              </span>
              <span>{t(`home.${key}`)}</span>
            </li>
          ))}
        </ol>
      </div>
    </PageShell>
  );
}
