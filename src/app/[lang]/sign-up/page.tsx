import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClass, PageShell } from "@/components/page-shell";
import { isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/sign-up">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return { title: getTranslator(lang)("signUp.soonTitle") };
}

// The real sign-up (RAZ-18) replaces this page.
export default async function SignUpSoon({ params }: PageProps<"/[lang]/sign-up">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getTranslator(lang);

  return (
    <PageShell lang={lang}>
      <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
        <h1 className="text-[28px] leading-[1.15] font-extrabold tracking-[-0.02em]">
          {t("signUp.soonTitle")}
        </h1>
        <p className="mt-3 text-base leading-normal text-ink-muted">{t("signUp.soonText")}</p>
        <Link href={`/${lang}`} className={`${buttonClass} mt-8`}>
          {t("notFound.home")}
        </Link>
      </div>
    </PageShell>
  );
}
