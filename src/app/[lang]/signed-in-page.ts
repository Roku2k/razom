import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/config";
import type { SignedInUser } from "@/lib/auth/session";
import { currentBreakfast, type PageBreakfast } from "@/lib/breakfast/page-breakfast";
import { isProfileComplete } from "@/lib/profile/complete";
import { currentProfile } from "@/lib/profile/page-profile";

export type SignedInPage = { user: SignedInUser; photoUrl: string | null } & PageBreakfast;

/** The first step where something is missing (spec 02-profile-screens, section 8). */
function missingStep({ firstName, birthDate, gender, email }: SignedInUser, photoUrl: string | null) {
  return firstName && birthDate && gender && email && photoUrl ? "interests" : "about";
}

/**
 * What `/home`, `/group` and `/account` need (spec 05-join-screens, section 3). Sends everyone without a
 * finished profile away. Null when something cannot be read: the page then shows only the 503 text.
 */
export async function signedInPage(lang: Locale): Promise<SignedInPage | null> {
  const profile = await currentProfile();
  if (!profile.ok) {
    if (profile.error === "SERVICE_UNAVAILABLE") return null;
    redirect(`/${lang}/sign-up`);
  }
  const { user, photoUrl } = profile;
  if (!isProfileComplete(user, photoUrl !== null)) redirect(`/${lang}/profile/${missingStep(user, photoUrl)}`);

  const mine = await currentBreakfast(user);
  return mine && { user, photoUrl, ...mine };
}
