import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { users } from "@/db/schema";

const cookieStore = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "razom_session" && cookieStore.value !== undefined
        ? { name, value: cookieStore.value }
        : undefined,
  }),
}));

vi.mock("next/server", () => ({ connection: async () => {} }));

import { setClock } from "./clock";
import { authenticate, handleLogout } from "./index";
import { currentSession } from "./page-session";
import {
  PHONE,
  SECRET,
  createTestDb,
  fakeServices,
  lastTelegramCode,
  makeDeps,
  post,
  requestCode,
  resetTables,
  useClock,
  verifyCode,
  type FakeServices,
  type TestDb,
} from "./test-helpers";

let test: TestDb;
let services: FakeServices;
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
  useClock();
  deps = makeDeps(test, services);
  cookieStore.value = undefined;
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubEnv("TELEGRAM_GATEWAY_TOKEN", "tg-token");
});
afterEach(() => {
  setClock(null);
  vi.unstubAllEnvs();
});

async function signIn() {
  expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);
  const res = await verifyCode(deps, { phone: PHONE, code: lastTelegramCode(services) });
  return { res, token: ((await res.json()) as { accessToken: string }).accessToken };
}

const withCookie = (token: string, extra: Record<string, string> = {}) =>
  new Request("http://localhost/x", { headers: { cookie: `razom_session=${token}`, ...extra } });

const setCookies = (res: Response) => res.headers.getSetCookie();
const props = (cookie: string) => cookie.split(";").map((p) => p.trim()).sort();

describe("the cookie of /verify and /logout", () => {
  it("AC-01-30: /verify with 200 sets the cookie with exactly these properties", async () => {
    const { res, token } = await signIn();
    const cookies = setCookies(res);
    expect(cookies).toHaveLength(1);
    expect(props(cookies[0])).toEqual(
      [`razom_session=${token}`, "HttpOnly", "Max-Age=2592000", "Path=/", "SameSite=Lax", "Secure"].sort(),
    );
  });

  it("AC-01-30: other /verify answers set no cookie", async () => {
    expect((await requestCode(deps, { phone: PHONE })).status).toBe(200);
    const wrong = lastTelegramCode(services) === "0000" ? "0001" : "0000";
    const answers = [
      await verifyCode(deps, { phone: PHONE, code: wrong }), // 400 INVALID_CODE
      await verifyCode(deps, { phone: PHONE, code: "12" }), // 400 VALIDATION_ERROR
      await verifyCode(deps, { phone: "+380509999999", code: "1234" }), // 410
    ];
    expect(answers.map((r) => r.status)).toEqual([400, 400, 410]);
    for (const r of answers) expect(setCookies(r)).toEqual([]);
    const noDb = await verifyCode(makeDeps(test, services, { configured: () => false }), {
      phone: PHONE,
      code: "1234",
    });
    expect(noDb.status).toBe(503);
    expect(setCookies(noDb)).toEqual([]);
  });

  it("AC-01-30: /logout deletes the cookie with 204 and 401 and not with 503", async () => {
    const { token } = await signIn();
    const cleared = [
      "razom_session=",
      "HttpOnly",
      "Max-Age=0",
      "Path=/",
      "SameSite=Lax",
      "Secure",
    ].sort();

    const out = await handleLogout(post("logout", "", { cookie: `razom_session=${token}` }), deps);
    expect(out.status).toBe(204);
    expect(props(setCookies(out)[0])).toEqual(cleared);

    const again = await handleLogout(post("logout", "", { cookie: `razom_session=${token}` }), deps);
    expect(again.status).toBe(401);
    expect(props(setCookies(again)[0])).toEqual(cleared);

    const noToken = await handleLogout(post("logout", ""), deps);
    expect(noToken.status).toBe(401);
    expect(setCookies(noToken)).toHaveLength(1);

    const down = await handleLogout(
      post("logout", "", { cookie: `razom_session=${token}` }),
      makeDeps(test, services, { configured: () => false }),
    );
    expect(down.status).toBe(503);
    expect(setCookies(down)).toEqual([]);
  });
});

describe("who is signed in, by header or cookie", () => {
  it("AC-01-31: no header and a valid cookie give the account", async () => {
    const { token } = await signIn();
    const result = await authenticate(withCookie(token), deps);
    expect(result.ok && result.user.phone).toBe(PHONE);
  });

  it("AC-01-31: a wrong header with a valid cookie, a wrong cookie, or neither give UNAUTHORIZED", async () => {
    const { token } = await signIn();
    const wrongHeader = withCookie(token, { authorization: "Bearer nope" });
    const otherToken = "A".repeat(43);
    const cases = [
      wrongHeader,
      withCookie(token, { authorization: "" }),
      withCookie(otherToken), // right form, unknown token
      withCookie(token.slice(0, 42)), // wrong length
      new Request("http://localhost/x"),
    ];
    for (const request of cases) {
      expect(await authenticate(request, deps)).toEqual({ ok: false, error: "UNAUTHORIZED" });
    }
  });

  it("AC-01-31: a valid header wins over a wrong cookie", async () => {
    const { token } = await signIn();
    const request = new Request("http://localhost/x", {
      headers: { authorization: `Bearer ${token}`, cookie: `razom_session=${"B".repeat(43)}` },
    });
    expect((await authenticate(request, deps)).ok).toBe(true);
  });

  it("AC-01-31: a removed person gives ACCOUNT_REMOVED by cookie too", async () => {
    const { token } = await signIn();
    await test.db.update(users).set({ removedAt: new Date() }).where(eq(users.phone, PHONE));
    expect(await authenticate(withCookie(token), deps)).toEqual({
      ok: false,
      error: "ACCOUNT_REMOVED",
    });
  });

  it("AC-01-32: a page reads the cookie of its request, each time", async () => {
    const { token } = await signIn();
    cookieStore.value = token;
    expect((await currentSession(deps)).ok).toBe(true);
    cookieStore.value = undefined;
    expect(await currentSession(deps)).toEqual({ ok: false, error: "UNAUTHORIZED" });
    await test.db.update(users).set({ removedAt: new Date() }).where(eq(users.phone, PHONE));
    cookieStore.value = token;
    expect(await currentSession(deps)).toEqual({ ok: false, error: "ACCOUNT_REMOVED" });
    expect(
      await currentSession(makeDeps(test, services, { configured: () => false })),
    ).toEqual({ ok: false, error: "SERVICE_UNAVAILABLE" });
  });
});
