import { createInsertSchema } from "drizzle-zod";
import {
  boolean,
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
import { z } from "zod/v4";

export const hrasSponsorStatusEnum = pgEnum("hras_sponsor_status", [
  "draft",
  "active",
  "paused",
  "archived",
]);
export const hrasSponsorMemberRoleEnum = pgEnum("hras_sponsor_member_role", [
  "coordinator",
  "rep",
]);
export const hrasSponsorContactRoleEnum = pgEnum("hras_sponsor_contact_role", [
  "primary",
  "onsite",
  "billing",
  "other",
]);
export const hrasSponsorStaffStatusEnum = pgEnum("hras_sponsor_staff_status", [
  "awaiting_details",
  "confirmed",
  "cancelled",
]);
export const hrasSponsorRequestStatusEnum = pgEnum("hras_sponsor_request_status", [
  "pending",
  "approved",
  "declined",
]);
export const hrasSponsorSessionStatusEnum = pgEnum("hras_sponsor_session_status", [
  "draft",
  "submitted",
  "changes_requested",
  "approved",
]);
export const hrasSponsorAssetStatusEnum = pgEnum("hras_sponsor_asset_status", [
  "pending_review",
  "approved",
  "changes_requested",
  "rejected",
]);
export const hrasSponsorTaskStatusEnum = pgEnum("hras_sponsor_task_status", [
  "not_started",
  "in_progress",
  "complete",
  "overdue",
]);

export const sponsorPackagesTable = pgTable(
  "hras_sponsor_packages",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    assetRules: jsonb("asset_rules").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    nameUnique: uniqueIndex("hras_sponsor_packages_name_uniq").on(table.name),
  }),
);

export const sponsorPackagePassesTable = pgTable(
  "hras_sponsor_package_passes",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id")
      .notNull()
      .references(() => sponsorPackagesTable.id, { onDelete: "cascade" }),
    passLabel: text("pass_label").notNull(),
    quantity: integer("quantity").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    packageIdx: index("hras_sponsor_package_passes_package_idx").on(table.packageId),
    packagePassUnique: uniqueIndex("hras_sponsor_package_passes_label_uniq").on(
      table.packageId,
      table.passLabel,
    ),
  }),
);

export const sponsorPackageSessionsTable = pgTable(
  "hras_sponsor_package_sessions",
  {
    id: serial("id").primaryKey(),
    packageId: integer("package_id")
      .notNull()
      .references(() => sponsorPackagesTable.id, { onDelete: "cascade" }),
    sessionType: text("session_type").notNull(),
    quantity: integer("quantity").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    packageIdx: index("hras_sponsor_package_sessions_package_idx").on(table.packageId),
    packageTypeUnique: uniqueIndex("hras_sponsor_package_sessions_type_uniq").on(
      table.packageId,
      table.sessionType,
    ),
  }),
);

export const sponsorsTable = pgTable(
  "hras_sponsors",
  {
    id: serial("id").primaryKey(),
    company: text("company").notNull(),
    packageId: integer("package_id").references(() => sponsorPackagesTable.id, {
      onDelete: "set null",
    }),
    status: hrasSponsorStatusEnum("status").notNull().default("draft"),
    accessVersion: integer("access_version").notNull().default(1),
    shareLeadsWithTeam: boolean("share_leads_with_team").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    statusIdx: index("hras_sponsors_status_idx").on(table.status),
    companyIdx: index("hras_sponsors_company_idx").on(table.company),
  }),
);

export const sponsorContactsTable = pgTable(
  "hras_sponsor_contacts",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    role: hrasSponsorContactRoleEnum("role").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    jobTitle: text("job_title"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_contacts_sponsor_idx").on(table.sponsorId),
  }),
);

export const sponsorMembersTable = pgTable(
  "hras_sponsor_members",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    staffId: integer("staff_id"),
    role: hrasSponsorMemberRoleEnum("role").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    scannerCredit: integer("scanner_credit").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    accessVersion: integer("access_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_members_sponsor_idx").on(table.sponsorId),
    sponsorEmailUnique: uniqueIndex("hras_sponsor_members_email_uniq").on(
      table.sponsorId,
      table.email,
    ),
  }),
);

export const sponsorInvitesTable = pgTable(
  "hras_sponsor_invites",
  {
    id: text("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    memberId: integer("member_id")
      .notNull()
      .references(() => sponsorMembersTable.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_invites_sponsor_idx").on(table.sponsorId),
    memberIdx: index("hras_sponsor_invites_member_idx").on(table.memberId),
  }),
);

export const sponsorPassEntitlementsTable = pgTable(
  "hras_sponsor_pass_entitlements",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    passLabel: text("pass_label").notNull(),
    quantity: integer("quantity").notNull().default(0),
    packageQuantity: integer("package_quantity").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_pass_entitlements_sponsor_idx").on(table.sponsorId),
    sponsorPassUnique: uniqueIndex("hras_sponsor_pass_entitlements_uniq").on(
      table.sponsorId,
      table.passLabel,
    ),
  }),
);

