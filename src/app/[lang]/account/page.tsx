import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { AccountGate } from "./gate";

// The tab title does not depend on who is signed in, also in the 503 case.
export async function generateMetadata({
  params,
}: PageProps<"/[lang]/account">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return { title: getTranslator(lang)("account.tabTitle") };
}

// Not static: the gate reads the cookie of each request, so this page is never served from a cache.
export default async function Account({ params }: PageProps<"/[lang]/account">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();

  return (
    <Suspense fallback={<PageShell lang={lang} languageSwitch>{null}</PageShell>}>
      <AccountGate lang={lang} />
    </Suspense>
  );
}
