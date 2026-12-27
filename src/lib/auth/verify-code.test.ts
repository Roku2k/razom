import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { events, sessions, signInCodes, users } from "@/db/schema";
import { logEvent } from "@/lib/events";
import { setClock } from "./clock";
import { hashCode, hashToken } from "./crypto";
import { authenticate } from "./index";
import {
  EMAIL,
  PHONE,
  SECRET,
  createTestDb,
  type Json,
  fakeServices,
  lastEmailCode,
  lastTelegramCode,
  logout,
  makeDeps,
  requestCode,
  resetTables,
  useClock,
  verifyCode,
  type FakeServices,
  type TestDb,
} from "./test-helpers";

let test: TestDb;
let services: FakeServices;
let clock: ReturnType<typeof useClock>;
let deps: ReturnType<typeof makeDeps>;

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(async () => {
  await test.client.close();
});
beforeEach(async () => {
  await resetTables(test);
  services = fakeServices();
  clock = useClock();
  deps = makeDeps(test, services);
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubEnv("TELEGRAM_GATEWAY_TOKEN", "tg-token");
  vi.stubEnv("RESEND_API_KEY", "re-key");
});
afterEach(() => {
  setClock(null);
  vi.unstubAllEnvs();
});

const body = async (res: Response) => (await res.json()) as Json;
const wrongOf = (code: string) => (code === "0000" ? "0001" : "0000");

async function sendPhone(phone = PHONE) {
  expect((await requestCode(deps, { phone })).status).toBe(200);
  return lastTelegramCode(services);
}

async function signIn(phone = PHONE) {
  const code = await sendPhone(phone);
  const res = await verifyCode(deps, { phone, code });
  expect(res.status).toBe(200);
  return (await body(res)) as { accessToken: string; isNewUser: boolean };
}

