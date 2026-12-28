import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  customType,
  date,
  index,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (value) => Buffer.from(value),
});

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
    // Profile (spec 02, section 8).
    firstName: text("first_name"),
    birthDate: date("birth_date", { mode: "string" }),
    gender: text("gender"),
    interests: text("interests").array().notNull().default(sql`'{}'::text[]`),
    jobLine: text("job_line"),
    icebreakers: jsonb("icebreakers")
      .$type<{ questionId: string; answer: string }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    language: text("language").notNull().default("uk"),
    profileCompletedAt: timestamp("profile_completed_at", { withTimezone: true }),
  },
  (t) => [
    check("users_gender_check", sql`${t.gender} in ('female', 'male')`),
    check("users_language_check", sql`${t.language} in ('uk', 'en')`),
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

/** One small JPEG per user (spec 02, section 8). The sign-in check must never read `data`. */
export const photos = pgTable("photos", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Breakfasts (spec 05, section 7). Later specs add the venue and other columns. */
export const breakfasts = pgTable(
  "breakfasts",
  {
    id: uuid("id").primaryKey(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("forming"),
    cancelReason: text("cancel_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "breakfasts_status_check",
      sql`${t.status} in ('forming', 'scheduled', 'confirmed', 'in_progress', 'held', 'not_held', 'cancelled')`,
    ),
    check(
      "breakfasts_cancel_reason_check",
      sql`${t.cancelReason} in ('NOT_ENOUGH_JOINED', 'NOT_ENOUGH_CONFIRMED', 'NO_WOMEN')`,
    ),
  ],
);

/** Who is in which breakfast (spec 05, section 7). The ID is the `memberId` of the API. */
export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey(),
    breakfastId: uuid("breakfast_id")
      .notNull()
      .references(() => breakfasts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("joined"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    // Both stay after leaving: together they show a late leave (spec 06, section 4.2).
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("memberships_breakfast_user_unique").on(t.breakfastId, t.userId),
    index("memberships_user_idx").on(t.userId),
    check(
      "memberships_status_check",
      sql`${t.status} in ('joined', 'confirmed', 'arrived', 'left', 'lost_spot', 'no_show')`,
    ),
  ],
);
