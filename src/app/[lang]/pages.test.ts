import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

vi.mock("next/font/google", () => ({
  Geist: () => ({ variable: "geist-sans" }),
  Geist_Mono: () => ({ variable: "geist-mono" }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/uk",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("../globals.css", () => ({}));

import Home from "./page";
import RootLayout, { generateMetadata as layoutMetadata } from "./layout";
import { generateMetadata as restMetadata } from "./[...rest]/page";

const langs = ["uk", "en"] as const;

async function renderHome(lang: (typeof langs)[number]) {
  const el = await Home({ params: Promise.resolve({ lang }) } as never);
  return renderToStaticMarkup(el);
}

describe("home page", () => {
  for (const lang of langs) {
    it(`AC-14-7: home page shows title, subtitle and label in ${lang}`, async () => {
      const html = await renderHome(lang);
      const m = messages[lang];
      expect(html).toContain(`<h1 class="text-2xl font-semibold">${m.home.title}</h1>`);
      expect(html).toContain(m.home.subtitle.replace("'", "&#x27;"));
      expect(html).toContain(`aria-label="${m.language.label}"`);
    });

    it(`AC-14-9: switch names both languages, only ${lang} is current`, async () => {
      const html = await renderHome(lang);
      expect(html).toContain("Українська");
      expect(html).toContain("English");
      expect(html.match(/aria-current="true"/g)).toHaveLength(1);
      const current = html.match(/<a [^>]*aria-current="true"[^>]*>([^<]*)<\/a>/);
      expect(current?.[1]).toBe(messages[lang].language[lang]);
    });
  }
});

describe("layout", () => {
  for (const lang of langs) {
    it(`AC-14-8: html lang and tab title are ${lang}`, async () => {
      const params = Promise.resolve({ lang });
      const meta = await layoutMetadata({ params } as never);
      expect(meta.title).toBe(messages[lang].home.title);
      const html = renderToStaticMarkup(
        await RootLayout({ params, children: createElement("p", null, "x") } as never),
      );
      expect(html).toContain(`<html lang="${lang}"`);
    });
  }
});

describe("unknown path", () => {
  for (const lang of langs) {
    it(`unknown path tab title is notFound.title in ${lang}`, async () => {
      const meta = await restMetadata({
        params: Promise.resolve({ lang, rest: ["a", "b"] }),
      } as never);
      expect(meta.title).toBe(messages[lang].notFound.title);
      expect(meta.title).not.toBe(messages[lang].home.title);
    });
  }
});
