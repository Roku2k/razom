// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, render, screen, within } from "@testing-library/react";
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

const database = vi.hoisted(() => {
  // jsdom brings its own Uint8Array, and PGlite takes photos only as the one of Node.
  globalThis.Uint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;
  return { current: null as unknown, configured: true };
});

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
vi.mock("@/db", () => ({ isDatabaseConfigured: () => database.configured, getDb: () => database.current }));
vi.mock("@/lib/navigate", () => ({ navigate: vi.fn(), reload: vi.fn() }));

import { breakfasts, memberships, photos, users } from "@/db/schema";
import { setClock } from "@/lib/auth/clock";
import { currentSession } from "@/lib/auth/page-session";
import { createTestDb, resetTables, type TestDb } from "@/lib/auth/test-helpers";
import { startInWords } from "@/lib/breakfast/dates";
import { addConfirmed, addMember, breakfast, clockAt, person, SATURDAY, setStatus, SUNDAY, type TestPerson } from "@/lib/breakfast/test-helpers";
import { reload } from "@/lib/navigate";
import { AccountGate } from "../account/gate";
import { generateMetadata as accountMetadata } from "../account/page";
import { GroupGate } from "../group/gate";
import { generateMetadata as groupMetadata } from "../group/page";
import { HomeGate } from "./gate";
import { generateMetadata as homeMetadata } from "./page";

type Lang = "uk" | "en";
type Session = Awaited<ReturnType<typeof currentSession>>;
const langs = ["uk", "en"] as const;

const pages = {
  home: { gate: HomeGate, metadata: homeMetadata, title: (l: Lang) => messages[l].home.joinTabTitle },
  group: { gate: GroupGate, metadata: groupMetadata, title: (l: Lang) => messages[l].group.tabTitle },
  account: { gate: AccountGate, metadata: accountMetadata, title: (l: Lang) => messages[l].account.tabTitle },
} as const;
type Page = keyof typeof pages;
const names = Object.keys(pages) as Page[];

