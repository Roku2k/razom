import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { setClock } from "./clock";
import * as crypto from "./crypto";
import {
  createTestDb,
  fakeServices,
  makeDeps,
  requestCode,
  resetTables,
  SECRET,
  useClock,
  verifyCode,
  type FakeServices,
  type Json,
  type TestDb,
} from "./test-helpers";
import { testSignInCode } from "./test-sign-in";

/** Nowhere else in the test data. The random source is fixed to another value. */
const CODE = "7391";
const RANDOM = "2468";
const ON = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "dev",
  VERCEL_GIT_REPO_OWNER: "Roku2k",
  TEST_SIGN_IN_CODE: CODE,
};
const TEST_ADDRESSES = [{ email: "new-1@razom.test" }, { phone: "+380000000001" }];

let test: TestDb;
let services: FakeServices;
let clock: ReturnType<typeof useClock>;

const setEnv = (env: Record<string, string>) => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
};
const json = async (res: Response) => (await res.json()) as Json;
const sentCodes = () => [
  ...services.telegram.mock.calls.map(([b]) => b.code),
  ...services.resend.mock.calls.map(([b]) => /(\d{4})/.exec(b.text)![1]),
];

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
  vi.spyOn(crypto, "generateCode").mockReturnValue(RANDOM);
  setEnv({ ...ON, AUTH_SECRET: SECRET, TELEGRAM_GATEWAY_TOKEN: "tg-token", RESEND_API_KEY: "re-key", EMAIL_FROM: "" });
});
afterEach(() => {
  setClock(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("AC-00-20: when test sign-in is on", () => {
  it("AC-00-20: on with the four values", () => {
    expect(testSignInCode(ON)).toBe(CODE);
    expect(testSignInCode({ ...ON, TEST_SIGN_IN_CODE: "0042" })).toBe("0042");
  });

  const off: [string, Record<string, string | undefined>][] = [
    ["production, branch main", { ...ON, VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" }],
    ["production, branch dev", { ...ON, VERCEL_ENV: "production" }],
    ["local development", { ...ON, VERCEL_ENV: "development" }],
    ["branch release", { ...ON, VERCEL_GIT_COMMIT_REF: "release" }],
    ["a PR branch", { ...ON, VERCEL_GIT_COMMIT_REF: "feature/x" }],
    ["another owner", { ...ON, VERCEL_GIT_REPO_OWNER: "other" }],
    ["no VERCEL_ENV", { ...ON, VERCEL_ENV: undefined }],
    ["no branch", { ...ON, VERCEL_GIT_COMMIT_REF: undefined }],
    ["no owner", { ...ON, VERCEL_GIT_REPO_OWNER: undefined }],
    ["no variables", {}],
    ...[" 1234", "123", "12345", "12a4", "1234\n", ""].map((code): [string, Record<string, string>] => [
      `code ${JSON.stringify(code)}`,
      { ...ON, TEST_SIGN_IN_CODE: code },
    ]),
    ["no code", { ...ON, TEST_SIGN_IN_CODE: undefined }],
  ];
  it.each(off)("AC-00-20: off with %s", (_name, env) => {
    expect(testSignInCode(env)).toBeNull();
  });
});

describe("AC-00-21: production", () => {
  it.each(TEST_ADDRESSES)("AC-00-21: a test address %o gets a random code that is sent", async (address) => {
    setEnv({ VERCEL_ENV: "production" });
    const deps = makeDeps(test, services);
    expect((await requestCode(deps, address)).status).toBe(200);
    expect(sentCodes()).toEqual([RANDOM]);
    const res = await verifyCode(deps, { ...address, code: CODE });
    expect(res.status).toBe(400);
    expect((await json(res)).error.code).toBe("INVALID_CODE");
  });
});

describe("signing in on dev", () => {
  it.each(TEST_ADDRESSES)("AC-00-22: nothing is sent for %o, also without the service keys", async (address) => {
    setEnv({ TELEGRAM_GATEWAY_TOKEN: "", RESEND_API_KEY: "" });
    const res = await requestCode(makeDeps(test, services), address);
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ expiresIn: 120, resendAfter: 60 });
    expect(services.fetch).not.toHaveBeenCalled();
  });

  it.each(TEST_ADDRESSES)("AC-00-23: the test code signs in %o, first as a new account", async (address) => {
    const deps = makeDeps(test, services);
    await requestCode(deps, address);
    const first = await verifyCode(deps, { ...address, code: CODE });
    expect(first.status).toBe(200);
    expect(await json(first)).toMatchObject({ isNewUser: true, profileComplete: false });

    clock.set(60);
    expect((await requestCode(deps, address)).status).toBe(200);
    const second = await verifyCode(deps, { ...address, code: CODE });
    expect(second.status).toBe(200);
    expect(await json(second)).toMatchObject({ isNewUser: false });
  });

  const ordinary = [
    { email: "name@example.com" },
    { email: "a@razom.test.com" },
    { email: "a@x.razom.test" },
    { email: "a.b@razom.test" },
    { email: `${"a".repeat(41)}@razom.test` },
    { phone: "+3800000000012" },
    { phone: "+380500000001" },
  ];
  it.each(ordinary)("AC-00-24: the ordinary address %o gets a random code", async (address) => {
    const deps = makeDeps(test, services);
    expect((await requestCode(deps, address)).status).toBe(200);
    expect(sentCodes()).toEqual([RANDOM]);
    expect((await json(await verifyCode(deps, { ...address, code: CODE }))).error.code).toBe("INVALID_CODE");
  });

  it("AC-00-25: whitespace and capitals do not matter in a test email", async () => {
    const deps = makeDeps(test, services);
    expect((await requestCode(deps, { email: " New-1@RAZOM.test " })).status).toBe(200);
    expect(services.fetch).not.toHaveBeenCalled();
    expect((await verifyCode(deps, { email: "new-1@razom.test", code: CODE })).status).toBe(200);
  });

  it("AC-00-26: the 60 seconds, the 2 minutes and the 5 attempts stay", async () => {
    const deps = makeDeps(test, services);
    const address = { email: "new-1@razom.test" };
    await requestCode(deps, address);
    clock.set(59);
    expect((await requestCode(deps, address)).status).toBe(429);
    clock.set(120);
    expect((await json(await verifyCode(deps, { ...address, code: CODE }))).error.code).toBe("CODE_EXPIRED");

    await requestCode(deps, address);
    const answers = [];
    for (let i = 0; i < 5; i += 1) {
      answers.push((await json(await verifyCode(deps, { ...address, code: "1111" }))).error.code);
    }
    expect(answers).toEqual([...Array(4).fill("INVALID_CODE"), "TOO_MANY_ATTEMPTS"]);
    expect((await json(await verifyCode(deps, { ...address, code: CODE }))).error.code).toBe("TOO_MANY_ATTEMPTS");
  });

  it("AC-00-27: the test code is in no log line, no answer and no text column", async () => {
    const deps = makeDeps(test, services);
    const output = ["log", "info", "warn", "error"].map((m) => vi.spyOn(console, m as "log").mockImplementation(() => {}));
    const seen: string[] = [];
    for (const address of TEST_ADDRESSES) {
      seen.push(await (await requestCode(deps, address)).text());
      seen.push(await (await verifyCode(deps, { ...address, code: "1111" })).text());
      const ok = (await verifyCode(deps, { ...address, code: CODE })) as Response;
      const { accessToken, ...rest } = await json(ok);
      expect(accessToken).toBeTruthy(); // random, so it could hold the four digits by chance
      seen.push(JSON.stringify(rest));
    }
    seen.push(JSON.stringify([deps.log.mock.calls, output.map((o) => o.mock.calls)]));
    expect(seen.join()).not.toContain(CODE);

    const columns = await test.db.execute<{ table_name: string; column_name: string }>(
      sql`select table_name, column_name from information_schema.columns where table_schema = 'public' and data_type = 'text'`,
    );
    expect(columns.rows.length).toBeGreaterThan(5);
    for (const { table_name, column_name } of columns.rows) {
      const { rows } = await test.db.execute(
        sql`select 1 from ${sql.identifier(table_name)} where ${sql.identifier(column_name)} = ${CODE}`,
      );
      expect(rows, `${table_name}.${column_name}`).toHaveLength(0);
    }
  });
});
