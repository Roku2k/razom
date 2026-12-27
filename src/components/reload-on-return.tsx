"use client";

import { useEffect } from "react";
import { reload } from "@/lib/navigate";

/**
 * Loads the page again when the browser's back or forward button brings back an old copy from its
 * memory (spec 02-profile-screens, section 4).
 */
export function ReloadOnReturn() {
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reload();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
  return null;
}