let test: TestDb;
let me: TestPerson;

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(async () => {
  await test.client.close();
});
beforeEach(async () => {
  await resetTables(test);
  database.current = test.db;
  database.configured = true;
  clockAt("2027-01-04T12:00:00+02:00");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  vi.mocked(reload).mockReset();
  me = await person(test, "female", { firstName: "Олена" });
  await signIn(me);
});
afterEach(() => {
  cleanup();
  setClock(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The pages see the saved account of this person, as after signing in. */
async function signIn(who: { id: string }, change: Partial<typeof users.$inferInsert> = {}) {
  await test.db.update(users).set({ language: "uk", ...change }).where(eq(users.id, who.id));
  const [user] = await test.db.select().from(users).where(eq(users.id, who.id));
  vi.mocked(currentSession).mockResolvedValue({ ok: true, user, tokenHash: "x" } as unknown as Session);
}
async function open(page: Page, lang: Lang = "uk") {
  cleanup();
  return render(await pages[page].gate({ lang }));
}
const failed = (error: "UNAUTHORIZED" | "ACCOUNT_REMOVED" | "SERVICE_UNAVAILABLE") =>
  vi.mocked(currentSession).mockResolvedValue({ ok: false, error });
const others = async (n: number) => {
  const people = [];
  for (let i = 0; i < n; i += 1) people.push(await person(test, i % 2 ? "female" : "male", { firstName: `Гість${"абвг"[i]}` }));
  return people;
};
const menuItem = (lang: Lang, name: "home" | "group" | "profile") =>
  within(screen.getByRole("navigation", { name: messages[lang].menu.label })).getByRole("link", { name: messages[lang].menu[name] });
const lineWith = (text: string) => screen.getByText(text);

describe("AC-05-30: who sees what", () => {
  for (const lang of langs) {
    const m = messages[lang];
    for (const page of names) {
      for (const error of ["UNAUTHORIZED", "ACCOUNT_REMOVED"] as const) {
        it(`AC-05-30: ${page}: ${error} goes to /${lang}/sign-up`, async () => {
          failed(error);
          await expect(open(page, lang)).rejects.toThrow(`REDIRECT /${lang}/sign-up`);
        });
      }

      it(`AC-05-30: ${page}: an unfinished profile goes to the missing step (${lang})`, async () => {
        await signIn(me, { interests: [] });
        await expect(open(page, lang)).rejects.toThrow(`REDIRECT /${lang}/profile/interests`);
        await test.db.delete(photos).where(eq(photos.userId, me.id));
        await expect(open(page, lang)).rejects.toThrow(`REDIRECT /${lang}/profile/about`);
      });

      it(`AC-05-30: ${page}: without a database or when reading fails, only the 503 text (${lang})`, async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const only503 = async () => {
          await open(page, lang);
          expect(screen.getByRole("alert").textContent).toBe(m.errors.SERVICE_UNAVAILABLE);
          expect(screen.queryByRole("heading")).toBeNull();
          expect(screen.queryByRole("navigation", { name: m.menu.label })).toBeNull();
          expect((await pages[page].metadata({ params: Promise.resolve({ lang }) } as never)).title).toBe(pages[page].title(lang));
        };
        failed("SERVICE_UNAVAILABLE");
        await only503();
        await signIn(me);
        // Only the breakfasts cannot be read.
        await test.client.exec("alter table memberships rename to hidden");
        try {
          await only503();
        } finally {
          await test.client.exec("alter table hidden rename to memberships");
        }
        expect(log.mock.calls).toEqual([["Breakfast request failed"]]);
      });
    }

    it(`AC-05-30: without a breakfast: the Join card, no group, the profile (${lang})`, async () => {
      await open("home", lang);
      expect(screen.getByRole("button", { name: m.home.join })).toBeTruthy();
      await expect(open("group", lang)).rejects.toThrow(`REDIRECT /${lang}/home`);
      await open("account", lang);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Олена, 33");
    });

    it(`AC-05-30: with a breakfast: the joined card, the group, the profile, and the same tab titles (${lang})`, async () => {
      await breakfast(test, SATURDAY, [me]);
      await open("home", lang);
      expect(screen.getByText(m.home.joined)).toBeTruthy();
      await open("group", lang);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(m.group.titleSaturday);
      await open("account", lang);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Олена, 33");
      for (const page of names) {
        expect((await pages[page].metadata({ params: Promise.resolve({ lang }) } as never)).title).toBe(pages[page].title(lang));
      }
    });
  }

  it("AC-05-30: /home and /group have no language switch", async () => {
    await breakfast(test, SATURDAY, [me]);
    for (const page of names) {
      await open(page);
      expect(screen.queryByRole("navigation", { name: messages.uk.language.label }) !== null).toBe(page === "account");
    }
  });
});

it("AC-05-32: opening /en/home saves the language once, and only when it differs", async () => {
  await open("home", "en");
  expect(vi.mocked(fetch).mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    ["/api/v1/me", "PATCH", '{"language":"en"}'],
  ]);
  vi.mocked(fetch).mockClear();
  await signIn(me, { language: "en" });
  await open("home", "en");
  await signIn(me, { language: "uk", interests: [] });
  await expect(open("home", "en")).rejects.toThrow("REDIRECT /en/profile/interests");
  expect(fetch).not.toHaveBeenCalled();
});

describe("AC-05-33: the menu", () => {
  for (const lang of langs) {
    it(`AC-05-33: marks the open page, and Group is a link only with a breakfast (${lang})`, async () => {
      const m = messages[lang].menu;
      const items = { home: "home", group: "group", account: "profile" } as const;
      for (const page of ["home", "account"] as const) {
        await open(page, lang);
        const group = menuItem(lang, "group");
        expect(group.tagName).toBe("SPAN");
        expect(group.getAttribute("aria-disabled")).toBe("true");
        expect(document.getElementById(group.getAttribute("aria-describedby")!)?.textContent).toBe(m.groupDisabled);
      }
      await breakfast(test, SATURDAY, [me]);
      for (const page of names) {
        await open(page, lang);
        const links = (["home", "group", "profile"] as const).map((name) => menuItem(lang, name));
        expect(links.map((a) => a.getAttribute("href"))).toEqual([`/${lang}/home`, `/${lang}/group`, `/${lang}/account`]);
        expect(links.filter((a) => a.getAttribute("aria-current") === "page")).toEqual([menuItem(lang, items[page])]);
        expect(screen.queryByText(m.groupDisabled)).toBeNull();
      }
    });
  }
});

describe("AC-05-34: /home", () => {
  for (const lang of langs) {
    const m = messages[lang].home;
    it(`AC-05-34: without a breakfast (${lang})`, async () => {
      await open("home", lang);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(m.hello.replace("{name}", "Олена"));
      for (const text of [m.city, m.joinTitle, m.joinText, m.howTitle, m.how1, m.how2, m.how3]) expect(lineWith(text)).toBeTruthy();
      expect(screen.queryByText(m.joined)).toBeNull();
    });

    it(`AC-05-34: with a breakfast (${lang})`, async () => {
      await breakfast(test, SATURDAY, [me, ...(await others(1))]);
      const { container } = await open("home", lang);
      expect(lineWith(startInWords(SATURDAY, lang))).toBeTruthy();
      for (const text of [m.joined, m.place, m.how1]) expect(lineWith(text)).toBeTruthy();
      expect(lineWith(lang === "uk" ? "У групі 2 людини" : "2 people in the group")).toBeTruthy();
      expect([...container.querySelectorAll("img")].map((i) => i.alt)).toEqual(["", ""]);
      expect(screen.getByRole("link", { name: m.seeGroup }).getAttribute("href")).toBe(`/${lang}/group`);
      expect(screen.queryByRole("button", { name: m.join })).toBeNull();
    });
  }
});

describe("AC-05-36b: the weekly limit on /home", () => {
  const grey = async (lang: Lang) => {
    await open("home", lang);
    const button = screen.getByRole("button", { name: messages[lang].home.join });
    const hint = document.getElementById(button.getAttribute("aria-describedby") ?? "");
    return button.getAttribute("aria-disabled") === "true" ? hint?.textContent : null;
  };
  const text = { uk: messages.uk.home.joinAgain.replace("{date}", "11 січня"), en: messages.en.home.joinAgain.replace("{date}", "11 January") };

  for (const lang of langs) {
    it(`AC-05-36b: a user who left sees the grey button until Sunday night (${lang})`, async () => {
      await addConfirmed(test, await breakfast(test, SATURDAY, [me]));
      await setStatus(test, me.id, "left");
      for (const at of ["2027-01-05T12:00:00+02:00", "2027-01-10T23:59:00+02:00"]) {
        clockAt(at);
        expect(await grey(lang), at).toBe(text[lang]);
      }
      clockAt("2027-01-11T00:00:00+02:00");
      expect(await grey(lang)).toBeNull();
    });
  }

  it("AC-05-36b: the same after the breakfast, but not when it was cancelled", async () => {
    const id = await breakfast(test, SATURDAY, [me]);
    await setStatus(test, me.id, "arrived");
    await addConfirmed(test, id);
    clockAt("2027-01-09T11:30:00+02:00");
    expect(await grey("uk")).toBe(text.uk);
    await test.db.update(breakfasts).set({ status: "cancelled" }).where(eq(breakfasts.id, id));
    expect(await grey("uk")).toBeNull();
  });
});

describe("AC-05-37: /group and the number of members", () => {
  const counts = {
    uk: ["У групі 1 людина", "У групі 2 людини", "У групі 3 людини", "У групі 4 людини", "У групі 5 людей"],
    en: ["1 person in the group", "2 people in the group", "3 people in the group", "4 people in the group", "5 people in the group"],
  };
  const needed = { uk: ["Потрібно ще 2 людини", "Потрібна ще 1 людина"], en: ["2 more needed", "1 more needed"] };

  for (const lang of langs) {
    it(`AC-05-37: 1 to 5 members (${lang})`, async () => {
      const m = messages[lang].group;
      const id = await breakfast(test, SATURDAY, [me]);
      const more = await others(4);
      for (let n = 1; n <= 5; n += 1) {
        if (n > 1) await addMember(test, id, more[n - 2].id, "joined", new Date(n * 1000));
        const { container } = await open("group", lang);
        expect(lineWith(counts[lang][n - 1])).toBeTruthy();
        expect(lineWith(n < 3 ? m.looking : m.forming)).toBeTruthy();
        expect(screen.queryByText(n < 3 ? m.forming : m.looking)).toBeNull();
        for (const [i, text] of needed[lang].entries()) expect(screen.queryByText(text) !== null).toBe(n === i + 1);
        expect(screen.queryByText(m.alone) !== null).toBe(n === 1);

        // The photos without a name are those of the spots; the cards below have names.
        const spots = (root: Element) => [root.querySelectorAll('img[alt=""]').length, root.querySelectorAll("[data-free-spot]").length];
        expect(spots(container), `AC-05-37b: group with ${n}`).toEqual([n, Math.max(0, 3 - n)]);
        expect(spots((await open("home", lang)).container), `AC-05-37b: home with ${n}`).toEqual([n, Math.max(0, 3 - n)]);
      }
    });
  }
});

const cards = () => screen.getAllByRole("heading", { level: 3 }).map((h) => h.closest("li")!);

it("AC-05-38: the member cards", async () => {
  const [anna, boris] = await others(2);
  await test.db
    .update(users)
    .set({ jobLine: "Teacher", interests: ["yoga", "coffee", "art"], icebreakers: [{ questionId: "ask_me", answer: "Tea" }, { questionId: "lately", answer: "Maps" }] })
    .where(eq(users.id, anna.id));
  const id = await breakfast(test, SATURDAY);
  await addMember(test, id, boris.id, "joined", new Date(1000));
  await addMember(test, id, me.id, "joined", new Date(2000));
  await addMember(test, id, anna.id, "joined", new Date(3000));

  await open("group");
  const m = messages.uk;
  const [first, own, last] = cards();
  expect(cards().map((c) => within(c).getByRole("heading").textContent)).toEqual(["Гістьб, 33", m.group.you, "Гістьа, 33"]);
  expect(cards().map((c) => c.querySelector("img")!.alt)).toEqual(["Гістьб", "Олена", "Гістьа"]);
  expect(last.querySelector("img")!.getAttribute("src")).toBe(`/api/v1/photos/${anna.photoId}`);
  expect(within(last).getByText("Teacher")).toBeTruthy();
  expect([...last.querySelectorAll("li")].map((li) => li.textContent)).toEqual([m.interests.yoga, m.interests.coffee, m.interests.art]);
  expect(within(last).getByText("Tea").previousSibling?.textContent).toBe(m.icebreakers.ask_me);
  expect(within(last).getByText("Maps").previousSibling?.textContent).toBe(m.icebreakers.lately);
  for (const card of [first, own]) {
    expect(card.querySelectorAll("p")).toHaveLength(0);
    expect(card.textContent).not.toContain("null");
  }
});

it("AC-05-39: the interests that everybody shares", async () => {
  const [b, c] = await others(2);
  const set = (id: string, interests: string[]) => test.db.update(users).set({ interests }).where(eq(users.id, id));
  const id = await breakfast(test, SATURDAY, [me]);
  const shared = async (lang: Lang) => {
    await open("group", lang);
    return screen.queryByText(new RegExp(`^${messages[lang].group.shared.split("{")[0].trim()}`))?.textContent;
  };
  expect(await shared("uk")).toBeUndefined();
  await addMember(test, id, b.id);
  await addMember(test, id, c.id);
  await set(me.id, ["coffee", "books", "yoga"]);
  await set(b.id, ["books", "coffee", "art"]);
  await set(c.id, ["coffee", "books", "wine"]);
  expect(await shared("uk")).toBe("Спільне для всіх: Кава і Книги");
  expect(await shared("en")).toBe("You all share: Coffee and Books");
  await set(b.id, ["books", "coffee", "yoga"]);
  await set(c.id, ["books", "coffee", "yoga"]);
  expect(await shared("en")).toBe("You all share: Yoga, Coffee and Books");
  await set(c.id, ["wine", "art", "music"]);
  expect(await shared("uk")).toBeUndefined();
});

it("AC-05-40: no private value of anybody is in what the server sends", async () => {
  const [other] = await others(1);
  await breakfast(test, SATURDAY, [me, other]);
  await test.db.update(users).set({ birthDate: "1991-02-17" }).where(eq(users.id, other.id));
  await signIn(me, { birthDate: "1992-11-23" });
  const secrets = (await test.db.select().from(users)).flatMap((u) => [u.id, u.phone!, u.email!, u.birthDate!]);
  expect(new Set(secrets).size).toBe(8);

  for (const page of ["home", "group"] as const) {
    for (const joined of [true, false]) {
      if (!joined) await test.db.delete(memberships).where(eq(memberships.userId, me.id));
      if (page === "group" && !joined) continue;
      const tree = await pages[page].gate({ lang: "en" });
      const html = renderToStaticMarkup(tree);
      // Everything in the props of the elements, a wider net than the values that reach the browser.
      const props = JSON.stringify(tree, (key, value) => (["_owner", "_store", "type", "user"].includes(key) ? undefined : value));
      for (const sent of [html, props]) {
        for (const secret of secrets) expect(sent).not.toContain(secret);
        expect(sent).not.toMatch(/female|"male"|gender|birthDate/);
      }
    }
    await test.db.delete(breakfasts);
    await breakfast(test, SATURDAY, [me, other]);
  }
});

describe("AC-05-41: day and time", () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  const cases = [
    [SATURDAY, "titleSaturday", "Субота, 9 січня, 11:00", "Saturday 9 January, 11:00"],
    ["2027-03-28T08:00:00Z", "titleSunday", "Неділя, 28 березня, 11:00", "Sunday 28 March, 11:00"],
  ] as const;
  for (const [startsAt, title, uk, en] of cases) {
    it(`AC-05-41: ${en}, also with the time zone of New York`, async () => {
      process.env.TZ = "America/New_York";
      expect(new Date(startsAt).getHours()).toBe(4);
      await breakfast(test, startsAt, [me]);
      for (const [lang, words] of [["uk", uk], ["en", en]] as const) {
        await open("group", lang);
        expect(lineWith(words)).toBeTruthy();
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(messages[lang].group[title]);
        await open("home", lang);
        expect(lineWith(words)).toBeTruthy();
      }
    });
  }
});

