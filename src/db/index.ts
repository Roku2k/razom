import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

let pool: Pool | undefined;

/** True when DATABASE_URL is set and not empty. */
export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

/**
 * Connects only on first use, never at import time or while building.
 * Throws if DATABASE_URL is missing; callers check isDatabaseConfigured() first.
 */
export function getDb() {
  if (!pool) {
    const url = process.env.DATABASE_URL?.trim();
    if (!url) throw new Error("DATABASE_URL is not set");
    pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5000 });
    // Neon closes idle connections when it sleeps. Without a listener the
    // pool's "error" event would crash the process. Log a fixed message only.
    pool.on("error", () => {
      console.error("Database pool error");
    });
  }
  return drizzle(pool);
}
