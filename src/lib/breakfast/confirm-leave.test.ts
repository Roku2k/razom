import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { breakfasts, events, memberships } from "@/db/schema";
import { messages } from "@/i18n/messages";
import { setClock } from "@/lib/auth/clock";
import type { Db } from "@/lib/auth/deps";
import { createTestDb, fakeServices, makeDeps, resetTables, SECRET, type TestDb } from "@/lib/auth/test-helpers";
import { getPhoto, json, removeUser } from "@/lib/profile/test-helpers";
import {
  addConfirmed,
  breakfast,
  clockAt,
  confirm,
  getBreakfast,
  join,
  leave,
  person,
  SATURDAY,
  setStatus,
  SUNDAY,
  type TestPerson,
} from "./test-helpers";

let test: TestDb;
let deps: ReturnType<typeof makeDeps>;
let me: TestPerson;

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(async () => {
  await test.client.close();
});
beforeEach(async () => {
  await resetTables(test);
  deps = makeDeps(test, fakeServices());
  vi.stubEnv("AUTH_SECRET", SECRET);
  clockAt("2027-01-04T12:00:00+02:00");
  me = await person(test);
});
afterEach(() => {
  setClock(null);
  vi.unstubAllEnvs();
});

const ACCEPT = '{"acceptNoShow":true}';
/** `status` is the HTTP status, also when the body has a field with this name. */
const answer = async (res: Response) => {
  const body = await json(res);
  return { ...body, code: body.error?.code, message: body.error?.message, status: res.status };
};
const row = async (userId = me.id) => {
  const [found] = await test.db.select().from(memberships).where(eq(memberships.userId, userId));
  return found;
};
const eventNames = async () => (await test.db.select().from(events).orderBy(events.id)).map((e) => e.name);
/** A fresh breakfast with `me` in this status, and with three confirmed members. */
async function given(status: string, startsAt = SATURDAY) {
  await test.db.delete(breakfasts);
  const id = await breakfast(test, startsAt, [me]);
  await setStatus(test, me.id, status);
  await addConfirmed(test, id);
  return id;
}

it("AC-06-1: who gets 401, 403, 404, 409 and 503, and nothing is saved", async () => {
  const id = await given("joined");
  for (const call of [confirm, leave]) {
    expect(await answer(await call(deps, undefined, id))).toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    const noDb = makeDeps(test, fakeServices(), { configured: () => false });
    expect(await answer(await call(noDb, me.token, id))).toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
    for (const unknown of ["00000000-0000-4000-8000-000000000000", "abc"]) {
      expect(await answer(await call(deps, me.token, unknown))).toMatchObject({ status: 404, code: "NOT_FOUND" });
    }
    const outsider = await person(test);
    expect(await answer(await call(deps, outsider.token, id))).toMatchObject({ status: 403, code: "NOT_A_MEMBER" });
    for (const status of ["left", "lost_spot"]) {
      await setStatus(test, me.id, status);
      // Spec 07, section 6: a member who lost the spot can't confirm because of the time.
      const late = call === confirm && status === "lost_spot";
      const expected = late ? { status: 409, code: "CONFIRM_CLOSED" } : { status: 403, code: "NOT_A_MEMBER" };
      expect(await answer(await call(deps, me.token, id)), status).toMatchObject(expected);
      expect((await row()).status).toBe(status);
    }
    await setStatus(test, me.id, "joined");
    await test.db.update(breakfasts).set({ status: "cancelled" });
    const cancelled = await call(deps, me.token, id);
    expect(cancelled.headers.get("cache-control")).toBe("no-store");
    expect(await answer(cancelled)).toMatchObject({ status: 409, code: "BREAKFAST_CANCELLED" });
    await test.db.update(breakfasts).set({ status: "forming" });
  }
  await removeUser(test, me.id);
  for (const call of [confirm, leave]) {
    expect(await answer(await call(deps, me.token, id))).toMatchObject({ status: 403, code: "ACCOUNT_REMOVED" });
  }
  expect(await row()).toMatchObject({ status: "joined", confirmedAt: null, leftAt: null });
  expect(await eventNames()).toEqual([]);
});

