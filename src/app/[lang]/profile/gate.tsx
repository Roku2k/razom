import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AboutStep } from "@/components/profile/about-step";
import { IcebreakersStep } from "@/components/profile/icebreakers-step";
import { InterestsStep } from "@/components/profile/interests-step";
import { ServiceError } from "@/components/profile/service-error";
import { ReloadOnReturn } from "@/components/reload-on-return";
import type { Locale } from "@/i18n/config";
import { isProfileComplete } from "@/lib/profile/complete";
import { currentProfile } from "@/lib/profile/page-profile";

export type Step = "about" | "interests" | "icebreakers";

/** Decides on the server, for each request, what a step shows (spec 02-profile-screens, section 3). */
export async function ProfileGate({ lang, step }: { lang: Locale; step: Step }) {
  const profile = await currentProfile();
  if (!profile.ok && profile.error !== "SERVICE_UNAVAILABLE") redirect(`/${lang}/sign-up`);

  let content: ReactNode;
  if (!profile.ok) {
    content = (
      <main className="mx-auto flex min-h-dvh w-full max-w-[390px] flex-col px-6">
        <ServiceError lang={lang} />
      </main>
    );
  } else {
    // Each step gets only the values that it shows.
    const { user, photoUrl } = profile;
    if (step === "about") {
      const { id, firstName, birthDate, gender, email } = user;
      const finished = isProfileComplete(user, photoUrl !== null);
      const about = { id, firstName, birthDate, gender, photoUrl, finished };
      content = <AboutStep lang={lang} profile={user.signInMethod === "telegram" ? { ...about, email } : about} />;
    } else if (step === "interests") {
      content = <InterestsStep lang={lang} saved={user.interests} />;
    } else {
      content = <IcebreakersStep lang={lang} jobLine={user.jobLine} icebreakers={user.icebreakers} />;
    }
  }
  return (
    <>
      <ReloadOnReturn />
      {content}
    </>
  );
}
