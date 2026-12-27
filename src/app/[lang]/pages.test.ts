import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

vi.mock("next/font/google", () => ({
  Manrope: () => ({ variable: "manrope" }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/uk",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("../globals.css", () => ({}));

import Home, { generateMetadata as homeMetadata } from "./page";
import SignUp from "./sign-up/page";
import Account from "./account/page";
import RootLayout from "./layout";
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
      expect(html).toMatch(new RegExp(`<h1[^>]*>${m.home.title}</h1>`));
      expect(html).toContain(m.home.signIn);
      expect(html).toContain(m.home.subtitle.replace("'", "&#x27;"));
      expect(html).toContain(`aria-label="${m.language.label}"`);
    });

    it(`AC-14-9: switch names both languages, only ${lang} is current`, async () => {
      const html = await renderHome(lang);
      expect(html).toContain(">UA<");
      expect(html).toContain(">EN<");
      expect(html).toContain('aria-label="UA, Українська"');
      expect(html).toContain('aria-label="EN, English"');
      expect(html.match(/aria-current="true"/g)).toHaveLength(1);
      const current = html.match(/<a [^>]*aria-current="true"[^>]*>([^<]*)<\/a>/);
      expect(current?.[1]).toBe(messages[lang].language[`${lang}Short`]);
    });

    it(`AC-14-18: Sign in is a link to /${lang}/sign-up`, async () => {
      const html = await renderHome(lang);
      expect(html).toMatch(new RegExp(`<a [^>]*href="/${lang}/sign-up"[^>]*>${messages[lang].home.signIn}</a>`));
    });

    it(`AC-14-20: logo image with alt text, no other "Razom" in ${lang}`, async () => {
      const html = await renderHome(lang);
      expect(html).toMatch(/<img [^>]*src="\/razom-logo.svg"/);
      expect(html).toContain(`alt="${messages[lang].home.logoAlt}"`);
      const visible = html.replace(/<[^>]*>/g, " ");
      expect(visible).not.toContain("Razom");
    });
  }
});

describe("layout", () => {
  for (const lang of langs) {
    it(`AC-14-8: html lang and home tab title are ${lang}`, async () => {
      const params = Promise.resolve({ lang });
      const meta = await homeMetadata({ params } as never);
      expect(meta.title).toBe(messages[lang].home.tabTitle);
      const html = renderToStaticMarkup(
        await RootLayout({ params, children: createElement("p", null, "x") } as never),
      );
      expect(html).toContain(`<html lang="${lang}"`);
    });
  }
});

// The old "coming soon" page and its tests (AC-14-19, AC-14-23 for that page) are gone: spec
// 01-sign-in-screens replaces it. The new pages are tested in sign-up/gate.test.tsx.
describe("sign-up and account pages keep the page frame", () => {
  for (const lang of langs) {
    it(`AC-01-32: only account has the language switch, and neither has a logo in ${lang}`, async () => {
      for (const Page of [SignUp, Account]) {
        const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ lang }) } as never));
        expect(html.includes(`aria-label="${messages[lang].language.label}"`)).toBe(Page === Account);
        expect(html).not.toContain("<img");
      }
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
