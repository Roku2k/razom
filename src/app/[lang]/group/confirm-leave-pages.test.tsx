// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

const database = vi.hoisted(() => {
  // jsdom brings its own Uint8Array, and PGlite takes photos only as the one of Node.
  globalThis.Uint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;
  return { current: null as unknown };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/uk/group/leave",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/page-session", () => ({ currentSession: vi.fn() }));
vi.mock("@/db", () => ({ isDatabaseConfigured: () => true, getDb: () => database.current }));
vi.mock("@/lib/navigate", () => ({ navigate: vi.fn(), reload: vi.fn() }));

import { breakfasts, memberships, users } from "@/db/schema";
import { setClock } from "@/lib/auth/clock";
import { currentSession } from "@/lib/auth/page-session";
import { createTestDb, resetTables, type TestDb } from "@/lib/auth/test-helpers";
import { breakfast, clockAt, person, SATURDAY, setStatus, SUNDAY, type TestPerson } from "@/lib/breakfast/test-helpers";
import { HomeGate } from "../home/gate";
import { GroupGate } from "./gate";
import { LeaveGate } from "./leave/gate";
import { generateMetadata } from "./leave/page";

type Lang = "uk" | "en";
type Session = Awaited<ReturnType<typeof currentSession>>;
const langs = ["uk", "en"] as const;
const MARCH = "2027-03-28T08:00:00Z";
const OCTOBER = "2027-10-31T09:00:00Z";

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
  clockAt("2027-01-04T12:00:00+02:00");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  me = await person(test, "female", { firstName: "Олена" });
  await signIn();
});
afterEach(() => {
  cleanup();
  setClock(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function signIn(change: Partial<typeof users.$inferInsert> = {}) {
  await test.db.update(users).set({ language: "uk", ...change }).where(eq(users.id, me.id));
  const [user] = await test.db.select().from(users).where(eq(users.id, me.id));
  vi.mocked(currentSession).mockResolvedValue({ ok: true, user, tokenHash: "x" } as unknown as Session);
}
/** A fresh breakfast with this status of mine, and the clock at `at`. */
async function given(status: string, at: string, startsAt = SATURDAY) {
  await test.db.delete(breakfasts);
  await breakfast(test, startsAt, [me]);
  await setStatus(test, me.id, status);
  clockAt(at);
}
async function open(gate: typeof GroupGate, lang: Lang) {
  cleanup();
  return render(await gate({ lang }));
}

type Row = [status: string, at: string, title: "by" | "closed" | "confirmed", text: "why" | "closed" | "free" | "late" | null, link: boolean];
const rows: Row[] = [
  ["joined", "2027-01-08T22:59:59+02:00", "by", "why", true],
  ["joined", "2027-01-08T23:00:00+02:00", "closed", "closed", true],
  ["joined", "2027-01-09T11:00:00+02:00", "closed", "closed", false],
  ["confirmed", "2027-01-08T10:59:59+02:00", "confirmed", "free", true],
  ["confirmed", "2027-01-08T11:00:00+02:00", "confirmed", "late", true],
  ["confirmed", "2027-01-09T10:59:59+02:00", "confirmed", "late", true],
  ["confirmed", "2027-01-09T11:00:00+02:00", "confirmed", null, false],
  ["arrived", "2027-01-09T10:55:00+02:00", "confirmed", null, false],
];
const by = { uk: "Підтвердіть до пʼятниці, 23:00", en: "Confirm by Friday, 23:00" };
const free = {
  uk: "Плани змінилися? Вийдіть до пʼятниці, 11:00. Пізніше це вважатиметься неявкою.",
  en: "Plans changed? Leave before Friday, 11:00. After that it counts as a no-show.",
};

describe("the status on /group and /home", () => {
  for (const lang of langs) {
    const m = messages[lang].group;
    const titles = { by: by[lang], closed: m.confirmClosed, confirmed: m.confirmed };
    const texts = { why: m.confirmWhy, closed: m.confirmClosedText, free: free[lang], late: m.leaveIsNoShow };
    for (const [status, at, title, text, link] of rows) {
      it(`AC-06-12, AC-06-15: ${status} at ${at} (${lang})`, async () => {
        await given(status, at);
        await open(GroupGate, lang);
        const heading = screen.getByRole("heading", { level: 2, name: titles[title] });
        expect(heading.className.includes("text-success")).toBe(title === "confirmed");
        const box = heading.closest("section")!;
        expect([...box.querySelectorAll("p")].map((p) => p.textContent)).toEqual(text ? [texts[text]] : []);
        expect(within(box).queryAllByRole("button").map((b) => b.textContent)).toEqual(title === "by" ? [m.confirm] : []);
        expect(screen.queryByRole("link", { name: m.leave })?.getAttribute("href")).toBe(link ? `/${lang}/group/leave` : undefined);

        await open(HomeGate, lang);
        const line = screen.getByText(titles[title]);
        expect(line.className.includes("text-success")).toBe(title === "confirmed");
        if (text) expect(screen.queryByText(texts[text])).toBeNull();
        expect(screen.queryByRole("button", { name: m.confirm })).toBeNull();
      });
    }
  }

  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  const deadlines = [
    [SATURDAY, "2027-01-04T12:00:00+02:00", by.uk, by.en],
    [SUNDAY, "2027-01-04T12:00:00+02:00", "Підтвердіть до суботи, 23:00", "Confirm by Saturday, 23:00"],
    [MARCH, "2027-03-22T12:00:00+02:00", "Підтвердіть до суботи, 22:00", "Confirm by Saturday, 22:00"],
    [OCTOBER, "2027-10-25T12:00:00+03:00", "Підтвердіть до неділі, 00:00", "Confirm by Sunday, 00:00"],
  ];
  for (const [startsAt, at, uk, en] of deadlines) {
    it(`AC-06-12: ${en}, also with the time zone of New York`, async () => {
      process.env.TZ = "America/New_York";
      expect(new Date(SATURDAY).getHours()).toBe(4);
      await given("joined", at, startsAt);
      await open(GroupGate, "uk");
      expect(screen.getByRole("heading", { level: 2, name: uk })).toBeTruthy();
      await open(GroupGate, "en");
      expect(screen.getByRole("heading", { level: 2, name: en })).toBeTruthy();
    });
  }
});

describe("/group/leave", () => {
  for (const lang of langs) {
    const m = messages[lang];
    it(`AC-06-16: who is sent where (${lang})`, async () => {
      const goes = (to: string) => expect(open(LeaveGate, lang)).rejects.toThrow(`REDIRECT /${lang}/${to}`);
      await goes("home");
      await given("joined", "2027-01-09T11:00:00+02:00");
      await goes("group");
      await given("confirmed", "2027-01-09T11:29:59+02:00");
      await goes("group");
      await given("arrived", "2027-01-09T10:55:00+02:00");
      await goes("group");
      await given("left", "2027-01-05T10:55:00+02:00");
      await goes("home");

      await given("joined", "2027-01-04T12:00:00+02:00");
      await signIn({ interests: [] });
      await goes("profile/interests");
      for (const error of ["UNAUTHORIZED", "ACCOUNT_REMOVED"] as const) {
        vi.mocked(currentSession).mockResolvedValue({ ok: false, error });
        await goes("sign-up");
      }
    });

    it(`AC-06-16: without a database only the 503 text, and the tab title is always the same (${lang})`, async () => {
      const title = async () => (await generateMetadata({ params: Promise.resolve({ lang }) } as never)).title;
      await given("joined", "2027-01-04T12:00:00+02:00");
      await open(LeaveGate, lang);
      expect(await title()).toBe(m.leave.tabTitle);
      vi.mocked(currentSession).mockResolvedValue({ ok: false, error: "SERVICE_UNAVAILABLE" });
      await open(LeaveGate, lang);
      expect(screen.getByRole("alert").textContent).toBe(m.errors.SERVICE_UNAVAILABLE);
      expect(screen.queryByRole("heading")).toBeNull();
      expect(screen.queryByRole("navigation")).toBeNull();
      expect(await title()).toBe(m.leave.tabTitle);
    });

    it(`AC-06-17: what the page says (${lang})`, async () => {
      const cases: [string, string, boolean][] = [
        ["joined", "2027-01-04T12:00:00+02:00", false],
        ["joined", "2027-01-09T10:59:59+02:00", false],
        ["confirmed", "2027-01-08T10:59:59+02:00", false],
        ["confirmed", "2027-01-08T11:00:00+02:00", true],
      ];
      for (const [status, at, late] of cases) {
        await given(status, at);
        await open(LeaveGate, lang);
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(m.leave.title);
        expect(screen.getByText(lang === "uk" ? "Субота, 9 січня, 11:00" : "Saturday 9 January, 11:00")).toBeTruthy();
        expect(screen.queryByText(m.leave.noShow) !== null, `${status} ${at}`).toBe(late);
        expect(screen.queryByText(m.leave.free) !== null).toBe(!late);
        expect(screen.getByText(m.leave.week.replace("{date}", lang === "uk" ? "11 січня" : "11 January"))).toBeTruthy();
        expect(screen.getByText(m.leave.quiet)).toBeTruthy();
        expect(screen.getByRole("link", { name: m.leave.stay }).getAttribute("href")).toBe(`/${lang}/group`);
        expect(screen.queryByRole("navigation", { name: m.language.label })).toBeNull();
      }
    });
  }

  it("AC-06-18: nothing about the members is in what the server sends", async () => {
    const others: TestPerson[] = [];
    for (const name of ["Гістьа", "Гістьб", "Гістьв", "Гістьг"]) others.push(await person(test, others.length < 2 ? "female" : "male", { firstName: name }));
    await breakfast(test, SATURDAY, [me, ...others]);
    const members = await test.db.select().from(memberships);
    const tree = await LeaveGate({ lang: "uk" });
    // Only these values go to the browser.
    expect(Object.keys((tree as { props: object }).props).sort()).toEqual(["breakfastId", "joinAgain", "lang", "late", "start"]);
    const props = JSON.stringify((tree as { props: object }).props);
    for (const sent of [renderToStaticMarkup(tree), props]) {
      for (const p of [me, ...others]) for (const secret of [p.id, p.photoId]) expect(sent).not.toContain(secret);
      for (const member of members) expect(sent).not.toContain(member.id);
      expect(sent).not.toMatch(/Гість|Олена|photos|людей|<img/);
    }
  });
});
