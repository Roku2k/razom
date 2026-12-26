import { redirect } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { SignOutButton } from "@/components/sign-in/sign-out-button";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { currentSession } from "@/lib/auth/page-session";

/**
 * Decides on the server, for each request, what `/account` shows (spec 01-sign-in-screens,
 * section 4).
 */
export async function AccountGate({ lang }: { lang: Locale }) {
  const session = await currentSession();
  if (!session.ok && session.error !== "SERVICE_UNAVAILABLE") redirect(`/${lang}/sign-up`);
  const t = getTranslator(lang);

  if (!session.ok) {
    return (
      <PageShell lang={lang}>
        <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
          <p role="alert" className="text-base font-semibold text-danger">
            {t("errors.SERVICE_UNAVAILABLE")}
          </p>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell lang={lang}>
      <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
        <h1 className="text-[28px] leading-[1.15] font-extrabold tracking-[-0.02em]">
          {t("account.title")}
        </h1>
        <p className="mt-3 text-base leading-normal text-ink-muted">{t("account.text")}</p>
      </div>
      <SignOutButton lang={lang} />
    </PageShell>
  );
}
