import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import {
  db,
  sponsorAssetsTable,
  sponsorContactsTable,
  sponsorMembersTable,
  sponsorPackagePassesTable,
  sponsorPackageSessionsTable,
  sponsorPackagesTable,
  sponsorPassEntitlementsTable,
  sponsorPassRequestsTable,
  sponsorPresentersTable,
  sponsorSessionEntitlementsTable,
  sponsorSessionsTable,
  sponsorStaffTable,
  sponsorTasksTable,
  sponsorsTable,
} from "@workspace/db";
import type { SponsorSession } from "../middleware/sponsor-auth";

export async function loadSponsorPackage(packageId: number) {
  const [pkg] = await db
    .select()
    .from(sponsorPackagesTable)
    .where(eq(sponsorPackagesTable.id, packageId));
  if (!pkg) return null;
  const [passes, sessions] = await Promise.all([
    db
      .select()
      .from(sponsorPackagePassesTable)
      .where(eq(sponsorPackagePassesTable.packageId, packageId))
      .orderBy(asc(sponsorPackagePassesTable.id)),
    db
      .select()
      .from(sponsorPackageSessionsTable)
      .where(eq(sponsorPackageSessionsTable.packageId, packageId))
      .orderBy(asc(sponsorPackageSessionsTable.id)),
  ]);
  return {
    id: pkg.id,
    name: pkg.name,
    description: pkg.description,
    isActive: pkg.isActive,
    passEntitlements: passes.map(({ passLabel, quantity }) => ({ passLabel, quantity })),
    sessionEntitlements: sessions.map(({ sessionType, quantity }) => ({ sessionType, quantity })),
  };
}

export function formatSponsorAsset(
  asset: typeof sponsorAssetsTable.$inferSelect,
  sponsorCompany?: string | null,
) {
  return {
    id: asset.id,
    sponsorId: asset.sponsorId,
    ...(sponsorCompany !== undefined ? { sponsorCompany } : {}),
    sessionId: asset.sessionId,
    filename: asset.filename,
    contentType: asset.contentType,
    sizeBytes: asset.sizeBytes,
    category: asset.category,
    status: asset.status,
    reviewNote: asset.reviewNote,
    version: asset.version,
    createdAt: asset.createdAt.toISOString(),
  };
}

