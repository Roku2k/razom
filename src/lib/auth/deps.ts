import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { getDb, isDatabaseConfigured } from "@/db";
import { logEvent, type EventInput } from "@/lib/events";
import { MIN_SECRET_LENGTH } from "./crypto";
import { NotConfiguredError } from "./http";

/** Works for node-postgres in production and PGlite in tests. */
export type Db = PgDatabase<PgQueryResultHKT, Record<string, never>>;

export type AuthDeps = {
  /** True when a database is set. */
  configured?: () => boolean;
  getDb?: () => Db;
  fetch?: typeof fetch;
  log?: (message: string) => void;
  logEvent?: (event: EventInput) => Promise<void>;
};

export type Resolved = Required<AuthDeps>;

export function resolveDeps(deps: AuthDeps = {}): Resolved {
  return {
    configured: deps.configured ?? isDatabaseConfigured,
    getDb: deps.getDb ?? (() => getDb() as unknown as Db),
    fetch: deps.fetch ?? ((...args) => globalThis.fetch(...args)),
    log: deps.log ?? ((m) => console.error(m)),
    logEvent: deps.logEvent ?? ((e) => logEvent(e)),
  };
}

/** Settings are read when a request needs them, never at import time. */
export function readSecret(): string | null {
  const secret = process.env.AUTH_SECRET;
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

export function requireDb(deps: Resolved): Db {
  if (!deps.configured()) throw new NotConfiguredError();
  return deps.getDb();
}

export function requireSecret(): string {
  const secret = readSecret();
  if (!secret) throw new NotConfiguredError();
  return secret;
}
