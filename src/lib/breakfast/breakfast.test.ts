import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { breakfasts, events, memberships, users } from "@/db/schema";
import { setClock } from "@/lib/auth/clock";
import type { Db } from "@/lib/auth/deps";
import { createTestDb, fakeServices, makeDeps, resetTables, SECRET, type TestDb } from "@/lib/auth/test-helpers";
import { createUser, getPhoto, json, removeUser } from "@/lib/profile/test-helpers";
import { chooseBreakfast, type OpenBreakfast } from "./choose";
import {
  addConfirmed,
  addMember,
  breakfast,
  clockAt,
  getBreakfast,
  join,
  listMine,
  person,
  SATURDAY,
  setStatus,
  SUNDAY,
  type TestPerson,
} from "./test-helpers";

let test: TestDb;
let deps: ReturnType<typeof makeDeps>;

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
});
afterEach(() => {
  setClock(null);
  vi.unstubAllEnvs();
});

const many = async (n: number, gender: "female" | "male") => {
  const people: TestPerson[] = [];
  for (let i = 0; i < n; i += 1) people.push(await person(test, gender));
  return people;
};
const error = async (res: Response) => ({ status: res.status, ...(await json(res)).error });
const joined = async (user: { token: string }) => {
  const res = await join(deps, user.token);
  expect(res.status).toBe(201);
  return json(res);
};
/** Every breakfast with the genders of its active members. */
async function groups() {
  const rows = await test.db
    .select({ id: memberships.breakfastId, gender: users.gender })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId));
  const byId = new Map<string, string[]>();
  for (const r of rows) byId.set(r.id, [...(byId.get(r.id) ?? []), r.gender!]);
  return [...byId.values()];
}

describe("who can use the endpoints", () => {
  it("AC-05-1: 401 without a session, 403 for a removed account, 503 without a database", async () => {
    const u = await person(test);
    const id = await breakfast(test, SATURDAY, [u]);
    const calls = [
      (d: typeof deps, token?: string) => join(d, token),
      (d: typeof deps, token?: string) => getBreakfast(d, token, id),
      (d: typeof deps, token?: string) => listMine(d, token),
    ];
    for (const call of calls) expect(await error(await call(deps))).toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    const off = makeDeps(test, fakeServices(), { configured: () => false });
    for (const call of calls) {
      expect(await error(await call(off, u.token))).toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
    }
    await removeUser(test, u.id);
    for (const call of calls) {
      expect(await error(await call(deps, u.token))).toMatchObject({ status: 403, code: "ACCOUNT_REMOVED" });
    }
  });
});

