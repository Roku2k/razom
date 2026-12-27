"use client";

import { useEffect, useRef } from "react";
import type { Locale } from "@/i18n/config";
import { saveProfile } from "@/lib/profile/api";

/** Saves the language of the page if another one is saved (section 8). The person sees nothing of it. */
export function LanguageSync({ lang, saved }: { lang: Locale; saved: string }) {
  const sent = useRef(false);
  useEffect(() => {
    if (saved === lang || sent.current) return;
    sent.current = true;
    void saveProfile(lang, { language: lang });
  }, [lang, saved]);
  return null;
}
