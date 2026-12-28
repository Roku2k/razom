import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { breakfasts, events, memberships } from "@/db/schema";
import { setClock } from "@/lib/auth/clock";
import type { Db } from "@/lib/auth/deps";
import { createTestDb, fakeServices, makeDeps, resetTables, SECRET, type TestDb } from "@/lib/auth/test-helpers";
import { getPhoto, json } from "@/lib/profile/test-helpers";
import {
  addMember,
  breakfast,
  clockAt,
  confirm,
  getBreakfast,
  join,
  leave,
  listMine,
  person,
  SATURDAY,
  SUNDAY,
  type TestPerson,
} from "./test-helpers";

let test: TestDb;
let deps: ReturnType<typeof makeDeps>;
/** Is in no breakfast unless a test says so. */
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

const CHECK_24 = "2027-01-08T11:00:00+02:00";
const CHECK_12 = "2027-01-08T23:00:00+02:00";
const ACCEPT = '{"acceptNoShow":true}';

/** A breakfast with members like `f joined` or `m confirmed`. */
async function group(members: string[], startsAt = SATURDAY, status = "forming") {
  const id = await breakfast(test, startsAt, [], { status });
  const people: TestPerson[] = [];
  for (const member of members) {
    const [gender, memberStatus] = member.split(" ");
    const p = await person(test, gender === "f" ? "female" : "male");
    await addMember(test, id, p.id, memberStatus);
    people.push(p);
  }
  return { id, people };
}
const state = async (id: string) => {
  const [b] = await test.db.select().from(breakfasts).where(eq(breakfasts.id, id));
  return [b.status, b.cancelReason];
};
const statuses = async (id: string) =>
  (await test.db.select().from(memberships).where(eq(memberships.breakfastId, id))).map((m) => m.status).sort();
const saved = async () =>
  (await test.db.select().from(events).orderBy(events.id)).map((e) => ({ name: e.name, user: e.userId, breakfast: e.breakfastId }));
/** Any request of somebody who is not in the breakfast. */
const look = async (at: string, d = deps) => {
  clockAt(at);
  return listMine(d, me.token);
};
const code = async (res: Response) => (await json(res)).error?.code;

describe("the 24 h check", () => {
  for (const members of [["f joined", "m confirmed"], ["f left", "m left"], []]) {
    it(`AC-07-1: ${members.join(", ") || "nobody"}: cancelled at 11:00:00, not a second before`, async () => {
      const { id } = await group(members);
      await look("2027-01-08T10:59:59+02:00");
      expect(await state(id)).toEqual(["forming", null]);
      expect(await saved()).toEqual([]);
      await look(CHECK_24);
      expect(await state(id)).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
      expect(await statuses(id)).toEqual(members.map((m) => m.split(" ")[1]).sort());
      expect(await saved()).toEqual([{ name: "cancelled", user: null, breakfast: id }]);
    });
  }

  it("AC-07-2: with 3 active members it is scheduled, and members who left don't count", async () => {
    const three = await group(["m joined", "m joined", "m confirmed"]);
    const two = await group(["f joined", "f confirmed", "m left", "m left"]);
    await look(CHECK_24);
    expect(await state(three.id)).toEqual(["scheduled", null]);
    expect(await state(two.id)).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
  });
});