export async function loadAdminSponsor(sponsorId: number) {
  const [sponsor] = await db.select().from(sponsorsTable).where(eq(sponsorsTable.id, sponsorId));
  if (!sponsor) return null;
  const [pkg, contacts, entitlements, sessionEntitlements, staff, requests, sessions] =
    await Promise.all([
      sponsor.packageId ? loadSponsorPackage(sponsor.packageId) : Promise.resolve(null),
      db
        .select()
        .from(sponsorContactsTable)
        .where(eq(sponsorContactsTable.sponsorId, sponsorId))
        .orderBy(asc(sponsorContactsTable.id)),
      db
        .select()
        .from(sponsorPassEntitlementsTable)
        .where(eq(sponsorPassEntitlementsTable.sponsorId, sponsorId))
        .orderBy(asc(sponsorPassEntitlementsTable.id)),
      db
        .select()
        .from(sponsorSessionEntitlementsTable)
        .where(eq(sponsorSessionEntitlementsTable.sponsorId, sponsorId))
        .orderBy(asc(sponsorSessionEntitlementsTable.id)),
      db
        .select()
        .from(sponsorStaffTable)
        .where(eq(sponsorStaffTable.sponsorId, sponsorId))
        .orderBy(asc(sponsorStaffTable.id)),
      db
        .select()
        .from(sponsorPassRequestsTable)
        .where(eq(sponsorPassRequestsTable.sponsorId, sponsorId))
        .orderBy(asc(sponsorPassRequestsTable.createdAt)),
      db
        .select()
        .from(sponsorSessionsTable)
        .where(eq(sponsorSessionsTable.sponsorId, sponsorId))
        .orderBy(asc(sponsorSessionsTable.id)),
    ]);

  const staffCounts = entitlements.length
    ? await db
        .select({
          entitlementId: sponsorStaffTable.entitlementId,
          assigned: sql<number>`count(*)::int`,
        })
        .from(sponsorStaffTable)
        .where(
          and(
            eq(sponsorStaffTable.sponsorId, sponsorId),
            ne(sponsorStaffTable.status, "cancelled"),
          ),
        )
        .groupBy(sponsorStaffTable.entitlementId)
    : [];
  const assignedByEntitlement = new Map(
    staffCounts.map((row) => [row.entitlementId, Number(row.assigned)]),
  );
  const passLabels = new Map(entitlements.map((entitlement) => [entitlement.id, entitlement.passLabel]));
  const sessionCounts = sessions.reduce((counts, session) => {
    if (session.status !== "draft" || session.title.trim()) {
      counts.set(session.entitlementId, (counts.get(session.entitlementId) ?? 0) + 1);
    }
    return counts;
  }, new Map<number, number>());
  const presenterRows = sessions.length
    ? await db
        .select()
        .from(sponsorPresentersTable)
        .where(
          sql`${sponsorPresentersTable.sessionId} = ANY(${sessions.map((session) => session.id)})`,
        )
        .orderBy(asc(sponsorPresentersTable.id))
    : [];
  const presentersBySession = new Map<number, typeof presenterRows>();
  for (const presenter of presenterRows) {
    const items = presentersBySession.get(presenter.sessionId) ?? [];
    items.push(presenter);
    presentersBySession.set(presenter.sessionId, items);
  }

  return {
    id: sponsor.id,
    company: sponsor.company,
    status: sponsor.status,
    packageId: sponsor.packageId,
    packageName: pkg?.name ?? null,
    contacts: contacts.map((contact) => ({
      id: contact.id,
      role: contact.role,
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      jobTitle: contact.jobTitle,
    })),
    passEntitlements: entitlements.map((entitlement) => {
      const assigned = assignedByEntitlement.get(entitlement.id) ?? 0;
      return {
        passLabel: entitlement.passLabel,
        quantity: entitlement.quantity,
        assigned,
        available: Math.max(0, entitlement.quantity - assigned),
      };
    }),
    sessionEntitlements: sessionEntitlements.map((entitlement) => {
      const assigned = sessionCounts.get(entitlement.id) ?? 0;
      return {
        sessionType: entitlement.sessionType,
        quantity: entitlement.quantity,
        assigned,
        available: Math.max(0, entitlement.quantity - assigned),
      };
    }),
    staff: staff.map((person) => ({
      id: person.id,
      entitlementId: person.entitlementId,
      passLabel: passLabels.get(person.entitlementId) ?? "Unknown pass",
      firstName: person.firstName,
      lastName: person.lastName,
      email: person.email,
      company: person.company,
      jobTitle: person.jobTitle,
      dietaryRequirements: person.dietaryRequirements,
      status: person.status,
    })),
    passRequests: requests.map((request) => ({
      id: request.id,
      passLabel: request.passLabel,
      quantity: request.quantity,
      reason: request.reason,
      status: request.status,
      decisionNote: request.decisionNote,
      createdAt: request.createdAt.toISOString(),
    })),
    sessions: sessions.map((session) => ({
      id: session.id,
      entitlementId: session.entitlementId,
      title: session.title,
      sessionType: session.sessionType,
      format: session.format,
      description: session.description,
      status: session.status,
      deadline: session.deadline?.toISOString() ?? null,
      reviewNote: session.reviewNote,
      presenters: (presentersBySession.get(session.id) ?? []).map((presenter) => ({
        id: presenter.id,
        name: presenter.name,
        email: presenter.email,
        jobTitle: presenter.jobTitle,
        biography: presenter.biography,
      })),
    })),
    shareLeadsWithTeam: sponsor.shareLeadsWithTeam,
  };
}

export async function loadSponsorWorkspace(session: SponsorSession) {
  const [sponsor, assets, tasks, member] = await Promise.all([
    db.select().from(sponsorsTable).where(eq(sponsorsTable.id, session.sponsorId)),
    db
      .select()
      .from(sponsorAssetsTable)
      .where(eq(sponsorAssetsTable.sponsorId, session.sponsorId))
      .orderBy(asc(sponsorAssetsTable.createdAt)),
    db
      .select()
      .from(sponsorTasksTable)
      .where(eq(sponsorTasksTable.sponsorId, session.sponsorId))
      .orderBy(asc(sponsorTasksTable.id)),
    db
      .select()
      .from(sponsorMembersTable)
      .where(
        and(
          eq(sponsorMembersTable.id, session.memberId),
          eq(sponsorMembersTable.sponsorId, session.sponsorId),
        ),
      ),
  ]);
  const base = await loadAdminSponsor(session.sponsorId);
  if (!sponsor[0] || !base || !member[0]) return null;
  return {
    sponsor: {
      id: sponsor[0].id,
      company: sponsor[0].company,
      packageName: base.packageName,
      shareLeadsWithTeam: sponsor[0].shareLeadsWithTeam,
    },
    member: {
      id: member[0].id,
      sponsorId: member[0].sponsorId,
      role: member[0].role,
      name: member[0].name,
      email: member[0].email,
      scannerCredit: member[0].scannerCredit,
      csrfToken: session.csrfToken,
    },
    contacts: base.contacts,
    passEntitlements: base.passEntitlements,
    sessionEntitlements: base.sessionEntitlements,
    staff: base.staff,
    passRequests: base.passRequests,
    sessions: base.sessions,
    assets: assets.map((asset) => formatSponsorAsset(asset)),
    tasks: tasks.map((task) => ({
      id: task.id,
      label: task.label,
      dueAt: task.dueAt?.toISOString() ?? null,
      status: task.status,
    })),
  };
}
