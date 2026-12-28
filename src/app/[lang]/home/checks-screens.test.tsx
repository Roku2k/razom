// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

const database = vi.hoisted(() => {
  // jsdom brings its own Uint8Array, and PGlite takes photos only as the one of Node.
  globalThis.Uint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;
  return { current: null as unknown };
});

vi.mock("next/navigation", () => ({
  usePathname: () => "/uk/home",
  useSearchParams: () => new URLSearchParams(),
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
import { currentBreakfast } from "@/lib/breakfast/page-breakfast";
import { addConfirmed, addMember, breakfast, clockAt, person, SATURDAY, setStatus, SUNDAY, type TestPerson } from "@/lib/breakfast/test-helpers";
import { navigate } from "@/lib/navigate";
import { GroupGate } from "../group/gate";
import { LeaveGate } from "../group/leave/gate";
import { HomeGate } from "./gate";

type Lang = "uk" | "en";
type Session = Awaited<ReturnType<typeof currentSession>>;
const langs = ["uk", "en"] as const;
const FRIDAY = "2027-01-08T12:00:00+02:00";
const SATURDAY_MORNING = "2027-01-09T09:00:00+02:00";
const day = { uk: "Субота, 9 січня, 11:00", en: "Saturday 9 January, 11:00" };
const sunday = { uk: "Неділя, 10 січня, 11:00", en: "Sunday 10 January, 11:00" };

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
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 201 })));
  me = await person(test, "female", { firstName: "Олена" });
  const [user] = await test.db.select().from(users).where(eq(users.id, me.id));
  vi.mocked(currentSession).mockResolvedValue({ ok: true, user, tokenHash: "x" } as unknown as Session);
});
afterEach(() => {
  cleanup();
  setClock(null);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function open(gate: typeof HomeGate, lang: Lang = "uk") {
  cleanup();
  return render(await gate({ lang }));
}
const add = async (id: string, ...members: ["female" | "male", string][]) => {
  for (const [gender, status] of members) await addMember(test, id, (await person(test, gender)).id, status);
};
/** The box, as the texts in it. */
const notice = () => {
  const [title] = screen.getAllByRole("heading", { level: 2 });
  return title.closest(".border-sun") && [...title.closest("section")!.children].map((e) => e.textContent);
};
/** My breakfast on Saturday, cancelled because of too few members. */
const cancelledSaturday = async () => {
  const id = await breakfast(test, SATURDAY, [me]);
  clockAt(FRIDAY);
  return id;
};

describe("the notice", () => {
  for (const lang of langs) {
    const m = messages[lang].home;
    it(`AC-07-16: each reason of a cancellation (${lang})`, async () => {
      const cases: [string, string, (id: string) => Promise<void>, string?][] = [
        ["2027-01-08T11:00:00+02:00", "joined", async () => {}, m.cancelledJoined],
        ["2027-01-08T23:00:00+02:00", "confirmed", (id) => add(id, ["male", "confirmed"], ["male", "joined"]), m.cancelledConfirmed],
        ["2027-01-08T23:00:00+02:00", "joined", (id) => add(id, ["male", "confirmed"], ["male", "confirmed"], ["male", "confirmed"]), m.cancelledMix],
        [FRIDAY, "joined", async () => void (await test.db.update(breakfasts).set({ status: "cancelled" }))],
      ];
      for (const [at, status, prepare, reason] of cases) {
        await test.db.delete(breakfasts);
        const id = await breakfast(test, SATURDAY, [me]);
        await setStatus(test, me.id, status);
        await prepare(id);
        clockAt(at);
        await open(HomeGate, lang);
        expect(notice()).toEqual([m.cancelled, day[lang], ...(reason ? [reason] : []), m.cancelledFree]);
        expect(screen.getByRole("button", { name: m.join }).getAttribute("aria-disabled")).toBeNull();
      }
    });

    it(`AC-07-16, AC-07-18: a lost spot, with the grey button and no offer (${lang})`, async () => {
      await addConfirmed(test, await breakfast(test, SATURDAY, [me]));
      await breakfast(test, SUNDAY, [await person(test)]);
      clockAt("2027-01-08T23:00:00+02:00");
      await open(HomeGate, lang);
      const text = {
        uk: "Ви не підтвердили участь до пʼятниці, 23:00. Це не вважається неявкою.",
        en: "You didn't confirm by Friday, 23:00. This doesn't count as a no-show.",
      }[lang];
      expect(notice()).toEqual([m.lostSpot, day[lang], text]);
      expect(screen.getByRole("button", { name: m.join }).getAttribute("aria-disabled")).toBe("true");
      expect(screen.getByText(m.joinAgain.replace("{date}", lang === "uk" ? "11 січня" : "11 January"))).toBeTruthy();
      expect(screen.queryByText(m.offer)).toBeNull();
    });

    it(`AC-07-18: the offer after a cancellation, with a button that joins (${lang})`, async () => {
      await breakfast(test, SUNDAY, [await person(test), await person(test, "male")]);
      await cancelledSaturday();
      await open(HomeGate, lang);
      const card = screen.getByRole("heading", { level: 2, name: m.offer }).closest("section")!;
      expect(card.textContent).toContain(sunday[lang]);
      expect(card.textContent).toContain(lang === "uk" ? "У групі 2 людини" : "2 people in the group");
      expect(screen.queryByText(m.joinTitle)).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: m.join }));
      // The page itself may save the language (spec 05-join-screens, section 3.1).
      const sent = vi.mocked(fetch).mock.calls.filter(([url]) => url !== "/api/v1/me");
      expect(sent.map(([url, init]) => [url, init?.method])).toEqual([["/api/v1/breakfasts/join", "POST"]]);
      expect(navigate).toHaveBeenCalledExactlyOnceWith(`/${lang}/group`);
    });
  }

  it("AC-07-17: /group and /group/leave send to /home, and Group is grey", async () => {
    await cancelledSaturday();
    for (const gate of [GroupGate, LeaveGate]) await expect(open(gate)).rejects.toThrow("REDIRECT /uk/home");
    await open(HomeGate);
    expect(screen.getByRole("link", { name: messages.uk.menu.group }).getAttribute("aria-disabled")).toBe("true");

    await test.db.delete(breakfasts);
    await addConfirmed(test, await breakfast(test, SATURDAY, [me]));
    clockAt("2027-01-08T23:00:00+02:00");
    for (const gate of [GroupGate, LeaveGate]) await expect(open(gate)).rejects.toThrow("REDIRECT /uk/home");
  });

  it("AC-07-17: until 11:29:59, and never for a user who left", async () => {
    const id = await cancelledSaturday();
    clockAt("2027-01-09T11:29:59+02:00");
    await open(HomeGate);
    expect(notice()?.[0]).toBe(messages.uk.home.cancelled);
    clockAt("2027-01-09T11:30:00+02:00");
    await open(HomeGate);
    expect(notice()).toBeNull();

    clockAt(FRIDAY);
    await test.db.update(memberships).set({ status: "left" }).where(eq(memberships.breakfastId, id));
    await open(HomeGate);
    expect(notice()).toBeNull();
  });

  it("AC-07-17, EC-07-7: only about the breakfast that the user joined last", async () => {
    await cancelledSaturday();
    await open(HomeGate);
    const second = await breakfast(test, SUNDAY);
    await addMember(test, second, me.id, "joined", new Date(FRIDAY));
    await open(HomeGate);
    expect(screen.getByText(messages.uk.home.joined)).toBeTruthy();
    expect(screen.queryByText(messages.uk.home.cancelled)).toBeNull();

    await test.db.update(memberships).set({ status: "left" }).where(eq(memberships.breakfastId, second));
    await open(HomeGate);
    expect(notice()).toBeNull();

    await test.db.update(memberships).set({ status: "joined" }).where(eq(memberships.breakfastId, second));
    clockAt("2027-01-09T11:00:00+02:00");
    await open(HomeGate);
    expect(notice()?.slice(0, 2)).toEqual([messages.uk.home.cancelled, sunday.uk]);
  });
});