describe("the 12 h check", () => {
  const f = "f confirmed";
  const m = "m confirmed";
  const rows: [string[], string, string | null, number][] = [
    [[f, m, "f joined", "m joined", "m joined"], "cancelled", "NOT_ENOUGH_CONFIRMED", 0],
    [[m, m, "f joined"], "cancelled", "NOT_ENOUGH_CONFIRMED", 0],
    [[m, m, m, "f joined", "f joined"], "cancelled", "NO_WOMEN", 0],
    [[f, f, f], "confirmed", null, 0],
    [[m, m, f, "f joined", "m joined"], "confirmed", null, 2],
  ];
  for (const [members, status, reason, lost] of rows) {
    it(`AC-07-3: ${members.join(", ")}: ${reason ?? status}`, async () => {
      const { id, people } = await group(members);
      await look("2027-01-08T22:59:59+02:00");
      expect(await state(id)).toEqual(["scheduled", null]);
      const before = await statuses(id);
      await look(CHECK_12);
      expect(await state(id)).toEqual([status, reason]);
      expect(await statuses(id)).toEqual(lost ? before.map((s) => (s === "joined" ? "lost_spot" : s)).sort() : before);

      // AC-07-11: only a member who lost the spot has an event.
      const unconfirmed = people.filter((_, i) => members[i].endsWith("joined"));
      const removed = unconfirmed.map((p) => ({ name: "removed_unconfirmed", user: p.id, breakfast: id }));
      const expected = lost ? removed : reason ? [{ name: "cancelled", user: null, breakfast: id }] : [];
      const byUser = (a: { user: string | null }, b: { user: string | null }) => (a.user! < b.user! ? -1 : 1);
      expect((await saved()).sort(byUser)).toEqual(expected.sort(byUser));
    });
  }

  it("AC-07-4: members who leave after it do not cancel the breakfast", async () => {
    const { id, people } = await group([f, m, m]);
    await look(CHECK_12);
    for (const p of people.slice(0, 2)) expect((await leave(deps, p.token, id, ACCEPT)).status).toBe(200);
    await look("2027-01-09T10:00:00+02:00");
    expect(await state(id)).toEqual(["confirmed", null]);
    expect(await statuses(id)).toEqual(["confirmed", "left", "left"]);
  });
});

for (const [startsAt, before24, at24, before12, at12] of [
  ["2027-03-28T08:00:00Z", "2027-03-27T09:59:59+02:00", "2027-03-27T10:00:00+02:00", "2027-03-27T21:59:59+02:00", "2027-03-27T22:00:00+02:00"],
  ["2027-10-31T09:00:00Z", "2027-10-30T11:59:59+03:00", "2027-10-30T12:00:00+03:00", "2027-10-30T23:59:59+03:00", "2027-10-31T00:00:00+03:00"],
]) {
  it(`AC-07-5: when the clocks change, for ${startsAt} at ${at24} and ${at12}`, async () => {
    const { id } = await group(["f confirmed", "f confirmed", "m confirmed"], startsAt);
    for (const [at, status] of [[before24, "forming"], [at24, "scheduled"], [before12, "scheduled"], [at12, "confirmed"]]) {
      await look(at);
      expect((await state(id))[0], at).toBe(status);
    }
  });
}

it("AC-07-6, AC-07-7: one request runs both checks, for every breakfast", async () => {
  const on = await group(["f confirmed", "m confirmed", "m confirmed"]);
  const unconfirmed = await group(["f joined", "m joined", "m joined"]);
  const small = await group(["f joined", "m joined"]);
  const sunday = await group(["f joined", "m joined"], SUNDAY);
  await look("2027-01-08T10:59:00+02:00");
  await look("2027-01-09T00:00:00+02:00");
  expect(await state(on.id)).toEqual(["confirmed", null]);
  expect(await state(unconfirmed.id)).toEqual(["cancelled", "NOT_ENOUGH_CONFIRMED"]);
  expect(await state(small.id)).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
  expect(await state(sunday.id)).toEqual(["forming", null]);
});

it("EC-07-1: a breakfast that is over still gets its status", async () => {
  const { id } = await group(["f confirmed", "m confirmed", "m confirmed", "m joined"]);
  await look("2027-01-12T12:00:00+02:00");
  expect(await state(id)).toEqual(["confirmed", null]);
  expect(await statuses(id)).toEqual(["confirmed", "confirmed", "confirmed", "lost_spot"]);
});

