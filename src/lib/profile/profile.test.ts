import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { events, users } from "@/db/schema";
import { authenticate } from "@/lib/auth";
import { setClock } from "@/lib/auth/clock";
import type { Db } from "@/lib/auth/deps";
import {
  SECRET,
  createTestDb,
  fakeServices,
  lastTelegramCode,
  makeDeps,
  requestCode,
  resetTables,
  useClock,
  verifyCode,
  type TestDb,
} from "@/lib/auth/test-helpers";
import { INTERESTS } from "./lists";
import { messages } from "@/i18n/messages";
import {
  createUser,
  getMe,
  getPhoto,
  json,
  listInterests,
  patchMe,
  putPhoto,
  removeUser,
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
  vi.stubEnv("TELEGRAM_GATEWAY_TOKEN", "tg-token");
  useClock(Date.UTC(2026, 11, 27, 10, 0)); // 27 December 2026, noon in Kyiv
});
afterEach(() => {
  setClock(null);
  vi.unstubAllEnvs();
});

const png = (w = 600, h = 500) =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#336699" } }).png().toBuffer();
const GOOD = { firstName: "Анна", birthDate: "1993-05-14", gender: "female", email: "a@example.com" };
const THREE = ["hiking", "startups", "coffee"];

async function userRow(id: string) {
  const [row] = await test.db.select().from(users).where(eq(users.id, id));
  return row;
}
const completedEvents = async () =>
  (await test.db.select().from(events)).filter((e) => e.name === "profile_completed");

describe("access", () => {
  it("AC-02-1: each endpoint gives 401 without a session, 403 for a removed account, 503 without a database", async () => {
    const u = await createUser(test);
    const calls = (d: typeof deps, token?: string) => [
      getMe(d, token),
      patchMe(d, token, { firstName: "Анна" }),
      putPhoto(d, token),
      getPhoto(d, token, "6f1c2f0e-8a57-4c6e-9d0b-3a1f5c7e2b44"),
      listInterests(d, token),
    ];
    for (const res of await Promise.all(calls(deps))) {
      expect(res.status).toBe(401);
      expect((await json(res)).error.code).toBe("UNAUTHORIZED");
    }
    await removeUser(test, u.id);
    for (const res of await Promise.all(calls(deps, u.token))) {
      expect(res.status).toBe(403);
      expect((await json(res)).error.code).toBe("ACCOUNT_REMOVED");
    }
    const off = makeDeps(test, fakeServices(), { configured: () => false });
    for (const res of await Promise.all(calls(off, u.token))) {
      expect(res.status).toBe(503);
      expect((await json(res)).error.code).toBe("SERVICE_UNAVAILABLE");
    }
  });

  it("AC-02-2: a new Telegram account has its phone and empty profile; an email account has its email", async () => {
    const t = await createUser(test);
    const res = await getMe(deps, t.token);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await json(res)).toEqual({
      id: t.id,
      signInMethod: "telegram",
      phone: "+380501234567",
      email: null,
      firstName: null,
      birthDate: null,
      gender: null,
      interests: [],
      photoUrl: null,
      jobLine: null,
      icebreakers: [],
      language: "uk",
      profileComplete: false,
      status: "active",
      pausedUntil: null,
      noShowCount: 0,
    });
    const e = await createUser(test, { method: "email", address: "me@example.com" });
    expect(await json(await getMe(deps, e.token))).toMatchObject({
      signInMethod: "email",
      phone: null,
      email: "me@example.com",
    });
  });
});