it("AC-05-42: a name, job line or answer with <b>x</b> is shown as text", async () => {
  const text = "<b>x</b>";
  const [other] = await others(1);
  await test.db.update(users).set({ firstName: text, jobLine: text, icebreakers: [{ questionId: "ask_me", answer: text }] }).where(eq(users.id, other.id));
  await signIn(me, { firstName: text });
  await breakfast(test, SATURDAY, [me, other]);
  const group = (await open("group")).container;
  expect(group.querySelector("b")).toBeNull();
  expect(group.textContent!.split(text)).toHaveLength(4);
  const home = (await open("home")).container;
  expect(home.querySelector("b")).toBeNull();
  expect(home.textContent).toContain(text);
});

describe("AC-05-43: the browser's back and forward buttons", () => {
  const pageshow = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
  for (const page of names) {
    it(`AC-05-43: ${page} loads again once with persisted true, and not with false`, async () => {
      await breakfast(test, SATURDAY, [me]);
      await open(page);
      pageshow(false);
      expect(reload).not.toHaveBeenCalled();
      pageshow(true);
      expect(reload).toHaveBeenCalledTimes(1);
    });
  }
});

it("AC-05-44: /group shows the group until 11:29:59 and then sends to /home", async () => {
  await addConfirmed(test, await breakfast(test, SATURDAY, [me]));
  await setStatus(test, me.id, "confirmed");
  await breakfast(test, SUNDAY, await others(1));
  clockAt("2027-01-09T11:29:59+02:00");
  await open("group");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(messages.uk.group.titleSaturday);
  clockAt("2027-01-09T11:30:00+02:00");
  await expect(open("group")).rejects.toThrow("REDIRECT /uk/home");
});

it("AC-05-45: the two new colors", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  expect(css).toContain("--on-ink-muted: #C9CED8;");
  expect(css).toContain("--success: #1F7A4D;");
});

it("EC-05-29: a member without a photo has a yellow circle", async () => {
  const [other] = await others(1);
  await test.db.delete(photos).where(eq(photos.userId, other.id));
  await breakfast(test, SATURDAY, [me, other]);
  const { container } = await open("group");
  expect(container.querySelectorAll("img")).toHaveLength(2);
  expect(container.querySelectorAll("span.bg-sun")).toHaveLength(2);
});