export const sponsorStaffTable = pgTable(
  "hras_sponsor_staff",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    entitlementId: integer("entitlement_id")
      .notNull()
      .references(() => sponsorPassEntitlementsTable.id, { onDelete: "restrict" }),
    memberId: integer("member_id").references(() => sponsorMembersTable.id, {
      onDelete: "set null",
    }),
    firstName: text("first_name"),
    lastName: text("last_name"),
    email: text("email"),
    company: text("company"),
    jobTitle: text("job_title"),
    dietaryRequirements: text("dietary_requirements"),
    status: hrasSponsorStaffStatusEnum("status").notNull().default("awaiting_details"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_staff_sponsor_idx").on(table.sponsorId),
    entitlementIdx: index("hras_sponsor_staff_entitlement_idx").on(table.entitlementId),
    memberIdx: index("hras_sponsor_staff_member_idx").on(table.memberId),
  }),
);

export const sponsorPassRequestsTable = pgTable(
  "hras_sponsor_pass_requests",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    passLabel: text("pass_label").notNull(),
    quantity: integer("quantity").notNull(),
    reason: text("reason").notNull(),
    status: hrasSponsorRequestStatusEnum("status").notNull().default("pending"),
    decisionNote: text("decision_note"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_pass_requests_sponsor_idx").on(table.sponsorId),
    statusIdx: index("hras_sponsor_pass_requests_status_idx").on(table.status),
  }),
);

export const sponsorSessionEntitlementsTable = pgTable(
  "hras_sponsor_session_entitlements",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    sessionType: text("session_type").notNull(),
    quantity: integer("quantity").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_session_entitlements_sponsor_idx").on(table.sponsorId),
    sponsorTypeUnique: uniqueIndex("hras_sponsor_session_entitlements_uniq").on(
      table.sponsorId,
      table.sessionType,
    ),
  }),
);

export const sponsorSessionsTable = pgTable(
  "hras_sponsor_sessions",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    entitlementId: integer("entitlement_id")
      .notNull()
      .references(() => sponsorSessionEntitlementsTable.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    sessionType: text("session_type").notNull(),
    format: text("format"),
    description: text("description"),
    status: hrasSponsorSessionStatusEnum("status").notNull().default("draft"),
    deadline: timestamp("deadline", { withTimezone: true }),
    reviewNote: text("review_note"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_sessions_sponsor_idx").on(table.sponsorId),
    entitlementIdx: index("hras_sponsor_sessions_entitlement_idx").on(table.entitlementId),
    statusIdx: index("hras_sponsor_sessions_status_idx").on(table.status),
  }),
);

export const sponsorPresentersTable = pgTable(
  "hras_sponsor_presenters",
  {
    id: serial("id").primaryKey(),
    sessionId: integer("session_id")
      .notNull()
      .references(() => sponsorSessionsTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    jobTitle: text("job_title"),
    biography: text("biography"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sessionIdx: index("hras_sponsor_presenters_session_idx").on(table.sessionId),
  }),
);

export const sponsorAssetsTable = pgTable(
  "hras_sponsor_assets",
  {
    id: text("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    uploadedByMemberId: integer("uploaded_by_member_id").references(() => sponsorMembersTable.id, {
      onDelete: "set null",
    }),
    sessionId: integer("session_id").references(() => sponsorSessionsTable.id, {
      onDelete: "set null",
    }),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    objectKey: text("object_key").notNull().unique(),
    category: text("category").notNull(),
    status: hrasSponsorAssetStatusEnum("status").notNull().default("pending_review"),
    reviewNote: text("review_note"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_assets_sponsor_idx").on(table.sponsorId),
    sessionIdx: index("hras_sponsor_assets_session_idx").on(table.sessionId),
    statusIdx: index("hras_sponsor_assets_status_idx").on(table.status),
  }),
);

export const sponsorTasksTable = pgTable(
  "hras_sponsor_tasks",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    taskKey: text("task_key").notNull(),
    label: text("label").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    status: hrasSponsorTaskStatusEnum("status").notNull().default("not_started"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_tasks_sponsor_idx").on(table.sponsorId),
    taskUnique: uniqueIndex("hras_sponsor_tasks_key_uniq").on(table.sponsorId, table.taskKey),
  }),
);

export const sponsorActivityTable = pgTable(
  "hras_sponsor_activity",
  {
    id: serial("id").primaryKey(),
    sponsorId: integer("sponsor_id")
      .notNull()
      .references(() => sponsorsTable.id, { onDelete: "cascade" }),
    actorMemberId: integer("actor_member_id").references(() => sponsorMembersTable.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    sponsorIdx: index("hras_sponsor_activity_sponsor_idx").on(table.sponsorId),
    createdIdx: index("hras_sponsor_activity_created_idx").on(table.createdAt),
  }),
);

export const insertSponsorPackageSchema = createInsertSchema(sponsorPackagesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type SponsorPackage = typeof sponsorPackagesTable.$inferSelect;
export type Sponsor = typeof sponsorsTable.$inferSelect;
export type SponsorMember = typeof sponsorMembersTable.$inferSelect;
export type SponsorStaff = typeof sponsorStaffTable.$inferSelect;
export type SponsorPassRequest = typeof sponsorPassRequestsTable.$inferSelect;
export type SponsorSession = typeof sponsorSessionsTable.$inferSelect;
export type SponsorAsset = typeof sponsorAssetsTable.$inferSelect;
