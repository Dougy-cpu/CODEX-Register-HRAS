import { index, integer, pgEnum, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { attendeesTable } from "./attendees";
import { sponsorsTable, sponsorMembersTable } from "./sponsors";

export const hrasScannerEventKindEnum = pgEnum("hras_scanner_event_kind", ["scan", "note"]);

export const attendeeBadgesTable = pgTable(
  "hras_attendee_badges",
  {
    id: serial("id").primaryKey(),
    attendeeId: integer("attendee_id")
      .notNull()
      .references(() => attendeesTable.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    badgeCode: text("badge_code").notNull().unique(),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    attendeeEventUnique: uniqueIndex("hras_attendee_badges_attendee_event_uniq").on(
      table.attendeeId,
      table.eventKey,
    ),
    eventIdx: index("hras_attendee_badges_event_idx").on(table.eventKey),
  }),
);

export const sponsorScannerDevicesTable = pgTable(
  "hras_sponsor_scanner_devices",
  {
    id: text("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    memberId: integer("member_id")
      .notNull()
      .references(() => sponsorMembersTable.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    accessVersion: integer("access_version").notNull().default(1),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_scanner_devices_sponsor_idx").on(table.sponsorId),
    memberUnique: uniqueIndex("hras_sponsor_scanner_devices_member_uniq").on(table.memberId),
  }),
);

export const sponsorLeadsTable = pgTable(
  "hras_sponsor_leads",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    attendeeId: integer("attendee_id")
      .notNull()
      .references(() => attendeesTable.id, { onDelete: "cascade" }),
    firstScannedByMemberId: integer("first_scanned_by_member_id")
      .notNull()
      .references(() => sponsorMembersTable.id, { onDelete: "restrict" }),
    firstScannedAt: timestamp("first_scanned_at", { withTimezone: true }).notNull(),
    lastScannedAt: timestamp("last_scanned_at", { withTimezone: true }).notNull(),
    scanCount: integer("scan_count").notNull().default(1),
  },
  (table) => ({
    sponsorAttendeeUnique: uniqueIndex("hras_sponsor_leads_sponsor_attendee_uniq").on(
      table.sponsorId,
      table.attendeeId,
    ),
    sponsorIdx: index("hras_sponsor_leads_sponsor_idx").on(table.sponsorId),
    repIdx: index("hras_sponsor_leads_first_rep_idx").on(table.firstScannedByMemberId),
  }),
);

export const sponsorLeadScanEventsTable = pgTable(
  "hras_sponsor_lead_scan_events",
  {
    id: text("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    memberId: integer("member_id")
      .notNull()
      .references(() => sponsorMembersTable.id, { onDelete: "restrict" }),
    attendeeId: integer("attendee_id")
      .notNull()
      .references(() => attendeesTable.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_lead_scan_events_sponsor_idx").on(table.sponsorId),
    memberIdx: index("hras_sponsor_lead_scan_events_member_idx").on(table.memberId),
    attendeeIdx: index("hras_sponsor_lead_scan_events_attendee_idx").on(table.attendeeId),
  }),
);

export const sponsorLeadNotesTable = pgTable(
  "hras_sponsor_lead_notes",
  {
    id: text("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    memberId: integer("member_id")
      .notNull()
      .references(() => sponsorMembersTable.id, { onDelete: "restrict" }),
    attendeeId: integer("attendee_id")
      .notNull()
      .references(() => attendeesTable.id, { onDelete: "cascade" }),
    note: text("note").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_lead_notes_sponsor_idx").on(table.sponsorId),
    memberIdx: index("hras_sponsor_lead_notes_member_idx").on(table.memberId),
    attendeeIdx: index("hras_sponsor_lead_notes_attendee_idx").on(table.attendeeId),
  }),
);

export type AttendeeBadge = typeof attendeeBadgesTable.$inferSelect;
export type SponsorLead = typeof sponsorLeadsTable.$inferSelect;
export type SponsorLeadScanEvent = typeof sponsorLeadScanEventsTable.$inferSelect;
export type SponsorLeadNote = typeof sponsorLeadNotesTable.$inferSelect;
