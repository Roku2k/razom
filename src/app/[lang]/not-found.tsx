import type { Metadata } from "next";
import Link from "next/link";
import { lang } from "next/root-params";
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
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 px-4 py-8">
      <h1 className="text-2xl font-semibold">{t("notFound.title")}</h1>
      <Link href={`/${locale}`} className="underline">
        {t("notFound.home")}
      </Link>
    </main>
  );
}
