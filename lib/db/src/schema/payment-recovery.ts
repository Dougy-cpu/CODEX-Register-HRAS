import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { bookingsTable } from "./bookings";

export const paymentAttemptStatusEnum = pgEnum("hras_payment_attempt_status", [
  "started",
  "provider_pending",
  "succeeded",
  "failed",
  "uncertain",
  "reconciliation_required",
]);
export const stripeWebhookProcessingStatusEnum = pgEnum("hras_stripe_webhook_status", [
  "processing",
  "processed",
  "retryable",
  "reconciliation_required",
]);

export const paymentAttemptsTable = pgTable(
  "hras_payment_attempts",
  {
    id: serial("id").primaryKey(),
    bookingId: integer("booking_id")
      .notNull()
      .references(() => bookingsTable.id, { onDelete: "restrict" }),
    eventKey: text("event_key").notNull(),
    operation: text("operation").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    status: paymentAttemptStatusEnum("status").notNull().default("started"),
    providerObjectId: text("provider_object_id"),
    result: jsonb("result").$type<Record<string, unknown> | null>(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => ({
    bookingIdx: index("hras_payment_attempts_booking_idx").on(table.bookingId),
    providerObjectIdx: index("hras_payment_attempts_provider_object_idx").on(
      table.providerObjectId,
    ),
    idempotencyUnique: uniqueIndex("hras_payment_attempts_idempotency_uniq").on(
      table.idempotencyKey,
    ),
  }),
);

export const stripeWebhookEventsTable = pgTable(
  "hras_stripe_webhook_events",
  {
    stripeEventId: text("stripe_event_id").primaryKey(),
    eventType: text("event_type").notNull(),
    bookingId: integer("booking_id").references(() => bookingsTable.id, { onDelete: "set null" }),
    eventKey: text("event_key"),
    status: stripeWebhookProcessingStatusEnum("status").notNull().default("processing"),
    attemptCount: integer("attempt_count").notNull().default(1),
    lastError: text("last_error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => ({
    bookingIdx: index("hras_stripe_webhook_events_booking_idx").on(table.bookingId),
    statusIdx: index("hras_stripe_webhook_events_status_idx").on(table.status),
  }),
);

export type PaymentAttempt = typeof paymentAttemptsTable.$inferSelect;
export type StripeWebhookEventRecord = typeof stripeWebhookEventsTable.$inferSelect;