describe("confirming", () => {
  it("AC-06-2: the user is confirmed, and the time is saved", async () => {
    const id = await given("joined");
    const res = await confirm(deps, me.token, id.toUpperCase());
    expect(res.headers.get("cache-control")).toBe("no-store");
    const members = (await json(res.clone())).members;
    expect(await answer(res)).toMatchObject({ status: 200, id, myStatus: "confirmed" });
    expect(members.filter((m: { isMe: boolean }) => m.isMe)).toHaveLength(1);
    expect(members).toHaveLength(4);
    expect(await row()).toMatchObject({ status: "confirmed", confirmedAt: new Date("2027-01-04T10:00:00Z"), leftAt: null });
  });

  it("AC-06-3: possible until Friday 22:59:59; confirming twice gives ALREADY_CONFIRMED", async () => {
    clockAt("2027-01-08T22:59:59+02:00");
    const id = await given("joined");
    expect((await confirm(deps, me.token, id)).status).toBe(200);
    for (const at of ["2027-01-08T22:59:59+02:00", "2027-01-08T23:00:00+02:00"]) {
      clockAt(at);
      expect(await answer(await confirm(deps, me.token, id))).toMatchObject({ status: 409, code: "ALREADY_CONFIRMED" });
    }
    const late = await given("joined");
    expect(await answer(await confirm(deps, me.token, late))).toMatchObject({ status: 409, code: "CONFIRM_CLOSED" });
    // The 12 h check took the spot (spec 07).
    expect(await row()).toMatchObject({ status: "lost_spot", confirmedAt: null });
  });

  it("AC-06-3: the same user twice with Promise.all: one 200 and one 409", async () => {
    const id = await given("joined");
    const all = await Promise.all([confirm(deps, me.token, id), confirm(deps, me.token, id)]);
    expect(all.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  const clocks = [
    ["2027-03-28T08:00:00Z", "2027-03-27T21:59:59+02:00", "2027-03-27T22:00:00+02:00"],
    ["2027-10-31T09:00:00Z", "2027-10-30T23:59:59+03:00", "2027-10-31T00:00:00+03:00"],
  ];
  for (const [startsAt, last, closed] of clocks) {
    it(`AC-06-4: when the clocks change, the last second for ${startsAt} is ${last}`, async () => {
      const id = await given("joined", startsAt);
      clockAt(last);
      expect((await confirm(deps, me.token, id)).status).toBe(200);
      const late = await given("joined", startsAt);
      clockAt(closed);
      expect((await answer(await confirm(deps, me.token, late))).code).toBe("CONFIRM_CLOSED");
    });
  }
});

describe("leaving", () => {
  const cases: [string, string, string | undefined, object, string?][] = [
    ["joined", "2027-01-04T12:00:00+02:00", undefined, { status: 200, noShowRecorded: false }],
    ["joined", "2027-01-08T11:00:00+02:00", undefined, { status: 200, noShowRecorded: false }],
    ["joined", "2027-01-08T22:59:59+02:00", undefined, { status: 200, noShowRecorded: false }],
    ["confirmed", "2027-01-08T10:59:59+02:00", undefined, { status: 200, noShowRecorded: false }],
    ["confirmed", "2027-01-08T11:00:00+02:00", undefined, { status: 409, code: "NO_SHOW_WARNING" }],
    ["confirmed", "2027-01-08T11:00:00+02:00", ACCEPT, { status: 200, noShowRecorded: true }],
    ["confirmed", "2027-01-09T10:59:59+02:00", ACCEPT, { status: 200, noShowRecorded: true }],
    ["confirmed", "2027-01-09T11:00:00+02:00", ACCEPT, { status: 409, code: "ALREADY_STARTED" }],
    ["arrived", "2027-01-09T10:55:00+02:00", ACCEPT, { status: 409, code: "CANNOT_LEAVE_AFTER_ARRIVAL" }],
    ["confirmed", "2027-01-09T10:59:59+02:00", undefined, { status: 200, noShowRecorded: false }, SUNDAY],
    ["confirmed", "2027-01-09T11:00:00+02:00", undefined, { status: 409, code: "NO_SHOW_WARNING" }, SUNDAY],
  ];
  for (const [status, at, body, expected, startsAt] of cases) {
    it(`AC-06-5: ${status}, ${at}, ${body ?? "no body"}, ${startsAt ? "Sunday" : "Saturday"}: ${JSON.stringify(expected)}`, async () => {
      const id = await given(status, startsAt);
      const confirmedAt = new Date("2027-01-04T10:00:00Z");
      if (status !== "joined") await test.db.update(memberships).set({ confirmedAt });
      const before = await row();
      clockAt(at);
      const res = await leave(deps, me.token, id, body);
      const found = await answer(res);
      expect(found).toMatchObject({ ...expected, ...(res.ok && { pausedUntil: null }) });
      if (!res.ok) return expect(await row()).toEqual(before);
      expect(await row()).toEqual({ ...before, status: "left", leftAt: new Date(at) });
    });
  }

  it("AC-06-6: only exactly true counts as having seen the warning", async () => {
    clockAt("2027-01-08T11:00:00+02:00");
    const id = await given("confirmed");
    for (const body of [undefined, "", "{", "null", "true", "[]", "{}", '{"acceptNoShow":"true"}', '{"acceptNoShow":1}']) {
      expect((await answer(await leave(deps, me.token, id, body))).code, String(body)).toBe("NO_SHOW_WARNING");
    }
    const late = await leave(deps, me.token, id, '{"acceptNoShow":true,"other":1}');
    expect(await json(late)).toEqual({ noShowRecorded: true, status: "active", pausedUntil: null });

    clockAt("2027-01-04T12:00:00+02:00");
    const free = await leave(deps, me.token, await given("confirmed"), ACCEPT);
    expect(await json(free)).toEqual({ noShowRecorded: false, status: "active", pausedUntil: null });
  });

  it("AC-06-7: the spot is free, and the group and its photos are closed to who left", async () => {
    const others = [await person(test, "female"), await person(test, "male"), await person(test, "male"), await person(test, "male")];
    const id = await breakfast(test, SATURDAY, [me, ...others]);
    expect((await getPhoto(deps, me.token, others[0].photoId)).status).toBe(200);
    expect((await leave(deps, me.token, id)).status).toBe(200);

    expect((await json(await getBreakfast(deps, others[0].token, id))).members).toHaveLength(4);
    expect((await answer(await getBreakfast(deps, me.token, id))).code).toBe("NOT_A_MEMBER");
    expect((await getPhoto(deps, me.token, others[0].photoId)).status).toBe(404);
    expect((await answer(await leave(deps, me.token, id))).code).toBe("NOT_A_MEMBER");
    expect(await json(await join(deps, (await person(test, "female")).token))).toMatchObject({ id });
  });

  it("AC-06-7: twice with Promise.all: one 200 and one 403; confirming at the same time breaks nothing", async () => {
    const id = await given("joined");
    const all = await Promise.all([leave(deps, me.token, id), leave(deps, me.token, id)]);
    expect(all.map((r) => r.status).sort()).toEqual([200, 403]);

    const again = await given("joined");
    const [confirmed, left] = await Promise.all([confirm(deps, me.token, again), leave(deps, me.token, again)]);
    expect([200, 403]).toContain(confirmed.status);
    expect(left.status).toBe(200);
    expect((await row()).status).toBe("left");
  });

  it("AC-06-8: the week stays used after leaving", async () => {
    await leave(deps, me.token, await given("joined"));
    expect((await json(await join(deps, me.token))).error).toMatchObject({
      code: "WEEKLY_LIMIT_REACHED",
      nextAvailableWeek: "2027-01-16",
    });
  });
});

describe("saving", () => {
  it("AC-06-9: the events, in their order, and only for what was done", async () => {
    const id = await given("joined");
    await confirm(deps, me.token, id);
    await confirm(deps, me.token, id);
    expect(await eventNames()).toEqual(["confirmed"]);
    clockAt("2027-01-08T12:00:00+02:00");
    await leave(deps, me.token, id);
    expect(await eventNames()).toEqual(["confirmed"]);
    await leave(deps, me.token, id, ACCEPT);
    await leave(deps, me.token, id, ACCEPT);
    expect(await eventNames()).toEqual(["confirmed", "left", "no_show"]);
    for (const e of await test.db.select().from(events)) expect(e).toMatchObject({ userId: me.id, breakfastId: id });

    await leave(deps, me.token, await given("joined"), ACCEPT);
    expect(await eventNames()).toEqual(["confirmed", "left", "no_show", "left"]);
  });

  it("AC-06-9: a failing event does not change the answer", async () => {
    const failing = makeDeps(test, fakeServices(), { logEvent: () => Promise.reject(new Error("no")) });
    const id = await given("joined");
    expect((await confirm(failing, me.token, id)).status).toBe(200);
    clockAt("2027-01-08T12:00:00+02:00");
    expect((await leave(failing, me.token, id, ACCEPT)).status).toBe(200);
  });

  it("AC-06-10: both take the lock of joining before anything else in the transaction", async () => {
    const id = await given("joined");
    const inTransaction: string[] = [];
    let open = false;
    const logged = drizzle(test.client, { logger: { logQuery: (q) => void (open && inTransaction.push(q)) } });
    const transaction = logged.transaction.bind(logged);
    logged.transaction = async (run, config) => {
      open = true;
      try {
        return await transaction(run, config);
      } finally {
        open = false;
      }
    };
    const d = makeDeps(test, fakeServices(), { getDb: () => logged as unknown as Db });
    const other = await person(test);
    for (const call of [() => join(d, other.token), () => confirm(d, me.token, id), () => leave(d, me.token, id)]) {
      inTransaction.length = 0;
      expect((await call()).ok).toBe(true);
      expect(inTransaction[0]).toMatch(/pg_advisory_xact_lock/);
      expect(inTransaction.length).toBeGreaterThan(2);
    }
  });

  it("AC-06-10: when saving fails: 503, nothing saved, one log line", async () => {
    const id = await given("joined");
    await test.client.exec("alter table memberships add constraint stuck check (status = 'joined') not valid");
    try {
      for (const call of [confirm, leave]) {
        deps.log.mockClear();
        expect(await answer(await call(deps, me.token, id))).toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
        expect(deps.log.mock.calls).toEqual([["Breakfast request failed"]]);
      }
    } finally {
      await test.client.exec("alter table memberships drop constraint stuck");
    }
    expect(await row()).toMatchObject({ status: "joined", confirmedAt: null, leftAt: null });
    expect(await eventNames()).toEqual([]);
  });
});

it("AC-06-11: every new error has its text in both languages", async () => {
  const errors: [string, () => Promise<[string, typeof leave | typeof confirm]>][] = [
    ["BREAKFAST_CANCELLED", async () => {
      const id = await given("joined");
      await test.db.update(breakfasts).set({ status: "cancelled" });
      return [id, confirm];
    }],
    ["ALREADY_CONFIRMED", async () => [await given("confirmed"), confirm]],
    ["CONFIRM_CLOSED", async () => {
      clockAt("2027-01-09T00:00:00+02:00");
      return [await given("joined"), confirm];
    }],
    ["NO_SHOW_WARNING", async () => [await given("confirmed"), leave]],
    ["CANNOT_LEAVE_AFTER_ARRIVAL", async () => [await given("arrived"), leave]],
    ["ALREADY_STARTED", async () => {
      clockAt("2027-01-09T11:00:00+02:00");
      return [await given("confirmed"), leave];
    }],
  ];
  const texts = {
    BREAKFAST_CANCELLED: ["Цей сніданок скасовано.", "This breakfast was cancelled."],
    ALREADY_CONFIRMED: ["Ви вже підтвердили участь.", "You have already confirmed."],
    CONFIRM_CLOSED: ["Час на підтвердження минув.", "The time to confirm has passed."],
    ALREADY_STARTED: ["Сніданок уже почався.", "The breakfast has already started."],
    CANNOT_LEAVE_AFTER_ARRIVAL: ["Ви вже на сніданку, тому вийти не можна.", "You have already arrived, so you can't leave."],
    NO_SHOW_WARNING: ["Це вважатиметься неявкою.", "This will count as a no-show."],
  } as Record<string, string[]>;
  for (const [code, prepare] of errors) {
    const [id, call] = await prepare();
    for (const [i, lang] of (["uk", "en"] as const).entries()) {
      const init = { method: "POST", headers: { authorization: `Bearer ${me.token}`, "accept-language": lang } };
      const { handleConfirm, handleLeave } = await import("./index");
      const handler = call === confirm ? handleConfirm : handleLeave;
      const found = await answer(await handler(new Request("http://localhost/x", init), id, deps));
      expect(found).toMatchObject({ code, message: texts[code][i] });
      expect((messages[lang].errors as Record<string, string>)[code]).toBe(texts[code][i]);
    }
  }
});
