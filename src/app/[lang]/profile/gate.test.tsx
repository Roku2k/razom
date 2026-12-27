// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

vi.mock("next/navigation", () => ({
  usePathname: () => "/uk/account",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/page-session", () => ({ currentSession: vi.fn() }));
vi.mock("@/db", () => ({ isDatabaseConfigured: () => true, getDb: () => ({}) }));
vi.mock("@/lib/profile/complete", async (original) => ({
  ...(await original<typeof import("@/lib/profile/complete")>()),
  findPhotoId: vi.fn(),
}));
vi.mock("@/lib/navigate", () => ({ navigate: vi.fn(), reload: vi.fn() }));

import { currentSession } from "@/lib/auth/page-session";
import { reload } from "@/lib/navigate";
import { findPhotoId } from "@/lib/profile/complete";
import { AccountGate } from "../account/gate";
import { generateMetadata as accountMetadata } from "../account/page";
import { generateMetadata as aboutMetadata } from "./about/page";
import { ProfileGate } from "./gate";
import { generateMetadata as icebreakersMetadata } from "./icebreakers/page";
import { generateMetadata as interestsMetadata } from "./interests/page";

type Lang = "uk" | "en";
type Session = Awaited<ReturnType<typeof currentSession>>;
const langs = ["uk", "en"] as const;

const EMPTY = {
  id: "u1",
  signInMethod: "telegram",
  phone: "+380501234567",
  email: null as string | null,
  firstName: null as string | null,
  birthDate: null as string | null,
  gender: null as string | null,
  interests: [] as string[],
  jobLine: null as string | null,
  icebreakers: [] as { questionId: string; answer: string }[],
  language: "en",
};
const ABOUT = { firstName: "Olena", birthDate: "1993-05-14", gender: "female", email: "zq7@example.com" };
const FULL = { ...EMPTY, ...ABOUT, interests: ["books", "coffee", "art"] };

function given(user: Partial<typeof EMPTY>, photo = true) {
  vi.mocked(currentSession).mockResolvedValue({ ok: true, user: { ...EMPTY, ...user }, tokenHash: "x" } as unknown as Session);
  vi.mocked(findPhotoId).mockResolvedValue(photo ? "p1" : null);
}
const failed = (error: "UNAUTHORIZED" | "ACCOUNT_REMOVED" | "SERVICE_UNAVAILABLE") =>
  vi.mocked(currentSession).mockResolvedValue({ ok: false, error });

const pages = {
  account: { gate: (lang: Lang) => AccountGate({ lang }), title: "account.tabTitle", metadata: accountMetadata },
  about: { gate: (lang: Lang) => ProfileGate({ lang, step: "about" }), title: "profile.aboutTitle", metadata: aboutMetadata },
  interests: { gate: (lang: Lang) => ProfileGate({ lang, step: "interests" }), title: "profile.interestsTitle", metadata: interestsMetadata },
  icebreakers: { gate: (lang: Lang) => ProfileGate({ lang, step: "icebreakers" }), title: "profile.icebreakersTitle", metadata: icebreakersMetadata },
} as const;
const at = (lang: Lang, key: string) => {
  const [group, name] = key.split(".");
  return (messages[lang] as unknown as Record<string, Record<string, string>>)[group][name];
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 27, 10));
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  vi.mocked(reload).mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AC-02-30: who sees what", () => {
  for (const [name, page] of Object.entries(pages)) {
    for (const lang of langs) {
      it(`AC-02-30: ${name}: an account sees it, and the tab title is right (${lang})`, async () => {
        given(FULL);
        render(await page.gate(lang));
        const heading = screen.getByRole("heading", { level: 1 }).textContent;
        expect(heading).toBe(name === "account" ? "Olena, 33" : at(lang, page.title));
        const metadata = await page.metadata({ params: Promise.resolve({ lang }) } as never);
        expect(metadata.title).toBe(at(lang, page.title));
      });

      for (const error of ["UNAUTHORIZED", "ACCOUNT_REMOVED"] as const) {
        it(`AC-02-30: ${name}: ${error} goes to /${lang}/sign-up`, async () => {
          failed(error);
          await expect(page.gate(lang)).rejects.toThrow(`REDIRECT /${lang}/sign-up`);
        });
      }

      it(`AC-02-30: ${name}: SERVICE_UNAVAILABLE shows only its text (${lang})`, async () => {
        failed("SERVICE_UNAVAILABLE");
        render(await page.gate(lang));
        expect(screen.getByRole("alert").textContent).toBe(messages[lang].errors.SERVICE_UNAVAILABLE);
        expect(screen.queryByRole("heading")).toBeNull();
        expect(screen.queryByRole("button")).toBeNull();
      });
    }

    it(`AC-02-30: ${name}: the photo check failing also shows the 503 text, with one fixed log line`, async () => {
      given(FULL);
      vi.mocked(findPhotoId).mockRejectedValue(new Error("secret text"));
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      render(await page.gate("en"));
      expect(screen.getByRole("alert").textContent).toBe(messages.en.errors.SERVICE_UNAVAILABLE);
      expect(log.mock.calls).toEqual([["Profile request failed"]]);
    });
  }

  it("AC-02-30: the steps have no language switch, and /account has it", async () => {
    given(FULL);
    for (const [name, page] of Object.entries(pages)) {
      render(await page.gate("en"));
      expect(screen.queryByRole("navigation", { name: messages.en.language.label }) !== null).toBe(name === "account");
      cleanup();
    }
  });
});

