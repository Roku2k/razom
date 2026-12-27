import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { signInCodes } from "@/db/schema";
import { setClock } from "./clock";
import { hashCode } from "./crypto";
import {
  EMAIL,
  PHONE,
  SECRET,
  createTestDb,
  type Json,
  fakeServices,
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
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubEnv("TELEGRAM_GATEWAY_TOKEN", "tg-token");
  vi.stubEnv("RESEND_API_KEY", "re-key");
  vi.stubEnv("EMAIL_FROM", "");
});
afterEach(() => {
  setClock(null);
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const body = async (res: Response) => (await res.json()) as Json;
const codeRows = () => test.db.select().from(signInCodes);

describe("sending", () => {
  it("AC-01-1: a valid phone gets one Telegram request with 4 digits and ttl 120", async () => {
    const res = await requestCode(makeDeps(test, services), { phone: PHONE });
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ expiresIn: 120, resendAfter: 60 });
    expect(services.telegram).toHaveBeenCalledTimes(1);
    const sent = services.telegram.mock.calls[0][0];
    expect(sent.phone_number).toBe(PHONE);
    expect(sent.code).toMatch(/^\d{4}$/);
    expect(sent.ttl).toBe(120);
    const [url, init] = services.fetch.mock.calls[0];
    expect(url).toBe("https://gatewayapi.telegram.org/sendVerificationMessage");
    expect(init.headers.Authorization).toBe("Bearer tg-token");
    expect((await codeRows())[0].status).toBe("sent");
  });

  it("AC-01-2: email is normalized and the text is in the request language", async () => {
    const cases: [Record<string, string>, string, string][] = [
      [{ "accept-language": "en" }, "Your Razom code: ", "Your code to sign in to Razom is "],
      [{ "accept-language": "uk" }, "Ваш код для Razom: ", "Ваш код для входу в Razom: "],
      [{ "accept-language": "en-US,en;q=0.9" }, "Ваш код для Razom: ", "Ваш код для входу в Razom: "],
      [{}, "Ваш код для Razom: ", "Ваш код для входу в Razom: "],
    ];
    for (const [i, [headers, subject, text]] of cases.entries()) {
      clock.set(i * 25 * 3600); // far apart, so no limit is reached
      services.resend.mockClear();
      const deps = makeDeps(test, services);
      expect((await requestCode(deps, { email: " Name@Example.COM " }, headers)).status).toBe(200);
      expect(services.resend).toHaveBeenCalledTimes(1);
      const sent = services.resend.mock.calls[0][0];
      expect(sent.to).toBe("name@example.com");
      expect(sent.from).toBe("Razom <onboarding@resend.dev>");
      expect(sent.subject.startsWith(subject)).toBe(true);
      expect(sent.text.startsWith(text)).toBe(true);
      expect(sent.text).not.toContain("<");
    }
  });

  it("AC-01-3: wrong body or format gives its answer, nothing is sent or saved", async () => {
    const deps = makeDeps(test, services);
    const cases: [unknown, number, string][] = [
      ["not json", 400, "VALIDATION_ERROR"],
      ["[1]", 400, "VALIDATION_ERROR"],
      ["null", 400, "VALIDATION_ERROR"],
      [{}, 400, "VALIDATION_ERROR"],
      [{ phone: PHONE, email: EMAIL }, 400, "VALIDATION_ERROR"],
      [{ phone: "0501234567" }, 400, "INVALID_PHONE"],
      [{ phone: "+0501234567" }, 400, "INVALID_PHONE"],
      [{ phone: "+3805012" }, 400, "INVALID_PHONE"],
      [{ phone: "+3805012345678901" }, 400, "INVALID_PHONE"],
      [{ phone: " +380501234567" }, 400, "INVALID_PHONE"],
      [{ phone: 380501234567 }, 400, "INVALID_PHONE"],
      [{ email: "no-at-sign" }, 400, "INVALID_EMAIL"],
      [{ email: "a@b" }, 400, "INVALID_EMAIL"],
      [{ email: `${"a".repeat(250)}@b.co` }, 400, "INVALID_EMAIL"],
    ];
    for (const [input, status, code] of cases) {
      const res = await requestCode(deps, input);
      expect(res.status, JSON.stringify(input)).toBe(status);
      expect((await body(res)).error.code, JSON.stringify(input)).toBe(code);
    }
    expect(services.fetch).not.toHaveBeenCalled();
    expect(await codeRows()).toHaveLength(0);
    // Unknown extra fields are ignored.
    expect((await requestCode(deps, { phone: PHONE, extra: 1 })).status).toBe(200);
  });

  it("AC-02-52: a control character or a lone surrogate in an email gives INVALID_EMAIL", async () => {
    const deps = makeDeps(test, services);
    for (const email of ["na\u0000me@example.com", "na\ud83dme@example.com"]) {
      const res = await requestCode(deps, { email });
      expect(res.status).toBe(400);
      expect((await body(res)).error.code).toBe("INVALID_EMAIL");
    }
    expect(services.fetch).not.toHaveBeenCalled();
  });

  it("AC-01-4: a missing setting or database gives 503 and nothing is sent", async () => {
    const deps = makeDeps(test, services);
    const attempt = async (input: unknown) => {
      const res = await requestCode(deps, input);
      expect(res.status).toBe(503);
      expect((await body(res)).error.code).toBe("SERVICE_UNAVAILABLE");
    };
    vi.stubEnv("AUTH_SECRET", "");
    await attempt({ phone: PHONE });
    vi.stubEnv("AUTH_SECRET", "x".repeat(31));
    await attempt({ phone: PHONE });
    vi.stubEnv("AUTH_SECRET", SECRET);
    vi.stubEnv("TELEGRAM_GATEWAY_TOKEN", "");
    await attempt({ phone: PHONE });
    // The key of the other flow may be missing.
    expect((await requestCode(deps, { email: EMAIL })).status).toBe(200);
    vi.stubEnv("TELEGRAM_GATEWAY_TOKEN", "tg-token");
    vi.stubEnv("RESEND_API_KEY", "");
    await attempt({ email: "other@example.com" });
    vi.stubEnv("RESEND_API_KEY", "re-key");
    expect(services.telegram).not.toHaveBeenCalled();
    expect(services.resend).toHaveBeenCalledTimes(1);

    const noDb = makeDeps(test, services, { configured: () => false });
    expect((await requestCode(noDb, { phone: PHONE })).status).toBe(503);
    const failing = makeDeps(test, services, {
      getDb: () => {
        throw new Error("connection refused postgres://u:secret@h/db");
      },
    });
    expect((await requestCode(failing, { phone: PHONE })).status).toBe(503);
    expect(services.telegram).not.toHaveBeenCalled();

    // /verify: missing or short AUTH_SECRET, missing database, failing database.
    const verifyBody = { phone: PHONE, code: "1234" };
    const attemptVerify = async (d: typeof deps) => {
      const res = await verifyCode(d, verifyBody);
      expect(res.status).toBe(503);
      expect((await body(res)).error.code).toBe("SERVICE_UNAVAILABLE");
    };
    vi.stubEnv("AUTH_SECRET", "");
    await attemptVerify(deps);
    vi.stubEnv("AUTH_SECRET", "x".repeat(31));
    await attemptVerify(deps);
    vi.stubEnv("AUTH_SECRET", SECRET);
    await attemptVerify(noDb);
    await attemptVerify(failing);

    // /logout: missing database, failing database.
    const attemptLogout = async (d: typeof deps) => {
      const res = await logout(d, "A".repeat(43));
      expect(res.status).toBe(503);
      expect((await body(res)).error.code).toBe("SERVICE_UNAVAILABLE");
    };
    await attemptLogout(noDb);
    await attemptLogout(failing);
  });

  it("AC-01-5: each service error gives the answer in its table", async () => {
    const deps = makeDeps(test, services);
    const telegramCases: [string, number, string][] = [
      ["PHONE_NUMBER_NOT_FOUND", 422, "NO_TELEGRAM"],
      ["PHONE_NUMBER_NOT_AVAILABLE", 422, "NO_TELEGRAM"],
      ["PHONE_NUMBER_INVALID", 400, "INVALID_PHONE"],
      ["FLOOD_WAIT", 503, "SERVICE_UNAVAILABLE"],
    ];
    for (const [i, [error, status, code]] of telegramCases.entries()) {
      clock.set(i * 3);
      services.telegram.mockResolvedValueOnce(Response.json({ ok: false, error }));
      const res = await requestCode(deps, { phone: `+38050123456${i}` });
      expect(res.status).toBe(status);
      expect((await body(res)).error.code).toBe(code);
    }
    services.resend.mockResolvedValueOnce(new Response("no", { status: 403 }));
    const res = await requestCode(deps, { email: EMAIL });
    expect(res.status).toBe(503);
    expect((await codeRows()).filter((r) => r.status === "failed")).toHaveLength(5);
  });

  it("AC-01-5: no answer for 10 seconds from either service gives 503", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const deps = makeDeps(test, {
      ...services,
      fetch: vi.fn((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }),
    });
    for (const input of [{ phone: PHONE }, { email: EMAIL }]) {
      const pending = requestCode(deps, input);
      await vi.advanceTimersByTimeAsync(10_000);
      const res = await pending;
      expect(res.status).toBe(503);
    }
    expect(deps.log).toHaveBeenCalledWith("Telegram send failed: TIMEOUT");
    expect(deps.log).toHaveBeenCalledWith("Email send failed: TIMEOUT");
  });
});

