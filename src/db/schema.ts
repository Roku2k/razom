import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** One row per funnel step (spec 13). No free-text column on purpose: no personal data. */
export const events = pgTable("events", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  userId: text("user_id"),
  breakfastId: text("breakfast_id"),
  rating: smallint("rating"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Accounts (spec 01, section 7). The profile spec adds the other fields. */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    signInMethod: text("sign_in_method").notNull(),
    phone: text("phone").unique(),
    email: text("email"),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_email_unique")
      .on(t.email)
      .where(sql`${t.signInMethod} = 'email'`),
    check("users_sign_in_method_check", sql`${t.signInMethod} in ('telegram', 'email')`),
    check(
      "users_address_check",
      sql`(${t.signInMethod} = 'telegram' and ${t.phone} is not null)
        or (${t.signInMethod} = 'email' and ${t.phone} is null and ${t.email} is not null)`,
    ),
  ],
);

/** Sign-in codes (spec 01, section 7). The code itself is never stored, only a hash. */
export const signInCodes = pgTable(
  "sign_in_codes",
  {
    id: uuid("id").primaryKey(),
    method: text("method").notNull(),
    address: text("address").notNull(),
    codeHash: text("code_hash").notNull(),
    ipHash: text("ip_hash"),
    status: text("status").notNull(),
    wrongAttempts: smallint("wrong_attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [
    index("sign_in_codes_address_idx").on(t.method, t.address, t.createdAt),
    index("sign_in_codes_ip_idx").on(t.ipHash, t.createdAt),
    check("sign_in_codes_method_check", sql`${t.method} in ('telegram', 'email')`),
    check("sign_in_codes_status_check", sql`${t.status} in ('sending', 'sent', 'failed')`),
  ],
);

/** Sessions (spec 01, section 7). Only the SHA-256 hash of the token is stored. */
export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
