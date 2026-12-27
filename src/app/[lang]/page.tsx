import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClass, PageShell } from "@/components/page-shell";
import { isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return { title: getTranslator(lang)("home.tabTitle") };
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getTranslator(lang);

  return (
    <PageShell lang={lang} languageSwitch>
      <div className="flex flex-1 items-center justify-center py-6">
        <Image
          src="/razom-logo.svg"
          alt={t("home.logoAlt")}
          width={281}
          height={78}
          unoptimized
          priority
        />
      </div>
      <h1 className="text-center text-[28px] leading-[1.15] font-extrabold tracking-[-0.02em]">
        {t("home.title")}
      </h1>
      <p className="mt-3 text-center text-base leading-normal font-normal text-ink-muted">
        {t("home.subtitle")}
      </p>
      <Link href={`/${lang}/sign-up`} className={`${buttonClass} mt-8`}>
        {t("home.signIn")}
      </Link>
    </PageShell>
  );
}