describe("checking the code", () => {
  it("AC-01-11: a new address and the correct code create an account and a session", async () => {
    const code = await sendPhone();
    const res = await verifyCode(deps, { phone: PHONE, code });
    expect(res.status).toBe(200);
    const b = await body(res);
    expect(b).toMatchObject({ expiresIn: 2592000, isNewUser: true, profileComplete: false });
    expect(b.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await test.db.select().from(users)).toHaveLength(1);
    const [session] = await test.db.select().from(sessions);
    expect(session.expiresAt.getTime() - session.createdAt.getTime()).toBe(2592000 * 1000);
  });

  it("AC-01-11: the next sign-in with the email in other letters is the same user", async () => {
    expect((await requestCode(deps, { email: "name@example.com" })).status).toBe(200);
    const first = await verifyCode(deps, { email: "name@example.com", code: lastEmailCode(services) });
    expect((await body(first)).isNewUser).toBe(true);
    clock.set(100);
    expect((await requestCode(deps, { email: " Name@Example.COM " })).status).toBe(200);
    const second = await verifyCode(deps, {
      email: " Name@Example.COM ",
      code: lastEmailCode(services),
    });
    expect((await body(second)).isNewUser).toBe(false);
    const all = await test.db.select().from(users);
    expect(all).toHaveLength(1);
    expect(await test.db.select().from(sessions)).toHaveLength(2);
  });

  it("AC-01-12: 5 wrong codes count down and then the correct code is refused too", async () => {
    const code = await sendPhone();
    const wrong = wrongOf(code);
    for (const left of [4, 3, 2, 1]) {
      const res = await verifyCode(deps, { phone: PHONE, code: wrong });
      expect(res.status).toBe(400);
      const b = await body(res);
      expect(b.error.code).toBe("INVALID_CODE");
      expect(b.error.attemptsLeft).toBe(left);
    }
    const fifth = await verifyCode(deps, { phone: PHONE, code: wrong });
    expect(fifth.status).toBe(429);
    expect((await body(fifth)).error.code).toBe("TOO_MANY_ATTEMPTS");
    const after = await verifyCode(deps, { phone: PHONE, code });
    expect(after.status).toBe(429);
    expect((await body(after)).error.code).toBe("TOO_MANY_ATTEMPTS");
  });

  it("AC-01-13: a code works at 119.999 seconds and is expired at exactly 120", async () => {
    const code = await sendPhone();
    clock.set(119.999);
    const ok = await verifyCode(deps, { phone: PHONE, code });
    expect(ok.status).toBe(200);
    await resetTables(test);
    clock.set(1000);
    const code2 = await sendPhone();
    clock.set(1120);
    const late = await verifyCode(deps, { phone: PHONE, code: code2 });
    expect(late.status).toBe(410);
    expect((await body(late)).error.code).toBe("CODE_EXPIRED");
  });

  it("AC-01-14: CODE_EXPIRED without a code, for a used code and for another flow or address", async () => {
    const none = await verifyCode(deps, { phone: PHONE, code: "1234" });
    expect(none.status).toBe(410);

    const code = await sendPhone();
    expect((await verifyCode(deps, { phone: PHONE, code })).status).toBe(200);
    const again = await verifyCode(deps, { phone: PHONE, code });
    expect(again.status).toBe(410);
    expect((await body(again)).error.code).toBe("CODE_EXPIRED");

    // A fresh code for the phone does not work for another address or for the email flow.
    clock.set(200);
    const code2 = await sendPhone();
    expect((await verifyCode(deps, { phone: "+380509999999", code: code2 })).status).toBe(410);
    expect((await verifyCode(deps, { email: EMAIL, code: code2 })).status).toBe(410);
    expect((await verifyCode(deps, { phone: PHONE, code: code2 })).status).toBe(200);
  });

  it("AC-01-15: after a new code was sent the previous code is wrong", async () => {
    const first = await sendPhone();
    clock.set(60);
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);
    // Make the codes differ, as the test may not rely on chance.
    const rows = await test.db.select().from(signInCodes).orderBy(signInCodes.createdAt);
    const newest = rows[1];
    const second = wrongOf(first);
    await test.db
      .update(signInCodes)
      .set({ codeHash: hashCode(SECRET, newest.id, second) })
      .where(eq(signInCodes.id, newest.id));
    const res = await verifyCode(deps, { phone: PHONE, code: first });
    expect(res.status).toBe(400);
    expect((await body(res)).error.code).toBe("INVALID_CODE");
    expect((await verifyCode(deps, { phone: PHONE, code: second })).status).toBe(200);
  });

  it("AC-01-16: the same correct code sent twice at once gives one 200 and one 410", async () => {
    const code = await sendPhone();
    const results = await Promise.all([
      verifyCode(deps, { phone: PHONE, code }),
      verifyCode(deps, { phone: PHONE, code }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
    expect(await test.db.select().from(users)).toHaveLength(1);
    expect(await test.db.select().from(sessions)).toHaveLength(1);
  });

  it("AC-01-17: 10 wrong codes at once give 4 INVALID_CODE and 6 TOO_MANY_ATTEMPTS", async () => {
    const wrong = wrongOf(await sendPhone());
    const results = await Promise.all(
      Array.from({ length: 10 }, () => verifyCode(deps, { phone: PHONE, code: wrong })),
    );
    const codes = await Promise.all(results.map(async (r) => (await body(r)).error.code));
    expect(codes.filter((c) => c === "INVALID_CODE")).toHaveLength(4);
    expect(codes.filter((c) => c === "TOO_MANY_ATTEMPTS")).toHaveLength(6);
  });

  it("AC-01-18: a removed user with the correct code gets 403, no session, code used up", async () => {
    await signIn();
    await test.db.update(users).set({ removedAt: new Date(Date.UTC(2027, 0, 1)) });
    clock.set(100);
    const code = await sendPhone();
    const res = await verifyCode(deps, { phone: PHONE, code });
    expect(res.status).toBe(403);
    expect((await body(res)).error.code).toBe("ACCOUNT_REMOVED");
    expect(await test.db.select().from(sessions)).toHaveLength(1); // only the old one
    const again = await verifyCode(deps, { phone: PHONE, code });
    expect(again.status).toBe(410);
    // A wrong code gets INVALID_CODE, like anyone else.
    clock.set(200);
    const code3 = await sendPhone();
    const wrong = await verifyCode(deps, { phone: PHONE, code: wrongOf(code3) });
    expect((await body(wrong)).error.code).toBe("INVALID_CODE");
  });

  it("AC-01-19: bad bodies and formats give their answer and wrong_attempts stays the same", async () => {
    await sendPhone();
    const cases: [unknown, string][] = [
      ["not json", "VALIDATION_ERROR"],
      ["[]", "VALIDATION_ERROR"],
      [{ code: "1234" }, "VALIDATION_ERROR"],
      [{ phone: PHONE, email: EMAIL, code: "1234" }, "VALIDATION_ERROR"],
      [{ phone: PHONE }, "VALIDATION_ERROR"],
      [{ phone: PHONE, code: 1234 }, "VALIDATION_ERROR"],
      [{ phone: PHONE, code: "123" }, "VALIDATION_ERROR"],
      [{ phone: PHONE, code: "12345" }, "VALIDATION_ERROR"],
      [{ phone: PHONE, code: "12a4" }, "VALIDATION_ERROR"],
      [{ phone: "12345", code: "1234" }, "INVALID_PHONE"],
      [{ email: "nope", code: "1234" }, "INVALID_EMAIL"],
    ];
    for (const [input, code] of cases) {
      const res = await verifyCode(deps, input);
      expect(res.status, JSON.stringify(input)).toBe(400);
      expect((await body(res)).error.code, JSON.stringify(input)).toBe(code);
    }
    const [row] = await test.db.select().from(signInCodes);
    expect(row.wrongAttempts).toBe(0);
  });

  it("AC-02-52: a control character or a lone surrogate in an email gives INVALID_EMAIL", async () => {
    for (const email of ["na\u0000me@example.com", "na\ud83dme@example.com"]) {
      const res = await verifyCode(deps, { email, code: "1234" });
      expect(res.status).toBe(400);
      expect((await body(res)).error.code).toBe("INVALID_EMAIL");
    }
  });

  it("AC-01-20: a 200 records one code_verified event; other answers record none", async () => {
    const code = await sendPhone();
    await verifyCode(deps, { phone: PHONE, code: wrongOf(code) });
    await verifyCode(deps, { phone: "bad", code });
    expect(await test.db.select().from(events)).toHaveLength(0);
    const res = await verifyCode(deps, { phone: PHONE, code });
    expect(res.status).toBe(200);
    const [user] = await test.db.select().from(users);
    const saved = await test.db.select().from(events);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name: "code_verified", userId: user.id });
  });

  it("AC-01-20: if saving the event fails the answer is still 200", async () => {
    const failing = makeDeps(test, services, {
      logEvent: (event) =>
        logEvent(event, {
          configured: () => true,
          insert: async () => {
            throw new Error("db down");
          },
        }),
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const code = await sendPhone();
    const res = await verifyCode(failing, { phone: PHONE, code });
    spy.mockRestore();
    expect(res.status).toBe(200);
  });
});

describe("sessions", () => {
  const bearer = (token: string | null, scheme = "Bearer") =>
    new Request("http://localhost/x", {
      method: "POST",
      headers: token === null ? {} : { authorization: `${scheme} ${token}` },
    });

  it("AC-01-21: the signed-in check gives the user or the right error", async () => {
    const { accessToken } = await signIn();
    const ok = await authenticate(bearer(accessToken), deps);
    expect(ok.ok && ok.user.phone).toBe(PHONE);
    expect((await authenticate(bearer(accessToken, "bEaReR"), deps)).ok).toBe(true);

    const bad = async (req: Request) => {
      const r = await authenticate(req, deps);
      return r.ok ? "ok" : r.error;
    };
    expect(await bad(bearer(null))).toBe("UNAUTHORIZED");
    expect(await bad(new Request("http://x", { headers: { authorization: "Bearer" } }))).toBe("UNAUTHORIZED");
    expect(await bad(new Request("http://x", { headers: { authorization: "Bearer " } }))).toBe("UNAUTHORIZED");
    expect(await bad(new Request("http://x", { headers: { authorization: accessToken } }))).toBe("UNAUTHORIZED");
    expect(await bad(bearer(` ${accessToken}`))).toBe("UNAUTHORIZED");
    expect(await bad(bearer(accessToken.slice(0, 42)))).toBe("UNAUTHORIZED");
    expect(await bad(bearer("A".repeat(43)))).toBe("UNAUTHORIZED");

    clock.set(30 * 24 * 3600 - 1);
    expect(await bad(bearer(accessToken))).toBe("ok");
    clock.set(30 * 24 * 3600);
    expect(await bad(bearer(accessToken))).toBe("UNAUTHORIZED");

    clock.set(0);
    await test.db.update(users).set({ removedAt: new Date(Date.UTC(2027, 0, 1)) });
    expect(await bad(bearer(accessToken))).toBe("ACCOUNT_REMOVED");

    const noDb = makeDeps(test, services, { configured: () => false });
    expect((await authenticate(bearer(accessToken), noDb)).ok).toBe(false);
  });

  it("AC-01-22: signing out ends only that session; a second sign-out gives 401", async () => {
    const a = await signIn();
    clock.set(100);
    const b = await signIn();
    const res = await logout(deps, a.accessToken);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect((await authenticate(bearer(a.accessToken), deps)).ok).toBe(false);
    expect((await authenticate(bearer(b.accessToken), deps)).ok).toBe(true);
    const again = await logout(deps, a.accessToken);
    expect(again.status).toBe(401);
    expect((await body(again)).error.code).toBe("UNAUTHORIZED");
    expect((await logout(deps)).status).toBe(401);

    await test.db.update(users).set({ removedAt: new Date(Date.UTC(2027, 0, 1)) });
    expect((await logout(deps, b.accessToken)).status).toBe(204);
  });

  it("AC-01-27: expired sessions are deleted by the next successful sign-in", async () => {
    const first = await signIn();
    clock.set(31 * 24 * 3600);
    expect(await test.db.select().from(sessions)).toHaveLength(1);
    await signIn();
    const rows = await test.db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toBe(hashToken(first.accessToken));
  });
});

describe("safety", () => {
  it("AC-01-23: no column of the three tables holds the code, the token or the IP", async () => {
    const ip = "203.0.113.77";
    expect((await requestCode(deps, { phone: PHONE }, { "x-forwarded-for": ip })).status).toBe(200);
    const code = lastTelegramCode(services);
    const res = await verifyCode(deps, { phone: PHONE, code }, { "x-forwarded-for": ip });
    const { accessToken } = await body(res);
    const all = [
      ...(await test.db.select().from(users)),
      ...(await test.db.select().from(signInCodes)),
      ...(await test.db.select().from(sessions)),
    ];
    for (const row of all) {
      for (const value of Object.values(row)) {
        const text = value instanceof Date ? value.toISOString() : String(value);
        expect(text).not.toBe(code);
        expect(text).not.toContain(accessToken);
        expect(text).not.toContain(ip);
      }
    }
  });

  it("AC-01-24: each failure logs exactly its line and the other answers log nothing", async () => {
    const lines = () => deps.log.mock.calls.map((c) => c[0]);
    // 200, 400, 410, 429 log nothing.
    const code = await sendPhone();
    await verifyCode(deps, { phone: PHONE, code: wrongOf(code) });
    await verifyCode(deps, { phone: "bad", code });
    await requestCode(deps, { phone: PHONE });
    expect((await verifyCode(deps, { phone: PHONE, code })).status).toBe(200);
    expect((await verifyCode(deps, { phone: PHONE, code })).status).toBe(410);
    expect(lines()).toEqual([]);

    // Telegram errors.
    clock.set(1000);
    services.telegram.mockResolvedValueOnce(Response.json({ ok: false, error: "PHONE_NUMBER_NOT_FOUND" }));
    expect((await requestCode(deps, { phone: "+380501110000" })).status).toBe(422);
    expect(lines()).toEqual(["Telegram send failed: PHONE_NUMBER_NOT_FOUND"]);
    deps.log.mockClear();
    services.telegram.mockResolvedValueOnce(Response.json({ ok: false, error: "PHONE_NUMBER_INVALID" }));
    await requestCode(deps, { phone: "+380501110001" });
    expect(lines()).toEqual(["Telegram send failed: PHONE_NUMBER_INVALID"]);
    deps.log.mockClear();
    services.telegram.mockResolvedValueOnce(Response.json({ ok: false, error: "bad error name!" }));
    await requestCode(deps, { phone: "+380501110002" });
    expect(lines()).toEqual(["Telegram send failed: UNKNOWN"]);
    deps.log.mockClear();
    services.telegram.mockResolvedValueOnce(new Response("<html>", { status: 502 }));
    await requestCode(deps, { phone: "+380501110003" });
    expect(lines()).toEqual(["Telegram send failed: UNKNOWN"]);
    deps.log.mockClear();

    // Resend.
    services.resend.mockResolvedValueOnce(new Response("no", { status: 403 }));
    await requestCode(deps, { email: EMAIL });
    expect(lines()).toEqual(["Email send failed: 403"]);
    deps.log.mockClear();

    // Missing setting and database failure.
    vi.stubEnv("AUTH_SECRET", "short");
    await requestCode(deps, { phone: PHONE });
    await verifyCode(deps, { phone: PHONE, code: "1234" });
    expect(lines()).toEqual(["Sign-in is not configured", "Sign-in is not configured"]);
    deps.log.mockClear();
    vi.stubEnv("AUTH_SECRET", SECRET);
    const broken = makeDeps(test, services, {
      getDb: () => {
        throw new Error(`boom ${PHONE} postgres://u:pw@h/db`);
      },
    });
    await requestCode(broken, { phone: PHONE });
    await verifyCode(broken, { phone: PHONE, code: "1234" });
    await logout(broken, "A".repeat(43));
    expect(broken.log.mock.calls.map((c) => c[0])).toEqual([
      "Sign-in failed",
      "Sign-in failed",
      "Sign-in failed",
    ]);

    // 204, 401 and 403 log nothing.
    deps.log.mockClear();
    clock.set(5000);
    const first = await signIn("+380509990001");
    expect((await logout(deps, first.accessToken)).status).toBe(204);
    expect((await logout(deps, first.accessToken)).status).toBe(401);
    expect((await logout(deps)).status).toBe(401);
    await signIn("+380509990002");
    await test.db.update(users).set({ removedAt: new Date(Date.UTC(2027, 0, 1)) });
    clock.set(5100);
    const removedCode = await sendPhone("+380509990002");
    expect((await verifyCode(deps, { phone: "+380509990002", code: removedCode })).status).toBe(403);
    expect(lines()).toEqual([]);

    // A timeout logs exactly its own line.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const hanging = makeDeps(test, {
        ...services,
        fetch: vi.fn((_url: string, init?: RequestInit) => {
          return new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          });
        }),
      });
      const pendingTelegram = requestCode(hanging, { phone: "+380509990003" });
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await pendingTelegram).status).toBe(503);
      expect(hanging.log.mock.calls.map((c) => c[0])).toEqual(["Telegram send failed: TIMEOUT"]);
      hanging.log.mockClear();
      const pendingEmail = requestCode(hanging, { email: "timeout@example.com" });
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await pendingEmail).status).toBe(503);
      expect(hanging.log.mock.calls.map((c) => c[0])).toEqual(["Email send failed: TIMEOUT"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("AC-01-25: every response has Cache-Control no-store and errors have the translated text", async () => {
    const check = async (res: Response, text?: string) => {
      expect(res.headers.get("cache-control")).toBe("no-store");
      if (text) expect((await body(res)).error.message).toBe(text);
    };
    await check(await requestCode(deps, {}, { "accept-language": "en" }), "Please check what you entered.");
    await check(await requestCode(deps, {}), "Перевірте введені дані.");
    await check(await requestCode(deps, { phone: PHONE }));
    await check(await requestCode(deps, { phone: PHONE }, { "accept-language": "en" }), "Too many requests. Please try again a little later.");
    await check(await verifyCode(deps, { phone: PHONE, code: "0000" }, { "accept-language": "en-US,en;q=0.9" }), undefined);
    await check(await verifyCode(deps, { phone: "+380509990000", code: "0000" }, { "accept-language": "en" }), "This code is no longer valid. Please request a new one.");
    await check(await logout(deps), "Увійдіть ще раз.");
    clock.set(500);
    const { accessToken } = await signIn("+380507770000");
    const ok = await logout(deps, accessToken);
    expect(ok.status).toBe(204);
    await check(ok);
    const noDb = makeDeps(test, services, { configured: () => false });
    await check(await logout(noDb, accessToken), "Щось пішло не так. Спробуйте ще раз.");
  });
});

describe("database rules", () => {
  it("AC-01-26: the database refuses duplicates and wrong combinations", async () => {
    const insert = (v: Record<string, unknown>) =>
      test.db.insert(users).values(v as typeof users.$inferInsert);
    await insert({ signInMethod: "telegram", phone: PHONE });
    await insert({ signInMethod: "email", email: EMAIL });
    await expect(insert({ signInMethod: "telegram", phone: PHONE })).rejects.toThrow();
    await expect(insert({ signInMethod: "email", email: EMAIL })).rejects.toThrow();
    await expect(insert({ signInMethod: "telegram" })).rejects.toThrow();
    await expect(insert({ signInMethod: "email", email: "x@y.zz", phone: "+380500000000" })).rejects.toThrow();
    await expect(insert({ signInMethod: "email" })).rejects.toThrow();
    await expect(insert({ signInMethod: "other", phone: "+380500000001" })).rejects.toThrow();
    // A telegram user may have the same email as another user's sign-in email.
    await insert({ signInMethod: "telegram", phone: "+380500000002", email: EMAIL });
    expect(await test.db.select().from(users)).toHaveLength(3);
  });
});
