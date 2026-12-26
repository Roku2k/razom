import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

let current = "uk";
vi.mock("next/root-params", () => ({ lang: async () => current }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/uk/nothing-here",
  useSearchParams: () => new URLSearchParams(),
}));

import NotFound from "./not-found";

describe("not found page", () => {
  for (const lang of ["uk", "en"] as const) {
    it(`AC-14-23: not found page has the switch and no logo in ${lang}`, async () => {
      current = lang;
      const html = renderToStaticMarkup(await NotFound());
      expect(html).toContain(`aria-label="${messages[lang].language.label}"`);
      expect(html).not.toContain("<img");
      expect(html).toContain(messages[lang].notFound.title.replace("'", "&#x27;"));
      expect(html).toContain(`href="/${lang}"`);
    });
  }
});