describe("joining", () => {
  it("AC-05-2: the first user creates a breakfast on Saturday", async () => {
    const u = await person(test);
    const res = await join(deps, u.token);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await json(res);
    expect(body).toMatchObject({
      startsAt: "2027-01-09T09:00:00Z",
      confirmDeadline: "2027-01-08T21:00:00Z",
      status: "forming",
      myStatus: "joined",
      venue: null,
      cancelReason: null,
    });
    expect(body.members).toHaveLength(1);
    expect(body.members[0].isMe).toBe(true);
  });

  it("AC-05-3: a user without a photo gets 422 and nothing is saved", async () => {
    const u = await person(test, "female", { photo: false });
    expect(await error(await join(deps, u.token))).toMatchObject({ status: 422, code: "PROFILE_INCOMPLETE" });
    expect(await test.db.select().from(breakfasts)).toHaveLength(0);
    expect(await test.db.select().from(memberships)).toHaveLength(0);
  });

  it("AC-05-4: a second join gives ALREADY_JOINED until the breakfast is over", async () => {
    const u = await person(test);
    await joined(u);
    const before = await test.db.select().from(memberships);
    expect(await error(await join(deps, u.token))).toMatchObject({ status: 409, code: "ALREADY_JOINED" });
    await setStatus(test, u.id, "confirmed");
    before.push(...(await addConfirmed(test, before[0].breakfastId)).map(() => before[0]));
    clockAt("2027-01-09T11:29:59+02:00");
    expect(await error(await join(deps, u.token))).toMatchObject({ status: 409, code: "ALREADY_JOINED" });
    expect(await test.db.select().from(memberships)).toHaveLength(before.length);
  });

  for (const status of ["left", "lost_spot"]) {
    it(`AC-05-5: a user who is ${status} can join again from the next Monday`, async () => {
      const u = await person(test);
      await addConfirmed(test, await breakfast(test, SATURDAY, [u]));
      await setStatus(test, u.id, status);
      for (const at of ["2027-01-05T12:00:00+02:00", "2027-01-10T23:59:00+02:00"]) {
        clockAt(at);
        expect(await error(await join(deps, u.token)), at).toMatchObject({
          status: 409,
          code: "WEEKLY_LIMIT_REACHED",
          nextAvailableWeek: "2027-01-16",
        });
      }
      clockAt("2027-01-11T00:00:00+02:00");
      expect((await joined(u)).startsAt).toBe("2027-01-16T09:00:00Z");
    });
  }

  it("AC-05-6: after the breakfast the weekly limit counts, but not for a cancelled one", async () => {
    const u = await person(test);
    const id = await breakfast(test, SATURDAY, [u]);
    await setStatus(test, u.id, "arrived");
    await addConfirmed(test, id);
    clockAt("2027-01-09T11:30:00+02:00");
    expect((await error(await join(deps, u.token))).code).toBe("WEEKLY_LIMIT_REACHED");
    await test.db.update(breakfasts).set({ status: "cancelled" }).where(eq(breakfasts.id, id));
    await joined(u);
  });

  it("AC-05-7: a breakfast of the next week counts for that week", async () => {
    const u = await person(test);
    clockAt("2027-01-08T12:00:00+02:00");
    expect((await joined(u)).startsAt).toBe("2027-01-16T09:00:00Z");
    await setStatus(test, u.id, "left");
    for (const at of ["2027-01-08T13:00:00+02:00", "2027-01-13T12:00:00+02:00"]) {
      clockAt(at);
      expect(await error(await join(deps, u.token)), at).toMatchObject({
        code: "WEEKLY_LIMIT_REACHED",
        nextAvailableWeek: "2027-01-23",
      });
    }
    clockAt("2027-01-18T12:00:00+02:00");
    await joined(u);
  });
});

