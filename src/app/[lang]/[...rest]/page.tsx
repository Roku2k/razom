import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { defaultLocale, isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";

// Any unknown path under a language shows the "not found" page in that language.
export function generateStaticParams() {
  return [{ rest: ["not-found"] }];
}

// The tab title must be notFound.title on the first visit, not home.title from the layout.
export async function generateMetadata({
  params,
}: PageProps<"/[lang]/[...rest]">): Promise<Metadata> {
  const { lang } = await params;
  const t = getTranslator(isLocale(lang) ? lang : defaultLocale);
  return { title: t("notFound.title") };
}

export default function CatchAll() {
  notFound();
}
