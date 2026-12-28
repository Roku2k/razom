import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageShell } from "@/components/page-shell";
import { isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { LeaveGate } from "./gate";

// The tab title does not depend on who is signed in, also in the 503 case.
export async function generateMetadata({
  params,
}: PageProps<"/[lang]/group/leave">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return { title: getTranslator(lang)("leave.tabTitle") };
}

// Not static: the gate reads the cookie of each request, so this page is never served from a cache.
export default async function Leave({ params }: PageProps<"/[lang]/group/leave">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();

  return (
    <Suspense fallback={<PageShell lang={lang}>{null}</PageShell>}>
      <LeaveGate lang={lang} />
    </Suspense>
  );
}