describe("choosing the breakfast", () => {
  it("AC-05-8: the earliest day wins over the fuller group", async () => {
    await breakfast(test, SUNDAY, await many(2, "male"));
    const saturday = await breakfast(test, SATURDAY, await many(1, "male"));
    expect((await joined(await person(test))).id).toBe(saturday);
  });

  it("AC-05-9: then the fuller group, more shared interests, the older one, the smaller ID", async () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const men = async (n: number, interests: string[]) => {
      const people = [];
      for (let i = 0; i < n; i += 1) people.push(await person(test, "male", { interests }));
      return people;
    };
    const like = ["coffee", "books", "wine"];
    const other = ["wine", "art", "music"];
    // Each new breakfast wins over all before it.
    const steps: [number, string[], number, number][] = [
      [9, like, 1, 100],
      [8, other, 2, 100],
      [7, ["coffee", "art", "wine"], 2, 100],
      [6, like, 2, 100],
      [5, like, 2, 50],
      [4, like, 2, 50],
    ];
    for (const [n, interests, size, createdAt] of steps) {
      await breakfast(test, SATURDAY, await men(size, interests), { id: id(n), createdAt: new Date(createdAt) });
      const user = await person(test);
      expect((await joined(user)).id, `step ${n}`).toBe(id(n));
      await test.db.delete(users).where(eq(users.id, user.id));
    }
  });

  it("AC-05-9: shared interests count once, however many members have them", () => {
    const at = new Date("2027-01-04T10:00:00Z");
    const make = (id: string, interests: string[][]): OpenBreakfast => ({
      id,
      startsAt: new Date(SATURDAY),
      status: "forming",
      createdAt: at,
      members: interests.map((list, i) => ({ userId: `${id}${i}`, gender: "male", interests: list })),
    });
    const user = { userId: "u", gender: "female", interests: ["coffee", "books", "yoga"] };
    const twice = make("a", [["coffee"], ["coffee"]]);
    const two = make("b", [["coffee"], ["coffee", "books"]]);
    expect(chooseBreakfast(user, [twice, two], new Set(), at)).toEqual({ join: "b" });
  });

  it("AC-05-10: a full breakfast is not chosen; one with a free spot again is", async () => {
    const people = [...(await many(3, "male")), ...(await many(2, "female"))];
    const id = await breakfast(test, SATURDAY, people);
    expect((await joined(await person(test))).id).not.toBe(id);
    for (const status of ["left", "lost_spot"]) {
      await setStatus(test, people[4].id, status);
      const user = await person(test);
      expect((await joined(user)).id, status).toBe(id);
      await test.db.delete(users).where(eq(users.id, user.id));
    }
  });

  for (const [full, other] of [["female", "male"], ["male", "female"]] as const) {
    it(`AC-05-11: with 3 ${full} members a fourth creates a new breakfast, and a ${other} user joins`, async () => {
      const id = await breakfast(test, SATURDAY, await many(3, full));
      const fourth = await joined(await person(test, full));
      expect(fourth.id).not.toBe(id);
      expect(fourth.startsAt).toBe("2027-01-09T09:00:00Z");
      expect(fourth.members).toHaveLength(1);
      expect((await joined(await person(test, other))).id).toBe(id);
    });
  }

  it("AC-05-12: joining closes exactly 24 hours before the start", async () => {
    const id = await breakfast(test, SATURDAY, await many(1, "male"));
    clockAt("2027-01-08T10:59:59+02:00");
    expect((await joined(await person(test))).id).toBe(id);
    clockAt("2027-01-08T11:00:00+02:00");
    expect(await joined(await person(test))).toMatchObject({ startsAt: "2027-01-10T09:00:00Z" });
  });

  const slots: [string, string, string][] = [
    ["AC-05-13", "2027-01-07T11:00:00+02:00", "2027-01-09T09:00:00Z"],
    ["AC-05-13", "2027-01-07T11:00:01+02:00", "2027-01-10T09:00:00Z"],
    ["AC-05-13", "2027-01-08T11:00:00+02:00", "2027-01-10T09:00:00Z"],
    ["AC-05-13", "2027-01-08T11:00:01+02:00", "2027-01-16T09:00:00Z"],
    ["AC-05-14", "2027-03-26T10:00:00+02:00", "2027-03-28T08:00:00Z"],
    ["AC-05-14", "2027-03-26T10:00:01+02:00", "2027-04-03T08:00:00Z"],
    ["AC-05-14", "2027-10-29T12:00:00+03:00", "2027-10-31T09:00:00Z"],
    ["AC-05-14", "2027-10-29T12:00:01+03:00", "2027-11-06T09:00:00Z"],
  ];
  it.each(slots)("%s: joining at %s creates a breakfast at %s", async (_ac, at, startsAt) => {
    clockAt(at);
    expect((await joined(await person(test))).startsAt).toBe(startsAt);
  });

  it("AC-05-15: the choice keeps people apart", () => {
    const at = new Date("2027-01-04T10:00:00Z");
    const make = (id: string, startsAt: string, userId: string): OpenBreakfast => ({
      id,
      startsAt: new Date(startsAt),
      status: "forming",
      createdAt: at,
      members: [{ userId, gender: "male", interests: [] }],
    });
    const user = { userId: "u", gender: "female", interests: [] };
    const open = [make("a", SATURDAY, "reported"), make("b", SUNDAY, "someone")];
    expect(chooseBreakfast(user, open, new Set(), at)).toEqual({ join: "a" });
    expect(chooseBreakfast(user, open, new Set(["reported"]), at)).toEqual({ join: "b" });
    expect(chooseBreakfast(user, open, new Set(["reported", "someone"]), at)).toEqual({ createAt: new Date(SATURDAY) });
  });

  it("AC-05-16: only a forming breakfast is chosen", async () => {
    const ids = [];
    for (const status of ["scheduled", "confirmed", "in_progress", "held", "not_held", "cancelled"]) {
      ids.push(await breakfast(test, SATURDAY, [], { status }));
    }
    expect(ids).not.toContain((await joined(await person(test))).id);
  });
});

