import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { ProfileGate, type Step } from "./gate";

type Params = Promise<{ lang: string }>;

/** The tab title does not depend on who is signed in, also in the 503 case. */
export async function stepMetadata(params: Params, step: Step): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return { title: getTranslator(lang)(`profile.${step}Title`) };
}

/** Not static: the gate reads the cookie of each request, so a step is never served from a cache. */
export async function StepPage({ params, step }: { params: Params; step: Step }) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return (
    <Suspense>
      <ProfileGate lang={lang} step={step} />
    </Suspense>
  );
}