describe("limits", () => {
  it("AC-01-6: a new code after 59 seconds gets 429 with retryAfter 1, after 60 it is sent", async () => {
    const deps = makeDeps(test, services);
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);
    for (const at of [59, 59.5]) {
      clock.set(at);
      const res = await requestCode(deps, { phone: PHONE });
      expect(res.status).toBe(429);
      const b = await body(res);
      expect(b.error.code).toBe("TOO_MANY_REQUESTS");
      expect(b.error.retryAfter).toBe(1);
    }
    expect(services.telegram).toHaveBeenCalledTimes(1);
    clock.set(60);
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);
    expect(services.telegram).toHaveBeenCalledTimes(2);
  });

  it("AC-01-7: the hourly and daily limits give the longest wait", async () => {
    const deps = makeDeps(test, services);
    for (const at of [0, 600, 1200, 1800, 2400]) {
      clock.set(at);
      expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);
    }
    clock.set(2401);
    const res = await requestCode(deps, { phone: PHONE });
    expect(res.status).toBe(429);
    expect((await body(res)).error.retryAfter).toBe(1199);
    clock.set(3600);
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);

    // 10 codes, one every 2 hours; the 11th, 1 hour after the 10th.
    const other = "+380509999999";
    for (let i = 0; i < 10; i++) {
      clock.set(10_000 + i * 7200);
      expect((await requestCode(deps, { phone: other })).status).toBe(200);
    }
    clock.set(10_000 + 9 * 7200 + 3600);
    const res11 = await requestCode(deps, { phone: other });
    expect(res11.status).toBe(429);
    expect((await body(res11)).error.retryAfter).toBe(18000);
    // Another address is not affected.
    expect((await requestCode(deps, { phone: "+380508888888" })).status).toBe(200);
  });

  it("AC-01-8: 30 requests per hour from one IP, the 31st gets 429", async () => {
    const deps = makeDeps(test, services);
    const ip = { "x-forwarded-for": " 203.0.113.5 , 10.0.0.1" };
    for (let i = 0; i < 30; i++) {
      const res = await requestCode(deps, { phone: `+3805000000${String(i).padStart(2, "0")}` }, ip);
      expect(res.status).toBe(200);
    }
    clock.set(10);
    const res = await requestCode(deps, { phone: "+380509999000" }, ip);
    expect(res.status).toBe(429);
    expect((await body(res)).error.retryAfter).toBe(3590);
    expect(
      (await requestCode(deps, { phone: "+380509999000" }, { "x-forwarded-for": "203.0.113.6" })).status,
    ).toBe(200);
    expect((await requestCode(deps, { phone: "+380509999001" })).status).toBe(200);
  });

  it("AC-01-9: a failed sending starts no waiting time and the old code keeps working", async () => {
    const deps = makeDeps(test, services);
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);
    clock.set(61);
    services.telegram.mockResolvedValueOnce(Response.json({ ok: false, error: "X" }));
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(503);
    clock.set(62);
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);

    // Second run: without the new request the first code (sent at 0) still works at 62.
    await resetTables(test);
    clock.set(0);
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);
    const firstCode = String(services.telegram.mock.calls.at(-1)![0].code);
    clock.set(61);
    services.telegram.mockResolvedValueOnce(Response.json({ ok: false, error: "X" }));
    await requestCode(deps, { phone: PHONE });
    clock.set(62);
    const res = await verifyCode(deps, { phone: PHONE, code: firstCode });
    expect(res.status).toBe(200);
  });

  it("AC-01-10: a second request while the first is being sent gets 429 with retryAfter 60", async () => {
    let release!: (r: Response) => void;
    services.telegram.mockImplementationOnce(
      () => new Promise<Response>((resolve) => (release = resolve)),
    );
    const deps = makeDeps(test, services);
    const first = requestCode(deps, { phone: PHONE });
    await vi.waitFor(() => expect(services.telegram).toHaveBeenCalledTimes(1));
    const second = await requestCode(deps, { phone: PHONE });
    expect(second.status).toBe(429);
    expect((await body(second)).error.retryAfter).toBe(60);
    release(Response.json({ ok: true }));
    expect((await first).status).toBe(200);
    expect(services.telegram).toHaveBeenCalledTimes(1);
  });
});

describe("cleanup and safety of sending", () => {
  it("AC-01-27: codes older than 24 hours are deleted by the next request for a code", async () => {
    const deps = makeDeps(test, services);
    await requestCode(deps, { phone: PHONE });
    clock.set(24 * 3600 - 1);
    await requestCode(deps, { phone: "+380501111111" });
    expect(await codeRows()).toHaveLength(2);
    clock.set(24 * 3600 + 1);
    await requestCode(deps, { phone: "+380502222222" });
    const rows = await codeRows();
    expect(rows.map((r) => r.address).sort()).toEqual(["+380501111111", "+380502222222"]);
  });

  it("AC-01-23: the code is stored only as a hash of the row id and the code", async () => {
    const deps = makeDeps(test, services);
    await requestCode(deps, { phone: PHONE }, { "x-forwarded-for": "203.0.113.5" });
    const code = String(services.telegram.mock.calls[0][0].code);
    const [row] = await codeRows();
    expect(row.codeHash).toBe(hashCode(SECRET, row.id, code));
    expect(Object.values(row)).not.toContain(code);
    expect(JSON.stringify(row)).not.toContain("203.0.113.5");
    expect(row.ipHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
