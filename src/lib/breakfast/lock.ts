import { sql } from "drizzle-orm";
import type { Db } from "@/lib/auth/deps";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Any fixed number: joining, confirming and leaving take this one lock, so they run one after another. */
const LOCK = 505;

/** Call it before anything is read, so that the transaction sees what the one before it saved. */
export const takeLock = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(${LOCK})`);
