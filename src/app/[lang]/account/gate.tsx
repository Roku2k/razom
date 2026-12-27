import Image from "next/image";
import { redirect } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { CheckIcon } from "@/components/profile/icons";
import { LanguageSync } from "@/components/profile/language-sync";
import { ServiceError } from "@/components/profile/service-error";
import { chipClass, primaryClass, titleClass } from "@/components/profile/styles";
import { ReloadOnReturn } from "@/components/reload-on-return";
import { SignOutButton } from "@/components/sign-in/sign-out-button";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import type { SignedInUser } from "@/lib/auth/session";
import { ageOf } from "@/lib/profile/birth-date";
import { isProfileComplete } from "@/lib/profile/complete";
import { currentProfile } from "@/lib/profile/page-profile";

type Props = { lang: Locale; user: SignedInUser; photoUrl: string | null };

/** The finished profile, as the group will see it. The phone, email and birth date stay out of the page. */
function FinishedProfile({ lang, user, photoUrl }: Props) {
  const t = getTranslator(lang);
  return (
    <>
      <div className="flex flex-1 flex-col items-center pt-8 text-center">
        {photoUrl && (
          <Image
            src={photoUrl}
            alt={t("profile.photoAlt")}
            width={104}
            height={104}
            unoptimized
            className="h-26 w-26 rounded-full object-cover"
          />
        )}
        <h1 className={`${titleClass} mt-4 max-w-full`}>
          {user.firstName}, {user.birthDate && ageOf(user.birthDate)}
        </h1>
        {user.jobLine && <p className="mt-1 max-w-full text-[15px] break-words text-ink-muted">{user.jobLine}</p>}
        <ul className="mt-4 flex flex-wrap justify-center gap-2">
          {user.interests.map((id) => (
            <li key={id} className={`${chipClass} border-sun bg-sun`}>
              {t(`interests.${id}` as "interests.running")}
            </li>
          ))}
        </ul>
        {user.icebreakers.map(({ questionId, answer }) => (
          <div key={questionId} className="mt-4 w-full rounded-2xl bg-sun-soft p-4 text-left">
            <p className="text-[13px] text-ink-muted">{t(`icebreakers.${questionId}` as "icebreakers.ask_me")}</p>
            <p className="mt-1 text-[15px] font-bold break-words">{answer}</p>
          </div>
        ))}
        <p className="mt-4 text-[13px] text-ink-muted">{t("account.asGroup")}</p>
      </div>
      {/* A plain link: every page of the profile opens with a full page load. */}
      <a href={`/${lang}/profile/about`} className={`${primaryClass} mt-8`}>
        {t("account.edit")}
      </a>
    </>
  );
}

function UnfinishedProfile({ lang, user, photoUrl }: Props) {
  const t = getTranslator(lang);
  const about = Boolean(user.firstName && user.birthDate && user.gender && user.email);
  const photo = photoUrl !== null;
  const rows = [
    { key: "rowAbout", done: about },
    { key: "rowPhoto", done: photo },
    { key: "rowInterests", done: user.interests.length >= 3 },
  ] as const;
  return (
    <>
      <div className="flex flex-1 flex-col justify-center py-6">
        <h1 className={titleClass}>{t("account.almostTitle")}</h1>
        <p className="mt-3 text-base leading-normal text-ink-muted">{t("account.almostText")}</p>
        <ul className="mt-6 flex flex-col gap-3">
          {rows.map(({ key, done }) => (
            <li key={key} className="flex min-h-14 items-center gap-3 rounded-2xl bg-surface-sunken px-4 font-semibold">
              <span
                aria-hidden="true"
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  done ? "bg-sun" : "border-2 border-dashed border-field-border"
                }`}
              >
                {done && <CheckIcon />}
              </span>
              <span>{t(`account.${key}`)}</span>
              <span className="sr-only">{done ? t("account.rowDone") : t("account.rowMissing")}</span>
            </li>
          ))}
        </ul>
      </div>
      <a href={`/${lang}/profile/${about && photo ? "interests" : "about"}`} className={primaryClass}>
        {t("account.finish")}
      </a>
    </>
  );
}

/** Decides on the server, for each request, what `/account` shows (spec 02-profile-screens, section 8). */
export async function AccountGate({ lang }: { lang: Locale }) {
  const profile = await currentProfile();
  if (!profile.ok && profile.error !== "SERVICE_UNAVAILABLE") redirect(`/${lang}/sign-up`);

  if (!profile.ok) {
    return (
      <PageShell lang={lang} languageSwitch>
        <ReloadOnReturn />
        <ServiceError lang={lang} />
      </PageShell>
    );
  }

  const { user, photoUrl } = profile;
  const Profile = isProfileComplete(user, photoUrl !== null) ? FinishedProfile : UnfinishedProfile;
  return (
    <PageShell lang={lang} languageSwitch>
      <ReloadOnReturn />
      <LanguageSync lang={lang} saved={user.language} />
      <Profile lang={lang} user={user} photoUrl={photoUrl} />
      <SignOutButton lang={lang} />
    </PageShell>
  );
}