describe("saving", () => {
  it("AC-05-17: 6 women and then 6 men make groups of 5, 5 and 2", async () => {
    for (const user of [...(await many(6, "female")), ...(await many(6, "male"))]) await joined(user);
    const all = await groups();
    expect(all.map((g) => g.length).sort()).toEqual([2, 5, 5]);
    for (const g of all) expect(Math.max(...["female", "male"].map((x) => g.filter((y) => y === x).length))).toBeLessThan(4);
  });

  it("AC-05-17: the same at the same moment never overfills a group", async () => {
    const people = [...(await many(6, "female")), ...(await many(6, "male"))];
    const answers = await Promise.all(people.map((p) => join(deps, p.token)));
    expect(answers.map((a) => a.status)).toEqual(Array(12).fill(201));
    const all = await groups();
    expect(all.flat()).toHaveLength(12);
    for (const g of all) {
      expect(g.length).toBeLessThan(6);
      for (const x of ["female", "male"]) expect(g.filter((y) => y === x).length).toBeLessThan(4);
    }
  });

  it("AC-05-17b: the same user joining twice at the same moment has one membership", async () => {
    const u = await person(test);
    const answers = await Promise.all([join(deps, u.token), join(deps, u.token)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(await test.db.select().from(memberships)).toHaveLength(1);
  });

  it("AC-05-17c: a join takes the lock before it reads or writes any breakfast", async () => {
    const u = await person(test);
    const statements: string[] = [];
    const inTransaction: string[] = [];
    const logged = drizzle(test.client, { logger: { logQuery: (q) => void statements.push(q) } });
    const transaction = logged.transaction.bind(logged);
    logged.transaction = async (run, config) => {
      const from = statements.length;
      const result = await transaction(run, config);
      inTransaction.push(...statements.slice(from));
      return result;
    };
    const d = makeDeps(test, fakeServices(), { getDb: () => logged as unknown as Db });
    expect((await join(d, u.token)).status).toBe(201);
    expect(inTransaction[0]).toMatch(/pg_advisory_xact_lock/);
    expect(inTransaction.length).toBeGreaterThan(3);
    const outside = statements.slice(0, statements.indexOf(inTransaction[0]));
    for (const s of outside) expect(s).not.toMatch(/breakfasts|memberships/);
  });

  it("AC-05-18: `joined` is recorded once per join; a failing event does not matter", async () => {
    const u = await person(test);
    const { id } = await joined(u);
    await join(deps, u.token);
    const rows = await test.db.select().from(events);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "joined", userId: u.id, breakfastId: id });

    const failing = makeDeps(test, fakeServices(), { logEvent: () => Promise.reject(new Error("no")) });
    expect((await join(failing, (await person(test)).token)).status).toBe(201);
  });

  it("AC-05-19: when the membership cannot be saved, nothing is", async () => {
    const u = await person(test);
    await test.client.exec(`create function fail() returns trigger language plpgsql as $$ begin raise exception 'secret'; end $$;
      create trigger fail before insert on memberships for each row execute function fail();`);
    try {
      expect(await error(await join(deps, u.token))).toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });
    } finally {
      await test.client.exec("drop trigger fail on memberships; drop function fail();");
    }
    expect(await test.db.select().from(breakfasts)).toHaveLength(0);
    expect(await test.db.select().from(memberships)).toHaveLength(0);
    expect(await test.db.select().from(events)).toHaveLength(0);
    expect(deps.log.mock.calls).toEqual([["Breakfast request failed"]]);
  });
});