describe("saving fields", () => {
  it("AC-02-3: each field is saved and returned by GET /me; fields not sent keep their values", async () => {
    const u = await createUser(test);
    const all = {
      ...GOOD,
      interests: ["coffee", "hiking", "books", "art"],
      jobLine: "Product owner",
      icebreakers: [{ questionId: "ask_me", answer: "Cats" }],
      language: "en",
    };
    const res = await patchMe(deps, u.token, all);
    expect(res.status).toBe(200);
    const me = await json(await getMe(deps, u.token));
    expect(me).toMatchObject(all);
    await patchMe(deps, u.token, { firstName: "Оля" });
    expect(await json(await getMe(deps, u.token))).toMatchObject({ ...all, firstName: "Оля" });
  });

  it("AC-02-4: first names are tidied, and only letters, accents, spaces and ' ’ ʼ - . are allowed", async () => {
    const u = await createUser(test);
    const name = async (firstName: unknown) => patchMe(deps, u.token, { firstName });
    const res = await name("  Анна   Марія ");
    expect((await json(res)).firstName).toBe("Анна Марія");
    expect((await json(await name("Андрі" + "й"))).firstName).toBe("Андрій");
    for (const ok of ["Д'Артаньян", "Zoë", "Ян", "a".repeat(50), "Anne-Marie", "Jo’el", "Jr."]) {
      expect((await name(ok)).status, ok).toBe(200);
    }
    for (const bad of ["", "   ", "a".repeat(51), "Anna1", "-Anna", "a@b.co", 5]) {
      const r = await name(bad);
      expect(r.status, String(bad)).toBe(400);
      expect((await json(r)).error.fields.firstName).toBe("Введіть ім'я: літери, до 50 символів.");
    }
  });

  it("AC-02-5: the birth date is checked against today's date in Kyiv", async () => {
    const u = await createUser(test);
    const date = async (birthDate: unknown) => patchMe(deps, u.token, { birthDate });
    const fresh = async () => test.db.update(users).set({ birthDate: null }).where(eq(users.id, u.id));
    for (const ok of ["2006-12-27", "1980-12-28"]) {
      await fresh();
      expect((await date(ok)).status, ok).toBe(200);
    }
    for (const bad of ["2006-12-28", "1980-12-27"]) {
      await fresh();
      const r = await date(bad);
      expect(r.status, bad).toBe(400);
      expect((await json(r)).error.fields).toEqual({ birthDate: "Razom для людей 20–45 років." });
    }
    for (const bad of ["1993-02-30", "14.05.1993", "2027-01-01", "", null, 19930514]) {
      await fresh();
      const r = await date(bad);
      expect(r.status, String(bad)).toBe(400);
      expect((await json(r)).error.fields).toEqual({ birthDate: "Перевірте дату народження." });
    }
    await fresh();
    setClock(() => new Date(Date.UTC(2026, 11, 26, 22, 30)));
    expect((await date("2006-12-27")).status).toBe(200);
  });

  it("AC-02-6: 29 February birthdays are on 1 March in other years", async () => {
    const u = await createUser(test);
    const tryDate = async (birthDate: string, at: [number, number, number]) => {
      await test.db.update(users).set({ birthDate: null }).where(eq(users.id, u.id));
      setClock(() => new Date(Date.UTC(at[0], at[1] - 1, at[2], 10)));
      return (await patchMe(deps, u.token, { birthDate })).status;
    };
    expect(await tryDate("2004-02-29", [2024, 2, 28])).toBe(400);
    expect(await tryDate("2004-02-29", [2024, 2, 29])).toBe(200);
    expect(await tryDate("2005-02-28", [2025, 2, 28])).toBe(200);
    expect(await tryDate("1980-02-29", [2026, 2, 28])).toBe(200);
    expect(await tryDate("1980-02-29", [2026, 3, 1])).toBe(400);
  });

  it("AC-02-7: the birth date can be set once; the same one is always fine, also at 46", async () => {
    const u = await createUser(test);
    await patchMe(deps, u.token, { birthDate: "1993-05-14" });
    const other = await patchMe(deps, u.token, { birthDate: "1993-05-15", firstName: "Нова" });
    expect(other.status).toBe(409);
    expect((await json(other)).error.code).toBe("BIRTHDATE_LOCKED");
    expect((await userRow(u.id)).firstName).toBeNull();
    expect((await userRow(u.id)).birthDate).toBe("1993-05-14");
    expect((await patchMe(deps, u.token, { birthDate: "1993-05-14" })).status).toBe(200);
    // another date with a wrong age is a 400, not a 409
    expect((await patchMe(deps, u.token, { birthDate: "1950-01-01" })).status).toBe(400);
    // a user who turned 46
    await test.db.update(users).set({ birthDate: "1980-12-01" }).where(eq(users.id, u.id));
    expect((await patchMe(deps, u.token, { birthDate: "1980-12-01", firstName: "Оля" })).status).toBe(200);
  });

  it("AC-02-7b: the gender can be set once; the same one is always fine", async () => {
    const u = await createUser(test);
    expect((await patchMe(deps, u.token, { gender: "female", birthDate: "1993-05-14" })).status).toBe(200);
    const other = await patchMe(deps, u.token, { gender: "male", firstName: "Нова" });
    expect(other.status).toBe(409);
    expect((await json(other)).error).toMatchObject({
      code: "GENDER_LOCKED",
      message: "Стать уже збережено, змінити її не можна.",
    });
    expect(await userRow(u.id)).toMatchObject({ gender: "female", firstName: null });
    expect((await patchMe(deps, u.token, { gender: "female", firstName: "Оля" })).status).toBe(200);
    const both = await patchMe(deps, u.token, { gender: "male", birthDate: "1993-05-15" });
    expect((await json(both)).error.code).toBe("BIRTHDATE_LOCKED");
  });

  it("AC-02-7b: both genders at the same moment give one 200 and one 409", async () => {
    const u = await createUser(test);
    const answers = await Promise.all(["female", "male"].map((gender) => patchMe(deps, u.token, { gender })));
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
  });

  it("AC-02-7: two different dates at the same moment give one 200 and one 409; different fields are both saved", async () => {
    const u = await createUser(test);
    const [a, b] = await Promise.all([
      patchMe(deps, u.token, { birthDate: "1990-01-01" }),
      patchMe(deps, u.token, { birthDate: "1991-01-01" }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const v = await createUser(test, { address: "+380501111111" });
    await Promise.all([
      patchMe(deps, v.token, { firstName: "Оля" }),
      patchMe(deps, v.token, { gender: "female" }),
    ]);
    expect(await userRow(v.id)).toMatchObject({ firstName: "Оля", gender: "female" });
  });

  it("AC-02-8: an email account cannot change its email; a Telegram account can, also to a used one", async () => {
    const e = await createUser(test, { method: "email", address: "me@example.com" });
    const locked = await patchMe(deps, e.token, { email: "other@example.com" });
    expect(locked.status).toBe(409);
    expect((await json(locked)).error.code).toBe("EMAIL_LOCKED");
    expect((await patchMe(deps, e.token, { email: "ME@Example.COM" })).status).toBe(200);
    const t = await createUser(test);
    expect((await json(await patchMe(deps, t.token, { email: "New@Example.com" }))).email).toBe("new@example.com");
    expect((await patchMe(deps, t.token, { email: "me@example.com" })).status).toBe(200);
    const bad = await patchMe(deps, t.token, { email: "nope" }, { "accept-language": "en" });
    expect((await json(bad)).error.fields.email).toBe("Please check the email address.");
  });

  it("AC-02-9: 3 to 7 different known interests are saved in the order sent", async () => {
    const u = await createUser(test);
    const ids = INTERESTS.map((i) => i.id);
    for (const ok of [ids.slice(0, 3).reverse(), ids.slice(10, 17)]) {
      const r = await patchMe(deps, u.token, { interests: ok });
      expect((await json(r)).interests).toEqual(ok);
    }
    for (const bad of [ids.slice(0, 2), ids.slice(0, 8), ["yoga", "yoga", "wine"], ["yoga", "wine", "nope"], null]) {
      expect((await patchMe(deps, u.token, { interests: bad })).status).toBe(400);
    }
  });

  it("AC-02-10: jobLine has at most 80 characters; null and blank clear it", async () => {
    const u = await createUser(test);
    expect((await patchMe(deps, u.token, { jobLine: "я".repeat(80) })).status).toBe(200);
    expect((await patchMe(deps, u.token, { jobLine: "я".repeat(81) })).status).toBe(400);
    expect((await json(await patchMe(deps, u.token, { jobLine: null }))).jobLine).toBeNull();
    await patchMe(deps, u.token, { jobLine: "IT" });
    expect((await json(await patchMe(deps, u.token, { jobLine: "  " }))).jobLine).toBeNull();
  });

  it("AC-02-11: 0 to 2 icebreakers of different questions replace the old ones", async () => {
    const u = await createUser(test);
    const set = async (icebreakers: unknown) => patchMe(deps, u.token, { icebreakers });
    const one = { questionId: "ask_me", answer: "Cats" };
    const two = { questionId: "lately", answer: "Line\n\nbreak" };
    expect((await json(await set([one, two]))).icebreakers).toEqual([one, { questionId: "lately", answer: "Line break" }]);
    expect((await json(await set([one]))).icebreakers).toEqual([one]);
    expect((await json(await set([]))).icebreakers).toEqual([]);
    const three = [one, two, { questionId: "yoga", answer: "x" }];
    for (const bad of [
      three,
      [one, one],
      [{ questionId: "nope", answer: "x" }],
      [{ questionId: "ask_me", answer: "  " }],
      [{ questionId: "ask_me", answer: "я".repeat(121) }],
      "x",
    ]) {
      expect((await set(bad)).status).toBe(400);
    }
    expect((await set([{ questionId: "ask_me", answer: "я".repeat(120) }])).status).toBe(200);
  });

  it("AC-02-12: wrong fields come back together in both languages and nothing is saved", async () => {
    const u = await createUser(test);
    const body = { firstName: "1", gender: "x", interests: [], jobLine: 5, birthDate: "2006-12-28", language: "de", ...{ email: "x" } };
    const uk = await patchMe(deps, u.token, { ...body, icebreakers: [] });
    expect(uk.status).toBe(400);
    const b = await json(uk);
    expect(b.error.code).toBe("VALIDATION_ERROR");
    expect(b.error.fields).toEqual({
      firstName: "Введіть ім'я: літери, до 50 символів.",
      gender: "Оберіть стать.",
      interests: "Оберіть від 3 до 7 інтересів.",
      jobLine: "До 80 символів.",
      birthDate: "Razom для людей 20–45 років.",
      language: "Перевірте введені дані.",
      email: "Перевірте адресу пошти.",
    });
    const en = await json(await patchMe(deps, u.token, { ...body, firstName: "Ok" }, { "accept-language": "en" }));
    expect(en.error.fields.birthDate).toBe("Razom is for people aged 20–45.");
    expect(en.error.fields.interests).toBe("Choose between 3 and 7 interests.");
    expect(await userRow(u.id)).toMatchObject({ firstName: null, birthDate: null, icebreakers: [] });
    // a good field next to a wrong one is not saved either
    expect((await patchMe(deps, u.token, { firstName: "Оля", gender: "x" })).status).toBe(400);
    expect((await userRow(u.id)).firstName).toBeNull();
  });

  it("AC-02-12: no JSON object or no known field gives 400 without fields; null only clears jobLine", async () => {
    const u = await createUser(test);
    for (const bad of ["[]", "{}", '{"age": 30}', "not json", "null", '"x"']) {
      const r = await patchMe(deps, u.token, bad);
      expect(r.status, bad).toBe(400);
      const b = await json(r);
      expect(b.error.code).toBe("VALIDATION_ERROR");
      expect(b.error.fields).toBeUndefined();
    }
    for (const field of ["firstName", "birthDate", "gender", "email", "interests", "icebreakers", "language"]) {
      const r = await patchMe(deps, u.token, { [field]: null });
      expect(r.status, field).toBe(400);
      expect(Object.keys((await json(r)).error.fields)).toEqual([field]);
    }
    expect((await patchMe(deps, u.token, { jobLine: null })).status).toBe(200);
  });
});

describe("control characters and lone surrogates", () => {
  for (const [name, bad] of [["U+0000", "\u0000"], ["U+0085", "\u0085"], ["a lone surrogate", "\ud83d"]]) {
    it(`AC-02-52: ${name} is removed from the texts and the rest is saved`, async () => {
      const u = await createUser(test);
      const res = await patchMe(deps, u.token, {
        firstName: `Ole${bad}na`,
        jobLine: `Tea${bad}cher 😀`,
        icebreakers: [{ questionId: "ask_me", answer: `${bad}My${bad} trip` }],
      });
      expect(res.status).toBe(200);
      expect(await json(await getMe(deps, u.token))).toMatchObject({
        firstName: "Olena",
        jobLine: "Teacher 😀",
        icebreakers: [{ questionId: "ask_me", answer: "My trip" }],
      });
    });

    it(`AC-02-52: ${name} in an email gives the text under email`, async () => {
      const u = await createUser(test);
      const res = await patchMe(deps, u.token, { email: `na${bad}me@example.com` }, { "accept-language": "en" });
      expect(res.status).toBe(400);
      expect((await json(res)).error.fields).toEqual({ email: messages.en.errors.INVALID_EMAIL });
    });
  }

  it("AC-02-52: a text with only such characters counts as empty", async () => {
    const u = await createUser(test);
    const res = await patchMe(deps, u.token, { icebreakers: [{ questionId: "ask_me", answer: "\u0000 \u0001" }] });
    expect(res.status).toBe(400);
  });

  it("AC-02-44: 80 and 120 emoji are saved", async () => {
    const u = await createUser(test);
    const answer = "😀".repeat(120);
    const res = await patchMe(deps, u.token, { jobLine: "😀".repeat(80), icebreakers: [{ questionId: "ask_me", answer }] });
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ jobLine: "😀".repeat(80), icebreakers: [{ answer }] });
  });
});

describe("complete profile", () => {
  const rest = { ...GOOD, interests: THREE };

  it("AC-02-13: profileComplete is true only when the last of the six parts is set, photo last or interests last", async () => {
    const a = await createUser(test);
    await patchMe(deps, a.token, { ...rest, interests: undefined });
    await patchMe(deps, a.token, { interests: THREE });
    expect((await json(await getMe(deps, a.token))).profileComplete).toBe(false);
    expect((await json(await patchMe(deps, a.token, { jobLine: "x" }))).profileComplete).toBe(false);
    expect((await putPhoto(deps, a.token, await png())).status).toBe(200);
    expect((await json(await getMe(deps, a.token))).profileComplete).toBe(true);

    const b = await createUser(test, { address: "+380502222222" });
    await putPhoto(deps, b.token, await png());
    await patchMe(deps, b.token, { ...GOOD });
    expect((await json(await getMe(deps, b.token))).profileComplete).toBe(false);
    expect((await json(await patchMe(deps, b.token, { interests: THREE }))).profileComplete).toBe(true);
  });

  it("AC-02-13: /auth/verify says profileComplete true for a complete profile", async () => {
    const services = fakeServices();
    const d = makeDeps(test, services);
    const phone = "+380503333333";
    await requestCode(d, { phone });
    const first = await verifyCode(d, { phone, code: lastTelegramCode(services) });
    const firstBody = await json(first);
    const accessToken = firstBody.accessToken as string;
    expect(firstBody.profileComplete).toBe(false);
    await patchMe(d, accessToken, rest);
    await putPhoto(d, accessToken, await png());
    useClock(Date.UTC(2026, 11, 27, 10, 5));
    await requestCode(d, { phone });
    const again = await verifyCode(d, { phone, code: lastTelegramCode(services) });
    expect((await json(again)).profileComplete).toBe(true);
  });

  it("AC-02-14: profile_completed is recorded once, also later and when the last two parts arrive together", async () => {
    const a = await createUser(test);
    await patchMe(deps, a.token, { ...GOOD });
    await Promise.all([patchMe(deps, a.token, { interests: THREE }), putPhoto(deps, a.token, await png())]);
    expect(await completedEvents()).toHaveLength(1);
    await patchMe(deps, a.token, { firstName: "Оля", interests: ["yoga", "wine", "art"] });
    await putPhoto(deps, a.token, await png(500, 500));
    expect(await completedEvents()).toHaveLength(1);
    expect((await userRow(a.id)).profileCompletedAt).not.toBeNull();
  });

  it("AC-02-14: if saving the event fails the answer is still 200", async () => {
    const failing = makeDeps(test, fakeServices(), { logEvent: async () => Promise.reject(new Error("down")) });
    const a = await createUser(test);
    await putPhoto(failing, a.token, await png());
    const res = await patchMe(failing, a.token, { ...rest });
    expect(res.status).toBe(200);
    expect((await json(res)).profileComplete).toBe(true);
  });
});

describe("interests", () => {
  it("AC-02-20: GET /interests gives the 30 interests in order, in both languages, and every ID has both texts", async () => {
    const u = await createUser(test);
    const uk = await json(await listInterests(deps, u.token));
    const en = await json(await listInterests(deps, u.token, { "accept-language": "en" }));
    expect(uk).toHaveLength(30);
    expect(uk.map((i: { id: string }) => i.id)).toEqual(INTERESTS.map((i) => i.id));
    expect(uk[0]).toEqual({ id: "running", name: "Біг", group: "Активність" });
    expect(en[0]).toEqual({ id: "running", name: "Running", group: "Active" });
    expect(en[29]).toEqual({ id: "board_games", name: "Board games", group: "Ideas and games" });
    for (const lang of ["uk", "en"] as const) {
      const m = messages[lang] as unknown as Record<string, Record<string, string>>;
      for (const i of INTERESTS) {
        expect(m.interests[i.id], i.id).toBeTruthy();
        expect(m.interestGroups[i.group]).toBeTruthy();
      }
      expect(Object.keys(m.icebreakers)).toHaveLength(8);
    }
  });
});

describe("database failures and the sign-in check", () => {
  /** The first call (the sign-in check) works; every later one fails. */
  function failingAfterSignIn() {
    let calls = 0;
    const d = makeDeps(test, fakeServices(), {
      getDb: () => {
        if (++calls > 1) throw new Error("secret connection text");
        return test.db as unknown as Db;
      },
    });
    return d;
  }

  it("AC-02-21: when the database fails after the sign-in check, each endpoint but /interests gives 503 and logs one fixed line", async () => {
    const u = await createUser(test);
    const photoId = "6f1c2f0e-8a57-4c6e-9d0b-3a1f5c7e2b44";
    const file = await png();
    const runs: ((d: typeof deps) => Promise<Response>)[] = [
      (d) => getMe(d, u.token),
      (d) => patchMe(d, u.token, { firstName: "Оля" }),
      (d) => putPhoto(d, u.token, file),
      (d) => getPhoto(d, u.token, photoId),
    ];
    for (const run of runs) {
      const d = failingAfterSignIn();
      const res = await run(d);
      expect(res.status).toBe(503);
      expect((await json(res)).error.code).toBe("SERVICE_UNAVAILABLE");
      expect(d.log.mock.calls).toEqual([["Profile request failed"]]);
    }
    const d = failingAfterSignIn();
    expect((await listInterests(d, u.token)).status).toBe(200);
  });

  it("AC-02-21: the answers 200, 304, 400, 404, 409, 413 and 415 log nothing", async () => {
    const u = await createUser(test, { method: "email", address: "me@example.com" });
    const statuses: number[] = [];
    const seen = async (res: Response) => statuses.push(res.status);
    await seen(await getMe(deps, u.token));
    await seen(await patchMe(deps, u.token, {}));
    await seen(await patchMe(deps, u.token, { email: "x@example.com" }));
    const put = await putPhoto(deps, u.token, await png());
    await seen(put);
    const url: string = (await json(put)).photoUrl;
    const id = url.split("/").pop()!;
    await seen(await getPhoto(deps, u.token, id, { "if-none-match": `"${id}"` }));
    await seen(await getPhoto(deps, u.token, "abc"));
    await seen(await putPhoto(deps, u.token, Buffer.alloc(4_194_305)));
    await seen(await putPhoto(deps, u.token, Buffer.from("text")));
    await seen(await putPhoto(deps, u.token));
    expect(statuses).toEqual([200, 400, 409, 200, 304, 404, 413, 415, 400]);
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("AC-02-22: the sign-in check never names the table photos", async () => {
    const u = await createUser(test);
    const statements: string[] = [];
    const logged = drizzle(test.client, { logger: { logQuery: (q) => void statements.push(q) } });
    const d = makeDeps(test, fakeServices(), { getDb: () => logged as unknown as Db });
    const res = await authenticate(new Request("http://localhost/x", { headers: { authorization: `Bearer ${u.token}` } }), d);
    expect(res.ok).toBe(true);
    expect(statements.length).toBeGreaterThan(0);
    for (const s of statements) expect(s).not.toMatch(/photos/i);
  });
});
