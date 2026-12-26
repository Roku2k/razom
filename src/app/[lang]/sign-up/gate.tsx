import { redirect } from "next/navigation";
import { SignInFlow } from "@/components/sign-in/sign-in-flow";
import type { Locale } from "@/i18n/config";
import { currentSession } from "@/lib/auth/page-session";

/**
 * Decides on the server, for each request, what `/sign-up` shows (spec 01-sign-in-screens,
 * section 4): a signed-in person goes to the account page, everyone else sees the steps.
 */
export async function SignUpGate({ lang }: { lang: Locale }) {
  const session = await currentSession();
  if (session.ok) redirect(`/${lang}/account`);
  return <SignInFlow lang={lang} />;
}