describe("GET /breakfasts/{id}", () => {
  it("AC-05-20: shows the active members in the order they joined, without private fields", async () => {
    const [a, b, c, gone] = [
      await person(test, "female", { firstName: "Анна" }),
      await person(test, "male", { firstName: "Борис" }),
      await person(test, "female", { firstName: "Віра" }),
      await person(test, "male", { firstName: "Гліб" }),
    ];
    await test.db
      .update(users)
      .set({ jobLine: "Teacher", icebreakers: [{ questionId: "ask_me", answer: "Tea" }] })
      .where(eq(users.id, b.id));
    const id = await breakfast(test, SATURDAY);
    await addMember(test, id, c.id, "confirmed", new Date(3000));
    const memberId = await addMember(test, id, b.id, "joined", new Date(1000));
    await addMember(test, id, a.id, "joined", new Date(2000));
    await addMember(test, id, gone.id, "left", new Date(0));

    const res = await getBreakfast(deps, c.token, id.toUpperCase());
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text);
    expect(body.myStatus).toBe("confirmed");
    expect(body.members.map((m: { firstName: string }) => m.firstName)).toEqual(["Борис", "Анна", "Віра"]);
    expect(body.members.map((m: { isMe: boolean }) => m.isMe)).toEqual([false, false, true]);
    expect(body.members[0]).toEqual({
      memberId,
      firstName: "Борис",
      age: 33,
      photoUrl: `/api/v1/photos/${b.photoId}`,
      interests: ["coffee", "books", "yoga"],
      jobLine: "Teacher",
      icebreakers: [{ questionId: "ask_me", answer: "Tea" }],
      isMe: false,
    });
    for (const row of await test.db.select().from(users)) {
      for (const secret of [row.id, row.phone!, row.email!, row.birthDate!]) expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/gender|female/);
  });

  it("AC-05-21: 404 for an unknown ID, 403 for everyone who is not an active member", async () => {
    const [u, outsider] = await many(2, "female");
    const id = await breakfast(test, SATURDAY, [u]);
    for (const unknown of ["6f1c2f0e-8a57-4c6e-9d0b-3a1f5c7e2b44", "abc"]) {
      expect(await error(await getBreakfast(deps, u.token, unknown))).toMatchObject({ status: 404, code: "NOT_FOUND" });
    }
    expect(await error(await getBreakfast(deps, outsider.token, id))).toMatchObject({ status: 403, code: "NOT_A_MEMBER" });
    for (const status of ["left", "lost_spot"]) {
      await setStatus(test, u.id, status);
      expect((await error(await getBreakfast(deps, u.token, id))).code, status).toBe("NOT_A_MEMBER");
    }
    expect(deps.log).not.toHaveBeenCalled();
  });
});

describe("GET /me/breakfasts", () => {
  it("AC-05-22: upcoming until the window closes, then past, newest first", async () => {
    const [u, other, gone] = await many(3, "female");
    const list = async () => json(await listMine(deps, u.token));
    expect(await list()).toEqual({ upcoming: [], past: [] });

    const old = await breakfast(test, "2026-12-26T09:00:00Z", [u]);
    const id = await breakfast(test, SATURDAY, [u, other, gone]);
    await setStatus(test, gone.id, "left");
    await setStatus(test, u.id, "confirmed");
    await setStatus(test, other.id, "confirmed");
    await addConfirmed(test, id);
    clockAt("2027-01-09T11:29:59+02:00");
    const summary = { id, startsAt: SATURDAY, status: "confirmed", myStatus: "confirmed", membersCount: 5 };
    let body = await list();
    expect(body.upcoming).toEqual([summary]);
    expect(body.past.map((b: { id: string }) => b.id)).toEqual([old]);
    clockAt("2027-01-09T11:30:00+02:00");
    body = await list();
    expect(body.upcoming).toEqual([]);
    expect(body.past.map((b: { id: string }) => b.id)).toEqual([id, old]);
  });

  it("AC-05-22: one that the user left, or a cancelled one, is in no list before and in past after", async () => {
    const u = await person(test);
    const left = await breakfast(test, SATURDAY);
    await addMember(test, left, u.id, "left");
    const lost = await breakfast(test, SATURDAY);
    await addMember(test, lost, u.id, "lost_spot");
    const cancelled = await breakfast(test, SUNDAY, [u], { status: "cancelled" });
    expect(await json(await listMine(deps, u.token))).toEqual({ upcoming: [], past: [] });
    clockAt("2027-01-11T12:00:00+02:00");
    const body = await json(await listMine(deps, u.token));
    expect(body.upcoming).toEqual([]);
    expect(body.past[0]).toMatchObject({ id: cancelled, status: "cancelled", membersCount: 1 });
    expect(body.past.slice(1).map((b: { id: string }) => b.id).sort()).toEqual([left, lost].sort());
    expect(body.past.find((b: { id: string }) => b.id === left)).toMatchObject({ myStatus: "left", membersCount: 0 });
  });
});

