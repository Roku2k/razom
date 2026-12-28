import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { vi } from "vitest";
import { events } from "@/db/schema";
import { logEvent } from "@/lib/events";
import { setClock } from "./clock";
import type { AuthDeps, Db } from "./deps";
import { handleLogout, handleRequestCode, handleVerifyCode } from "./index";

/** A parsed JSON answer; tests read nested fields freely. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = Record<string, any>;

export const SECRET = "test-secret-that-is-at-least-32-chars-long";
export const PHONE = "+380501234567";
export const EMAIL = "name@example.com";

export async function createTestDb() {
  const client = new PGlite();
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "src/db/migrations") });
  return { client, db };
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;

export async function resetTables({ client }: TestDb) {
  await client.exec("truncate table sessions, sign_in_codes, users, breakfasts, events restart identity cascade");
}

/** A fake clock, in seconds from a fixed start. */
export function useClock(start = Date.UTC(2027, 0, 1)) {
  let ms = start;
  setClock(() => new Date(ms));
  return {
    set(seconds: number) {
      ms = start + seconds * 1000;
    },
    at: (seconds: number) => {
      ms = start + seconds * 1000;
    },
  };
}

export type FakeServices = {
  fetch: ReturnType<typeof vi.fn>;
  telegram: ReturnType<typeof vi.fn>;
  resend: ReturnType<typeof vi.fn>;
};

/** Fake Telegram and Resend. Each can be given a function that returns the Response. */
export function fakeServices(): FakeServices {
  const telegram = vi.fn<(body: Record<string, unknown>) => Promise<Response>>(async () => Response.json({ ok: true }));
  const resend = vi.fn<(body: Record<string, unknown>) => Promise<Response>>(async () => Response.json({ id: "x" }));
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (url === "https://gatewayapi.telegram.org/sendVerificationMessage") return telegram(body);
    if (url === "https://api.resend.com/emails") return resend(body);
    throw new Error("unexpected url");
  });
  return { fetch, telegram, resend };
}

export function makeDeps(
  test: TestDb,
  services: FakeServices,
  extra: Partial<Omit<AuthDeps, "log">> = {},
): AuthDeps & { log: ReturnType<typeof vi.fn> } {
  const log = vi.fn();
  return {
    configured: () => true,
    getDb: () => test.db as unknown as Db,
    fetch: services.fetch as unknown as typeof fetch,
    log,
    logEvent: (event) =>
      logEvent(event, {
        configured: () => true,
        insert: (row) => test.db.insert(events).values(row),
      }),
    ...extra,
  };
}

export function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`http://localhost/api/v1/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export const requestCode = (deps: AuthDeps, body: unknown, headers?: Record<string, string>) =>
  handleRequestCode(post("code", body, headers), deps);

export const verifyCode = (deps: AuthDeps, body: unknown, headers?: Record<string, string>) =>
  handleVerifyCode(post("verify", body, headers), deps);

export const logout = (deps: AuthDeps, token?: string) =>
  handleLogout(
    post("logout", "", token === undefined ? {} : { authorization: `Bearer ${token}` }),
    deps,
  );

/** The code that the fake service last received. */
export function lastTelegramCode(services: FakeServices): string {
  return String(services.telegram.mock.calls.at(-1)![0].code);
}

export function lastEmailCode(services: FakeServices): string {
  const text = String(services.resend.mock.calls.at(-1)![0].text);
  return /(\d{4})/.exec(text)![1];
}
