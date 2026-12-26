import { bigint, pgTable, smallint, text, timestamp } from "drizzle-orm/pg-core";

/** One row per funnel step (spec 13). No free-text column on purpose: no personal data. */
export const events = pgTable("events", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  userId: text("user_id"),
  breakfastId: text("breakfast_id"),
  rating: smallint("rating"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
});
