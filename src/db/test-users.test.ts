import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setClock } from "@/lib/auth/clock";
import type { Db } from "@/lib/auth/deps";
import { createTestDb, resetTables, useClock, type TestDb } from "@/lib/auth/test-helpers";
import { profileComplete } from "@/lib/profile/complete";
import { ageOn, checkBirthDate, parseDate, validateChanges } from "@/lib/profile/fields";
import { makeProfileJpeg } from "@/lib/profile/image";
import { INTEREST_GROUPS, INTERESTS } from "@/lib/profile/lists";
import { events, photos, users } from "./schema";
import { runTestUsersStep } from "./test-users";

const URL = "postgres://user:secret@host/db";
const RUN = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "dev",
  VERCEL_GIT_REPO_OWNER: "Roku2k",
  DATABASE_URL_UNPOOLED: URL,
};

let test: TestDb;
const close = vi.fn(async () => {});
const connect = vi.fn((url: string): { db: Db; close: () => Promise<void> } => {
  expect(url).toBe(URL);
  return { db: test.db as unknown as Db, close };
});

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(async () => {
  await test.client.close();
});
beforeEach(async () => {
  await resetTables(test);
  useClock(); // 1 January 2027
  vi.clearAllMocks();
});
afterEach(() => setClock(null));

async function run(env: Record<string, string | undefined> = RUN) {
  const log = vi.fn();
  await runTestUsersStep({ env, connect, log });
  return log.mock.calls.map(([line]) => line);
}

describe("the test users", () => {
  it("AC-00-28: creates 12 users with complete, valid profiles", async () => {
    expect(await run()).toEqual(["Test users: 12 created"]);
    expect(close).toHaveBeenCalledTimes(1);

    const rows = await test.db.select().from(users);
    const names = ["woman", "man"].flatMap((who) => [1, 2, 3, 4, 5, 6].map((n) => `${who}${n}@razom.test`));
    expect(rows.map((r) => r.email).sort()).toEqual(names.sort());
    for (const user of rows) {
      const { firstName, birthDate, gender, email, interests, jobLine, icebreakers, language } = user;
      const { changes, problems } = validateChanges({ firstName, birthDate, gender, email, interests, jobLine, icebreakers, language });
      expect(problems, email!).toEqual([]);
      // Saved in the form that the server would save.
      expect(changes).toEqual({ firstName, birthDate, gender, email, interests, jobLine, icebreakers, language });
      expect(checkBirthDate(birthDate)).toBe("ok");
      const age = ageOn(parseDate(birthDate!)!, [2027, 1, 1]);
      expect(age).toBeGreaterThanOrEqual(21);
      expect(age).toBeLessThanOrEqual(44);
      expect(firstName).toMatch(/^\p{Script=Cyrillic}+$/u);
      expect(user.signInMethod).toBe("email");
      expect(gender).toBe(email!.startsWith("woman") ? "female" : "male");
      expect(user.profileCompletedAt).not.toBeNull();
      expect(await profileComplete(test.db as unknown as Db, user)).toBe(true);
    }

    const count = (f: (r: (typeof rows)[number]) => unknown) => rows.filter(f).length;
    expect(new Set(rows.map((r) => r.firstName)).size).toBe(12);
    expect(new Set(rows.map((r) => r.birthDate)).size).toBe(12);
    expect(count((r) => r.language === "uk")).toBe(8);
    expect(count((r) => r.jobLine)).toBe(6);
    expect(count((r) => r.icebreakers.length > 0)).toBe(6);
    const used = new Set(rows.flatMap((r) => r.interests));
    expect(new Set(INTERESTS.filter((i) => used.has(i.id)).map((i) => i.group))).toEqual(new Set(INTEREST_GROUPS));

    const pictures = await test.db.select().from(photos);
    expect(new Set(pictures.map((p) => p.data.toString("base64"))).size).toBe(12);
    for (const { data } of pictures) {
      expect(data.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
      await expect(makeProfileJpeg(data)).resolves.toBeInstanceOf(Buffer);
    }
  });

  it("AC-00-29: a second run creates only what is missing and changes nothing else", async () => {
    await run();
    await test.db.update(users).set({ firstName: "Інша", removedAt: new Date(0) }).where(eq(users.email, "woman1@razom.test"));
    const [woman2] = await test.db.select().from(users).where(eq(users.email, "woman2@razom.test"));
    await test.db.delete(photos).where(eq(photos.userId, woman2.id)); // EC-00-19
    await test.db.delete(users).where(eq(users.email, "man1@razom.test"));
    const before = await test.db.select().from(users);

    expect(await run()).toEqual(["Test users: 1 created"]);
    const after = await test.db.select().from(users);
    expect(after).toHaveLength(12);
    for (const row of before) expect(after).toContainEqual(row);
    expect(await test.db.select().from(photos).where(eq(photos.userId, woman2.id))).toHaveLength(0);
    expect(await run()).toEqual(["Test users: 0 created"]);
  });

  it("EC-00-13: two runs at the same moment create each user once", async () => {
    const lines = (await Promise.all([run(), run()])).flat();
    expect(lines).not.toContain("Test users failed");
    expect(await test.db.select().from(users)).toHaveLength(12);
    expect(await test.db.select().from(photos)).toHaveLength(12);
  });

  const skipped: [string, Record<string, string | undefined>][] = [
    ["production, branch main", { ...RUN, VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" }],
    ["production, branch dev", { ...RUN, VERCEL_ENV: "production" }],
    ["branch release", { ...RUN, VERCEL_GIT_COMMIT_REF: "release" }],
    ["a PR branch", { ...RUN, VERCEL_GIT_COMMIT_REF: "feature/x" }],
    ["another owner", { ...RUN, VERCEL_GIT_REPO_OWNER: "other" }],
    ["no variables", {}],
  ];
  it.each(skipped)("AC-00-30: skipped with %s", async (_name, env) => {
    expect(await run(env)).toEqual(["Test users skipped"]);
    expect(connect).not.toHaveBeenCalled();
  });

  it("AC-00-30: runs without a valid TEST_SIGN_IN_CODE", async () => {
    expect(await run({ ...RUN, TEST_SIGN_IN_CODE: "12a4" })).toEqual(["Test users: 12 created"]);
  });

  it("AC-00-31: a failure or a missing address prints one fixed line and never throws", async () => {
    expect(await run({ ...RUN, DATABASE_URL_UNPOOLED: " " })).toEqual(["Test users failed"]);
    expect(connect).not.toHaveBeenCalled();
    connect.mockImplementationOnce(() => {
      const transaction = async () => {
        throw new Error(`broke at ${URL}`);
      };
      return { db: { transaction } as unknown as Db, close: async () => Promise.reject(new Error(URL)) };
    });
    expect(await run()).toEqual(["Test users failed"]);
    // The script itself always ends with 0.
    expect(readFileSync("src/db/create-test-users.ts", "utf8")).toMatch(/\.then\(\(\) => process\.exit\(0\)\);\s*$/);
  });

  it("AC-00-32: the build runs it last, and only if the steps before succeeded", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(scripts.build.split(" && ")).toEqual([
      "next build",
      "tsx src/db/migrate.ts",
      "tsx src/db/create-test-users.ts",
    ]);
  });

  it("AC-00-33: no events are recorded", async () => {
    await run();
    expect(await test.db.select().from(events)).toHaveLength(0);
  });
});