describe("when they run", () => {
  const endpoints: [string, (id: string, token: string) => Promise<Response>][] = [
    ["POST /breakfasts/join", (_, token) => join(deps, token)],
    ["POST /breakfasts/{id}/confirm", (id, token) => confirm(deps, token, id)],
    ["POST /breakfasts/{id}/leave", (id, token) => leave(deps, token, id)],
    ["GET /breakfasts/{id}", (id, token) => getBreakfast(deps, token, id)],
    ["GET /me/breakfasts", (_, token) => listMine(deps, token)],
  ];
  for (const [name, call] of endpoints) {
    it(`AC-07-8: ${name} runs them first`, async () => {
      const { id, people } = await group(["f joined", "m joined"]);
      clockAt(CHECK_24);
      await call(id, people[0].token);
      expect(await state(id)).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
      expect(await saved()).toContainEqual({ name: "cancelled", user: null, breakfast: id });
    });
  }

  it("AC-07-9: leaving at 11:00:00 comes after the check", async () => {
    const three = await group(["f joined", "m joined", "m confirmed"]);
    const two = await group(["f joined", "m joined"]);
    clockAt(CHECK_24);
    const free = await leave(deps, three.people[0].token, three.id);
    expect(await json(free)).toMatchObject({ noShowRecorded: false });
    expect(await state(three.id)).toEqual(["scheduled", null]);
    expect(await code(await leave(deps, three.people[2].token, three.id))).toBe("NO_SHOW_WARNING");
    expect(await json(await leave(deps, three.people[2].token, three.id, ACCEPT))).toMatchObject({ noShowRecorded: true });

    expect(await code(await leave(deps, two.people[0].token, two.id))).toBe("BREAKFAST_CANCELLED");
    expect(await statuses(two.id)).toEqual(["joined", "joined"]);
    expect(await state(two.id)).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
  });

  it("AC-07-9: the check stays saved when the same request made it and then failed", async () => {
    const { id, people } = await group(["f joined", "m joined"]);
    clockAt(CHECK_24);
    expect(await code(await leave(deps, people[0].token, id))).toBe("BREAKFAST_CANCELLED");
    expect(await state(id)).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
    expect(await saved()).toEqual([{ name: "cancelled", user: null, breakfast: id }]);
  });

  it("AC-07-10: with nothing due a GET has one query for them; otherwise the lock comes first", async () => {
    await group(["f joined", "m joined"]);
    const queries: string[] = [];
    let first: string | undefined;
    const logged = drizzle(test.client, { logger: { logQuery: (q) => void queries.push(q) } });
    const original = logged.transaction.bind(logged);
    const transaction = vi.fn<typeof logged.transaction>(async (run, config) => {
      const from = queries.length;
      const result = await original(run, config);
      first = queries[from];
      return result;
    });
    logged.transaction = transaction as typeof logged.transaction;
    const d = makeDeps(test, fakeServices(), { getDb: () => logged as unknown as Db });

    await look("2027-01-08T10:59:59+02:00", d);
    expect(transaction).not.toHaveBeenCalled();
    expect(queries.filter((q) => /from "breakfasts"/.test(q))).toHaveLength(1);
    await look(CHECK_24, d);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(first).toMatch(/pg_advisory_xact_lock/);
  });

  it("AC-07-11: requests at the same moment save each event once", async () => {
    const small = await group(["f joined", "m joined"], SUNDAY);
    const on = await group(["f confirmed", "m confirmed", "m confirmed", "m joined"]);
    clockAt("2027-01-09T11:00:00+02:00");
    await Promise.all(Array.from({ length: 4 }, () => listMine(deps, me.token)));
    expect((await saved()).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "cancelled", user: null, breakfast: small.id },
      { name: "removed_unconfirmed", user: on.people[3].id, breakfast: on.id },
    ]);
  });

  it("AC-07-11: a failing event does not change the answer", async () => {
    const { id } = await group(["f joined", "m joined"]);
    const failing = makeDeps(test, fakeServices(), { logEvent: () => Promise.reject(new Error("no")) });
    expect((await look(CHECK_24, failing)).status).toBe(200);
    expect(await state(id)).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
  });

  it("AC-07-12: when the 12 h check cannot be saved: 503, one log line, nothing saved, and later it works", async () => {
    const { id } = await group(["f confirmed", "m confirmed", "m confirmed", "m joined"], SATURDAY, "scheduled");
    const other = await group(["f joined"]);
    await test.client.exec(`create function fail() returns trigger language plpgsql as $$ begin
      if new.status = 'confirmed' then raise exception 'secret'; end if; return new; end $$;
      create trigger fail before update on breakfasts for each row execute function fail();`);
    try {
      for (const call of [() => look(CHECK_12), () => join(deps, me.token)]) {
        deps.log.mockClear();
        const res = await call();
        expect([res.status, await code(res)]).toEqual([503, "SERVICE_UNAVAILABLE"]);
        expect(deps.log.mock.calls).toEqual([["Breakfast request failed"]]);
      }
      expect(await state(id)).toEqual(["scheduled", null]);
      expect(await state(other.id)).toEqual(["forming", null]);
      expect(await statuses(id)).toContain("joined");
      expect(await saved()).toEqual([]);
    } finally {
      await test.client.exec("drop trigger fail on breakfasts; drop function fail();");
    }
    expect((await look(CHECK_12)).status).toBe(200);
    expect(await state(id)).toEqual(["confirmed", null]);
  });
});

