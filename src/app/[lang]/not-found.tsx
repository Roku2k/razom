import type { Metadata } from "next";
import Link from "next/link";
import { lang } from "next/root-params";
import { buttonClass, PageShell } from "@/components/page-shell";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";

async function currentLocale() {
  const value = await lang();
  return isLocale(value) ? value : defaultLocale;
}

export async function generateMetadata(): Promise<Metadata> {
  return { title: getTranslator(await currentLocale())("notFound.title") };
}

export default async function NotFound() {
  const locale = await currentLocale();
  const t = getTranslator(locale);
  return (
    <PageShell lang={locale}>
      <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
        <h1 className="text-[28px] leading-[1.15] font-extrabold tracking-[-0.02em]">
          {t("notFound.title")}
        </h1>
        <Link href={`/${locale}`} className={`${buttonClass} mt-8`}>
          {t("notFound.home")}
        </Link>
      </div>
    </PageShell>
  );
}
