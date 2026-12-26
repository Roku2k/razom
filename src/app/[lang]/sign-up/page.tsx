import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { SignUpGate } from "./gate";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/sign-up">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return { title: getTranslator(lang)("signIn.tabTitle") };
}

// Not static: the gate reads the cookie of each request, so this page is never served from a cache.
export default async function SignUp({ params }: PageProps<"/[lang]/sign-up">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();

  return (
    <Suspense fallback={<PageShell lang={lang}>{null}</PageShell>}>
      <SignUpGate lang={lang} />
    </Suspense>
  );
}