describe("GET /photos/{id} in a group", () => {
  it("AC-05-23: active members of the same breakfast see the photo, nobody else", async () => {
    const [owner, member, outsider] = await many(3, "female");
    await breakfast(test, SATURDAY, [owner, member]);
    await breakfast(test, SUNDAY, [outsider]);
    const tag = { "if-none-match": `"${owner.photoId}"` };

    const res = await getPhoto(deps, member.token, owner.photoId);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("jpeg");
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-cache",
      etag: tag["if-none-match"],
    });
    expect((await getPhoto(deps, member.token, owner.photoId, tag)).status).toBe(304);
    expect((await getPhoto(deps, outsider.token, owner.photoId)).status).toBe(404);

    for (const who of [owner, member]) {
      await setStatus(test, who.id, "left");
      expect((await getPhoto(deps, member.token, owner.photoId)).status).toBe(404);
      expect((await getPhoto(deps, member.token, owner.photoId, tag)).status).toBe(404);
      await setStatus(test, who.id, "joined");
    }
    expect((await getPhoto(deps, member.token, owner.photoId)).status).toBe(200);
  });
});

describe("texts and edge cases", () => {
  it("AC-05-24: every error has the text of the spec in both languages", async () => {
    const noPhoto = await person(test, "female", { photo: false });
    const [inside, left, outsider] = await many(3, "female");
    const id = await breakfast(test, SATURDAY, [inside]);
    await addMember(test, id, left.id, "left");
    const cases: [(extra?: Record<string, string>) => Promise<Response>, string, string][] = [
      [(x) => join(deps, noPhoto.token, x), "Спочатку заповніть профіль.", "Please finish your profile first."],
      [(x) => join(deps, inside.token, x), "Ви вже приєдналися до сніданку.", "You have already joined a breakfast."],
      [
        (x) => join(deps, left.token, x),
        "Приєднатися можна лише раз на тиждень. Спробуйте наступного тижня.",
        "You can join once a week. Please try again next week.",
      ],
      [(x) => getBreakfast(deps, outsider.token, id, x), "Ви не учасник цього сніданку.", "You are not in this breakfast."],
    ];
    for (const [call, uk, en] of cases) {
      expect((await error(await call())).message).toBe(uk);
      expect((await error(await call({ "accept-language": "uk" }))).message).toBe(uk);
      expect((await error(await call({ "accept-language": "en" }))).message).toBe(en);
    }
  });

  it("AC-05-24b: a breakfast that everybody left is filled again; a deleted account frees the spot", async () => {
    const u = await person(test);
    const id = await breakfast(test, SATURDAY, [u]);
    await setStatus(test, u.id, "left");
    expect((await joined(await person(test))).id).toBe(id);

    const men = await many(3, "male");
    for (const m of men) await addMember(test, id, m.id);
    const second = await person(test);
    expect((await joined(second)).members).toHaveLength(5);
    await test.db.delete(users).where(eq(users.id, men[0].id));
    const last = await joined(await person(test));
    expect(last.id).toBe(id);
    expect(last.members).toHaveLength(5);
  });

  it("EC-05-6: the group sees a changed profile", async () => {
    const u = await person(test);
    const { id } = await joined(u);
    await test.db.update(users).set({ interests: ["wine", "art", "music"] }).where(eq(users.id, u.id));
    expect((await json(await getBreakfast(deps, u.token, id))).members[0].interests).toEqual(["wine", "art", "music"]);
  });

  it("EC-05-8: a user who is 46 can join", async () => {
    const u = await person(test);
    await test.db.update(users).set({ birthDate: "1980-06-01" }).where(eq(users.id, u.id));
    expect((await joined(u)).members[0].age).toBe(46);
  });

  it("AC-05-3: a new account gets 422", async () => {
    expect((await join(deps, (await createUser(test)).token)).status).toBe(422);
  });
});