describe("AC-02-32: what step 1 gets", () => {
  it("AC-02-32: the email field is there for a Telegram account and not for an email account", async () => {
    given(FULL);
    render(await pages.about.gate("en"));
    expect((screen.getByLabelText(messages.en.profile.email) as HTMLInputElement).value).toBe("zq7@example.com");
    cleanup();
    given({ ...FULL, signInMethod: "email" });
    const html = renderToStaticMarkup(await pages.about.gate("en"));
    expect(html).not.toContain(messages.en.profile.email);
    expect(html).not.toContain("zq7@example.com");
  });
});

/** Every text in the props of the elements, which the page also carries for the browser. */
function propsOf(node: unknown): string {
  return JSON.stringify(node, (key, value) => (key === "_owner" || key === "_store" || key === "type" ? undefined : value));
}

describe("AC-02-46: the finished profile", () => {
  for (const lang of langs) {
    it(`AC-02-46: shows everything in its order (${lang})`, async () => {
      given({ ...FULL, jobLine: "Designer", icebreakers: [{ questionId: "ask_me", answer: "Trips" }, { questionId: "lately", answer: "Maps" }] });
      const m = messages[lang];
      render(await AccountGate({ lang }));
      expect(screen.getByAltText(m.profile.photoAlt).getAttribute("src")).toBe("/api/v1/photos/p1");
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Olena, 33");
      expect(screen.getByText("Designer")).toBeTruthy();
      const lists = screen.getAllByRole("list");
      expect([...lists.at(-1)!.children].map((li) => li.textContent)).toEqual([m.interests.books, m.interests.coffee, m.interests.art]);
      expect(screen.getByText("Trips").previousSibling?.textContent).toBe(m.icebreakers.ask_me);
      expect(screen.getByText("Maps").previousSibling?.textContent).toBe(m.icebreakers.lately);
      expect(screen.getByText(m.account.asGroup)).toBeTruthy();
      expect(screen.getByRole("link", { name: m.account.edit }).getAttribute("href")).toBe(`/${lang}/profile/about`);
      expect(screen.getByRole("button", { name: m.account.signOut })).toBeTruthy();
    });
  }

  it("AC-02-46: without a job line and icebreakers they are left out", async () => {
    given(FULL);
    const html = renderToStaticMarkup(await AccountGate({ lang: "en" }));
    for (const question of Object.values(messages.en.icebreakers)) expect(html).not.toContain(question);
    expect(html).not.toContain("null");
  });

  it("AC-02-46: phone, email and birth date are not in the page", async () => {
    for (const user of [FULL, { ...FULL, interests: [] }]) {
      given(user);
      const tree = await AccountGate({ lang: "en" });
      const html = renderToStaticMarkup(tree);
      for (const secret of ["501234567", "zq7@example.com", "1993", "14.05"]) expect(html).not.toContain(secret);
      // The props of the components that run in the browser are part of the page too.
      const clientProps = propsOf((tree.props.children as { type: unknown; props: unknown }[]).filter((c) =>
        ["ReloadOnReturn", "LanguageSync", "SignOutButton"].includes((c.type as { name?: string }).name ?? ""),
      ));
      expect(clientProps).toContain('"saved":"en"');
      for (const secret of ["501234567", "zq7@example.com", "1993"]) expect(clientProps).not.toContain(secret);
    }
  });
});

describe("AC-02-47: the profile that is not finished", () => {
  const cases: [string, Partial<typeof EMPTY>, boolean, boolean[], string][] = [
    ["nothing saved", {}, false, [false, false, false], "about"],
    ["only step 1 without a photo", ABOUT, false, [true, false, false], "about"],
    ["everything but the photo", FULL, false, [true, false, true], "about"],
    ["everything but the interests", { ...ABOUT, interests: ["art", "wine"] }, true, [true, true, false], "interests"],
    ["everything but the email", { ...FULL, email: null }, true, [false, true, true], "about"],
  ];
  for (const [name, user, photo, done, step] of cases) {
    for (const lang of langs) {
      it(`AC-02-47: ${name} (${lang})`, async () => {
        given(user, photo);
        const m = messages[lang].account;
        render(await AccountGate({ lang }));
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(m.almostTitle);
        const rows = [...screen.getAllByRole("list").at(-1)!.children].map((li) => li.textContent);
        const mark = (i: number) => (done[i] ? m.rowDone : m.rowMissing);
        expect(rows).toEqual([m.rowAbout + mark(0), m.rowPhoto + mark(1), m.rowInterests + mark(2)]);
        expect(screen.getByRole("link", { name: m.finish }).getAttribute("href")).toBe(`/${lang}/profile/${step}`);
      });
    }
  }
});

it("AC-02-48: opening /en/account with the saved language uk sends one PATCH", async () => {
  given({ ...FULL, language: "uk" });
  render(await AccountGate({ lang: "en" }));
  expect(vi.mocked(fetch).mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    ["/api/v1/me", "PATCH", '{"language":"en"}'],
  ]);
});

it("AC-02-51: a name, job line or answer with <b>x</b> is shown as text", async () => {
  const text = "<b>x</b>";
  given({ ...FULL, firstName: text, jobLine: text, icebreakers: [{ questionId: "ask_me", answer: text }] });
  for (const page of Object.values(pages)) {
    const { container } = render(await page.gate("en"));
    expect(container.querySelector("b")).toBeNull();
    cleanup();
  }
  const { container } = render(await AccountGate({ lang: "en" }));
  expect(container.textContent!.split(text)).toHaveLength(4);
});

describe("AC-02-55: the browser's back and forward buttons", () => {
  const pageshow = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
  for (const [name, page] of Object.entries(pages)) {
    it(`AC-02-55: ${name} loads again once with persisted true, and not with false`, async () => {
      given(FULL);
      render(await page.gate("en"));
      pageshow(false);
      expect(reload).not.toHaveBeenCalled();
      pageshow(true);
      expect(reload).toHaveBeenCalledTimes(1);
    });
  }
});