describe("the offer", () => {
  const unsuitable: [string, () => Promise<unknown>][] = [
    ["none", async () => {}],
    ["full", async () => add(await breakfast(test, SUNDAY), ["female", "joined"], ["female", "joined"], ["male", "joined"], ["male", "joined"], ["male", "joined"])],
    ["3 women", async () => add(await breakfast(test, SUNDAY), ["female", "joined"], ["female", "joined"], ["female", "joined"])],
  ];
  for (const [name, prepare] of unsuitable) {
    it(`AC-07-18: the usual card without a suitable breakfast (${name})`, async () => {
      await prepare();
      await cancelledSaturday();
      await open(HomeGate);
      expect(notice()?.[0]).toBe(messages.uk.home.cancelled);
      expect(screen.queryByText(messages.uk.home.offer)).toBeNull();
      expect(screen.getByText(messages.uk.home.joinTitle)).toBeTruthy();
    });
  }

  it("EC-07-8: after a cancellation on Friday 23:00 the breakfast on Sunday is offered", async () => {
    await breakfast(test, SUNDAY, [await person(test, "male")]);
    const id = await breakfast(test, SATURDAY, [me]);
    await add(id, ["male", "confirmed"], ["male", "joined"]);
    clockAt("2027-01-08T23:00:00+02:00");
    await open(HomeGate);
    expect(notice()?.[0]).toBe(messages.uk.home.cancelled);
    const card = screen.getByRole("heading", { level: 2, name: messages.uk.home.offer }).closest("section")!;
    expect(card.textContent).toContain(sunday.uk);
  });

  it("AC-07-18: no offer without a cancellation", async () => {
    await breakfast(test, SUNDAY, [await person(test)]);
    await open(HomeGate);
    expect(notice()).toBeNull();
    expect(screen.queryByText(messages.uk.home.offer)).toBeNull();
  });

  it("AC-07-19: nothing that names the offered breakfast or its members", async () => {
    const people = [await person(test, "female", { firstName: "Гістьа" }), await person(test, "male", { firstName: "Гістьб" })];
    const offered = await breakfast(test, SUNDAY, people);
    await cancelledSaturday();
    const members = await test.db.select().from(memberships).where(eq(memberships.breakfastId, offered));
    const secrets = [offered, ...members.map((m) => m.id), ...people.flatMap((p) => [p.id, p.photoId]), "Гість"];
    const { container } = await open(HomeGate);
    expect(container.textContent).toContain(sunday.uk);
    // The page data has only the date and the number, so nothing else can reach the browser.
    const [user] = await test.db.select().from(users).where(eq(users.id, me.id));
    const page = await currentBreakfast(user as never);
    expect(page?.offer).toEqual({ startsAt: SUNDAY, count: 2 });
    for (const secret of secrets) for (const sent of [container.innerHTML, JSON.stringify(page)]) expect(sent).not.toContain(secret);
  });
});