describe("the API", () => {
  it("AC-07-13: the reason of a cancelled breakfast, which is not upcoming", async () => {
    const { id, people } = await group(["f joined", "m joined"]);
    const [{ token }] = people;
    expect((await json(await getBreakfast(deps, token, id))).cancelReason).toBeNull();
    clockAt(CHECK_24);
    expect(await json(await getBreakfast(deps, token, id))).toMatchObject({ status: "cancelled", cancelReason: "NOT_ENOUGH_JOINED" });
    expect(await json(await listMine(deps, token))).toEqual({ upcoming: [], past: [] });
  });

  it("AC-07-14: what a member who lost the spot gets", async () => {
    const { id, people } = await group(["f confirmed", "m confirmed", "m confirmed", "f joined"]);
    const [other, , , lost] = people;
    clockAt(CHECK_12);
    const late = await confirm(deps, lost.token, id);
    expect([late.status, await code(late)]).toEqual([409, "CONFIRM_CLOSED"]);
    for (const res of [await getBreakfast(deps, lost.token, id), await leave(deps, lost.token, id, ACCEPT)]) {
      expect([res.status, await code(res)]).toEqual([403, "NOT_A_MEMBER"]);
    }
    expect((await getPhoto(deps, lost.token, other.photoId)).status).toBe(404);
    expect(await statuses(id)).toContain("lost_spot");
  });

  it("AC-07-15: joining at the moment of the cancellation gives the open breakfast on Sunday", async () => {
    const saturday = await group(["f joined", "m joined"]);
    const sunday = await group(["m joined"], SUNDAY);
    clockAt(CHECK_24);
    expect(await json(await join(deps, saturday.people[0].token))).toMatchObject({ id: sunday.id, startsAt: SUNDAY });
    expect(await state(saturday.id)).toEqual(["cancelled", "NOT_ENOUGH_JOINED"]);
  });

  it("AC-07-15: without an open breakfast joining at that moment makes a new one", async () => {
    const saturday = await group(["f joined", "m joined"]);
    clockAt(CHECK_24);
    const joined = await json(await join(deps, saturday.people[0].token));
    // Sunday is exactly 48 hours away, so it is the first slot for a new breakfast (05-join.md, section 4.3).
    expect(joined).toMatchObject({ startsAt: SUNDAY, status: "forming" });
    expect(joined.id).not.toBe(saturday.id);
    expect(await statuses(joined.id)).toEqual(["joined"]);
  });

  it("EC-07-8: after a cancellation on Friday 23:00 a member still gets the breakfast on Sunday", async () => {
    const saturday = await group(["f confirmed", "m joined", "m joined"]);
    const sunday = await group(["m joined"], SUNDAY);
    clockAt(CHECK_12);
    expect(await json(await join(deps, saturday.people[0].token))).toMatchObject({ id: sunday.id, startsAt: SUNDAY });
    expect(await state(saturday.id)).toEqual(["cancelled", "NOT_ENOUGH_CONFIRMED"]);
  });

  it("AC-07-15: who lost the spot waits until the next week", async () => {
    const { people } = await group(["f confirmed", "m confirmed", "m confirmed", "f joined"]);
    clockAt(CHECK_12);
    expect((await json(await join(deps, people[3].token))).error).toMatchObject({
      code: "WEEKLY_LIMIT_REACHED",
      nextAvailableWeek: "2027-01-16",
    });
  });
});