it("AC-07-8: the code of the pages runs the checks", async () => {
  const id = await breakfast(test, SATURDAY, [me]);
  clockAt("2027-01-08T11:00:00+02:00");
  await open(HomeGate);
  const [row] = await test.db.select().from(breakfasts).where(eq(breakfasts.id, id));
  expect([row.status, row.cancelReason]).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
});

describe("AC-07-20: the badge, the line and the circles", () => {
  const free = (root: Element) => root.querySelectorAll("[data-free-spot]").length;
  for (const lang of langs) {
    const m = messages[lang].group;
    it(`AC-07-20: for each status, also when members have left (${lang})`, async () => {
      const rows: [string, string, string, number, number][] = [
        ["2027-01-04T12:00:00+02:00", "forming", m.looking, 2, 1],
        ["2027-01-04T12:00:00+02:00", "forming", m.forming, 3, 0],
        [FRIDAY, "scheduled", m.waiting, 3, 0],
        [FRIDAY, "scheduled", m.waiting, 2, 0],
        [SATURDAY_MORNING, "confirmed", m.on, 3, 0],
        [SATURDAY_MORNING, "confirmed", m.on, 2, 0],
        [SATURDAY_MORNING, "confirmed", m.on, 1, 0],
      ];
      for (const [at, status, badge, count, dashed] of rows) {
        await test.db.delete(breakfasts);
        const id = await breakfast(test, SATURDAY, [me], { status });
        await setStatus(test, me.id, "confirmed");
        await add(id, ...Array.from({ length: count - 1 }, () => ["male", "confirmed"] as ["male", string]));
        clockAt(at);
        const { container } = await open(GroupGate, lang);
        const all = [m.looking, m.forming, m.waiting, m.on];
        expect(all.filter((text) => screen.queryByText(text)), `${status} ${count}`).toEqual([badge]);
        const line = { uk: ["У групі 1 людина", "У групі 2 людини", "У групі 3 людини"], en: ["1 person in the group", "2 people in the group", "3 people in the group"] };
        expect(screen.getByText(line[lang][count - 1])).toBeTruthy();
        expect(container.textContent).not.toMatch(dashed ? /^$/ : /Потріб|more needed/);
        expect(free(container)).toBe(dashed);
        expect(screen.queryByText(m.alone)).toBeNull();
        expect(free((await open(HomeGate, lang)).container)).toBe(dashed);
      }
    });
  }
});

it("AC-07-21: the texts of the spec, and the old ones are gone", () => {
  expect(messages.uk).toMatchObject({
    home: {
      cancelled: "Сніданок скасовано",
      cancelledJoined: "Приєдналося менше ніж 3 людини, а цього замало для сніданку.",
      cancelledConfirmed: "Участь підтвердили менше ніж 3 людини, а цього замало для сніданку.",
      cancelledMix: "Цього разу не вдалося зібрати змішану групу.",
      cancelledFree: "Це не впливає на вашу відвідуваність.",
      lostSpot: "Ваше місце звільнилося",
      lostSpotText: "Ви не підтвердили участь до {day, select, fri {пʼятниці} sat {суботи} other {неділі}}, {time}. Це не вважається неявкою.",
      offer: "Найближчий сніданок з вільним місцем",
    },
    group: {
      waiting: "Чекаємо підтверджень",
      on: "Сніданок відбудеться",
    },
  });
  expect(messages.en).toMatchObject({
    home: {
      cancelled: "The breakfast is cancelled",
      cancelledJoined: "Fewer than 3 people joined, and that's not enough for a breakfast.",
      cancelledConfirmed: "Fewer than 3 people confirmed, and that's not enough for a breakfast.",
      cancelledMix: "We couldn't put together a mixed group this time.",
      cancelledFree: "This doesn't affect your attendance record.",
      lostSpot: "Your spot was released",
      lostSpotText: "You didn't confirm by {day, select, fri {Friday} sat {Saturday} other {Sunday}}, {time}. This doesn't count as a no-show.",
      offer: "The next breakfast with a free spot",
    },
    group: {
      waiting: "Waiting for confirmations",
      on: "The breakfast is on",
    },
  });
  for (const lang of langs) {
    expect(Object.keys(messages[lang].group)).not.toContain("confirmClosed");
    expect(Object.keys(messages[lang].group)).not.toContain("confirmClosedText");
  }
});
