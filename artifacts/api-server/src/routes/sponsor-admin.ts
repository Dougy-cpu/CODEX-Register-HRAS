import { Router, type IRouter } from "express";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import {
  db,
  sponsorAssetsTable,
  sponsorContactsTable,
  sponsorPackagePassesTable,
  sponsorPackageSessionsTable,
  sponsorPackagesTable,
  sponsorPassEntitlementsTable,
  sponsorPassRequestsTable,
  sponsorScannerDevicesTable,
  sponsorTasksTable,
  sponsorsTable,
} from "@workspace/db";
import { adminAuth } from "../middleware/admin-auth";
import { issueSponsorInvite, SponsorInviteError } from "../lib/sponsor-invites";
import { formatSponsorAsset, loadAdminSponsor, loadSponsorPackage } from "../lib/sponsor-service";
import { getSponsorObjectStorage } from "../lib/sponsor-storage";

const router: IRouter = Router();

function parseId(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function mapInviteError(error: unknown, res: import("express").Response): void {
  if (error instanceof SponsorInviteError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  throw error;
}

async function packageResponse(packageId: number) {
  return loadSponsorPackage(packageId);
}

router.get("/admin/sponsor-packages", adminAuth, async (_req, res): Promise<void> => {
  const packages = await db
    .select()
    .from(sponsorPackagesTable)
    .orderBy(asc(sponsorPackagesTable.name));
  const output = await Promise.all(packages.map((pkg) => packageResponse(pkg.id)));
  res.json(output.filter((pkg) => pkg !== null));
});

router.post("/admin/sponsor-packages", adminAuth, async (req, res): Promise<void> => {
  const { name, description, isActive, passEntitlements, sessionEntitlements } = req.body ?? {};
  if (
    typeof name !== "string" ||
    !name.trim() ||
    !Array.isArray(passEntitlements) ||
    !Array.isArray(sessionEntitlements)
  ) {
    res.status(400).json({ error: "Package name and entitlement lists are required." });
    return;
  }
  const created = await db.transaction(async (tx) => {
    const [pkg] = await tx
      .insert(sponsorPackagesTable)
      .values({
        name: name.trim(),
        description: typeof description === "string" ? description.trim() || null : null,
        isActive: isActive !== false,
      })
      .returning();
    if (passEntitlements.length) {
      await tx.insert(sponsorPackagePassesTable).values(
        passEntitlements.map((item: { passLabel: string; quantity: number }) => ({
          packageId: pkg.id,
          passLabel: item.passLabel.trim(),
          quantity: Math.max(0, Math.floor(item.quantity)),
        })),
      );
    }
    if (sessionEntitlements.length) {
      await tx.insert(sponsorPackageSessionsTable).values(
        sessionEntitlements.map((item: { sessionType: string; quantity: number }) => ({
          packageId: pkg.id,
          sessionType: item.sessionType.trim(),
          quantity: Math.max(0, Math.floor(item.quantity)),
        })),
      );
    }
    return pkg;
  });
  const result = await packageResponse(created.id);
  res.status(201).json(result);
});

router.patch("/admin/sponsor-packages/:packageId", adminAuth, async (req, res): Promise<void> => {
  const packageId = parseId(req.params.packageId);
  if (!packageId) {
    res.status(400).json({ error: "Invalid package ID." });
    return;
  }
  const { name, description, isActive, passEntitlements, sessionEntitlements } = req.body ?? {};
  if (
    typeof name !== "string" ||
    !name.trim() ||
    !Array.isArray(passEntitlements) ||
    !Array.isArray(sessionEntitlements)
  ) {
    res.status(400).json({ error: "Package name and entitlement lists are required." });
    return;
  }
  const updated = await db.transaction(async (tx) => {
    const [pkg] = await tx
      .update(sponsorPackagesTable)
      .set({
        name: name.trim(),
        description: typeof description === "string" ? description.trim() || null : null,
        isActive: isActive !== false,
        updatedAt: new Date(),
      })
      .where(eq(sponsorPackagesTable.id, packageId))
      .returning();
    if (!pkg) return null;
    await tx.delete(sponsorPackagePassesTable).where(eq(sponsorPackagePassesTable.packageId, packageId));
    await tx
      .delete(sponsorPackageSessionsTable)
      .where(eq(sponsorPackageSessionsTable.packageId, packageId));
    if (passEntitlements.length) {
      await tx.insert(sponsorPackagePassesTable).values(
        passEntitlements.map((item: { passLabel: string; quantity: number }) => ({
          packageId,
          passLabel: item.passLabel.trim(),
          quantity: Math.max(0, Math.floor(item.quantity)),
        })),
      );
    }
    if (sessionEntitlements.length) {
      await tx.insert(sponsorPackageSessionsTable).values(
        sessionEntitlements.map((item: { sessionType: string; quantity: number }) => ({
          packageId,
          sessionType: item.sessionType.trim(),
          quantity: Math.max(0, Math.floor(item.quantity)),
        })),
      );
    }
    return pkg;
  });
  if (!updated) {
    res.status(404).json({ error: "Sponsor package not found." });
    return;
  }
  res.json(await packageResponse(packageId));
});

router.get("/admin/sponsors", adminAuth, async (_req, res): Promise<void> => {
  const sponsors = await db.select({ id: sponsorsTable.id }).from(sponsorsTable).orderBy(asc(sponsorsTable.company));
  const output = await Promise.all(sponsors.map(({ id }) => loadAdminSponsor(id)));
  res.json(output.filter((sponsor) => sponsor !== null));
});

router.post("/admin/sponsors", adminAuth, async (req, res): Promise<void> => {
  const { company, packageId, status, contacts } = req.body ?? {};
  const parsedPackageId = Number(packageId);
  if (
    typeof company !== "string" ||
    !company.trim() ||
    !Number.isSafeInteger(parsedPackageId) ||
    parsedPackageId < 1 ||
    !Array.isArray(contacts)
  ) {
    res.status(400).json({ error: "Company, package, and contact information are required." });
    return;
  }
  const pkg = await loadSponsorPackage(parsedPackageId);
  if (!pkg || !pkg.isActive) {
    res.status(400).json({ error: "Choose an active HRAS sponsor package." });
    return;
  }
  const created = await db.transaction(async (tx) => {
    const [sponsor] = await tx
      .insert(sponsorsTable)
      .values({
        company: company.trim(),
        packageId: parsedPackageId,
        status: status === "active" ? "active" : "draft",
      })
      .returning();
    if (contacts.length) {
      await tx.insert(sponsorContactsTable).values(
        contacts.map(
          (contact: {
            role: "primary" | "onsite" | "billing" | "other";
            name: string;
            email: string;
            phone?: string | null;
            jobTitle?: string | null;
          }) => ({
            sponsorId: sponsor.id,
            role: contact.role,
            name: contact.name.trim(),
            email: contact.email.trim().toLowerCase(),
            phone: contact.phone?.trim() || null,
            jobTitle: contact.jobTitle?.trim() || null,
          }),
        ),
      );
    }
    if (pkg.passEntitlements.length) {
      await tx.insert(sponsorPassEntitlementsTable).values(
        pkg.passEntitlements.map((item) => ({
          sponsorId: sponsor.id,
          passLabel: item.passLabel,
          quantity: item.quantity,
          packageQuantity: item.quantity,
        })),
      );
    }
    if (pkg.sessionEntitlements.length) {
      await tx.insert(sponsorSessionEntitlementsTable).values(
        pkg.sessionEntitlements.map((item) => ({
          sponsorId: sponsor.id,
          sessionType: item.sessionType,
          quantity: item.quantity,
        })),
      );
    }
    return sponsor;
  });
  res.status(201).json(await loadAdminSponsor(created.id));
});

router.patch("/admin/sponsors/:sponsorId", adminAuth, async (req, res): Promise<void> => {
  const sponsorId = parseId(req.params.sponsorId);
  if (!sponsorId) {
    res.status(400).json({ error: "Invalid sponsor ID." });
    return;
  }
  const { status, shareLeadsWithTeam } = req.body ?? {};
  const validStatuses = ["draft", "active", "paused", "archived"];
  if (status !== undefined && !validStatuses.includes(status)) {
    res.status(400).json({ error: "Invalid sponsor status." });
    return;
  }
  const updates: Partial<typeof sponsorsTable.$inferInsert> = { updatedAt: new Date() };
  if (status !== undefined) updates.status = status;
  if (shareLeadsWithTeam !== undefined) updates.shareLeadsWithTeam = Boolean(shareLeadsWithTeam);
  const [current] = await db.select().from(sponsorsTable).where(eq(sponsorsTable.id, sponsorId));
  if (!current) {
    res.status(404).json({ error: "Sponsor not found." });
    return;
  }
  if (status !== undefined && status !== current.status) {
    updates.accessVersion = current.accessVersion + 1;
  }
  const [updated] = await db
    .update(sponsorsTable)
    .set(updates)
    .where(eq(sponsorsTable.id, sponsorId))
    .returning();
  if (updated.accessVersion !== current.accessVersion) {
    await db
      .update(sponsorScannerDevicesTable)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(sponsorScannerDevicesTable.sponsorId, sponsorId),
          isNull(sponsorScannerDevicesTable.revokedAt),
        ),
      );
  }
  res.json(await loadAdminSponsor(sponsorId));
});

router.post(
  "/admin/sponsors/:sponsorId/invites",
  adminAuth,
  async (req, res): Promise<void> => {
    const sponsorId = parseId(req.params.sponsorId);
    if (!sponsorId) {
      res.status(400).json({ error: "Invalid sponsor ID." });
      return;
    }
    const { name, email, role, scannerCredit } = req.body ?? {};
    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      (role !== "coordinator" && role !== "rep")
    ) {
      res.status(400).json({ error: "Name, email, and role are required." });
      return;
    }
    try {
      res.status(201).json(
        await issueSponsorInvite({
          sponsorId,
          name,
          email,
          role,
          scannerCredit: Number.isFinite(Number(scannerCredit)) ? Number(scannerCredit) : 0,
        }),
      );
    } catch (error) {
      if (error instanceof SponsorInviteError) {
        mapInviteError(error, res);
        return;
      }
      throw error;
    }
  },
);

router.post("/admin/sponsors/:sponsorId/tasks", adminAuth, async (req, res): Promise<void> => {
  const sponsorId = parseId(req.params.sponsorId);
  const { taskKey, label, dueAt } = req.body ?? {};
  if (!sponsorId || typeof taskKey !== "string" || typeof label !== "string") {
    res.status(400).json({ error: "Sponsor, task key, and label are required." });
    return;
  }
  const [sponsor] = await db.select().from(sponsorsTable).where(eq(sponsorsTable.id, sponsorId));
  if (!sponsor) {
    res.status(404).json({ error: "Sponsor not found." });
    return;
  }
  const [task] = await db
    .insert(sponsorTasksTable)
    .values({
      sponsorId,
      taskKey: taskKey.trim(),
      label: label.trim(),
      dueAt: dueAt ? new Date(dueAt) : null,
    })
    .onConflictDoUpdate({
      target: [sponsorTasksTable.sponsorId, sponsorTasksTable.taskKey],
      set: { label: label.trim(), dueAt: dueAt ? new Date(dueAt) : null, updatedAt: new Date() },
    })
    .returning();
  res.status(201).json(task);
});

router.patch(
  "/admin/sponsors/:sponsorId/pass-requests/:requestId",
  adminAuth,
  async (req, res): Promise<void> => {
    const sponsorId = parseId(req.params.sponsorId);
    const requestId = parseId(req.params.requestId);
    const { decision, decisionNote } = req.body ?? {};
    if (
      !sponsorId ||
      !requestId ||
      (decision !== "approved" && decision !== "declined") ||
      (decisionNote !== undefined && decisionNote !== null && typeof decisionNote !== "string")
    ) {
      res.status(400).json({ error: "A valid request decision is required." });
      return;
    }
    const request = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM hras_sponsor_pass_requests WHERE id = ${requestId} AND sponsor_id = ${sponsorId} FOR UPDATE`,
      );
      const [existing] = await tx
        .select()
        .from(sponsorPassRequestsTable)
        .where(
          and(
            eq(sponsorPassRequestsTable.id, requestId),
            eq(sponsorPassRequestsTable.sponsorId, sponsorId),
          ),
        );
      if (!existing) return { kind: "missing" as const };
      if (existing.status !== "pending") return { kind: "decided" as const };
      if (decision === "approved") {
        const [entitlement] = await tx
          .select()
          .from(sponsorPassEntitlementsTable)
          .where(
            and(
              eq(sponsorPassEntitlementsTable.sponsorId, sponsorId),
              eq(sponsorPassEntitlementsTable.passLabel, existing.passLabel),
            ),
          );
        if (!entitlement) return { kind: "entitlement" as const };
        await tx
          .update(sponsorPassEntitlementsTable)
          .set({
            quantity: entitlement.quantity + existing.quantity,
            updatedAt: new Date(),
          })
          .where(eq(sponsorPassEntitlementsTable.id, entitlement.id));
      }
      const [updated] = await tx
        .update(sponsorPassRequestsTable)
        .set({
          status: decision,
          decisionNote: typeof decisionNote === "string" ? decisionNote.trim() || null : null,
          decidedAt: new Date(),
        })
        .where(
          and(
            eq(sponsorPassRequestsTable.id, requestId),
            eq(sponsorPassRequestsTable.sponsorId, sponsorId),
            eq(sponsorPassRequestsTable.status, "pending"),
          ),
        )
        .returning();
      return updated ? { kind: "updated" as const, value: updated } : { kind: "decided" as const };
    });
    if (request.kind === "missing") {
      res.status(404).json({ error: "Pass request not found." });
      return;
    }
    if (request.kind === "decided") {
      res.status(409).json({ error: "This pass request has already been decided." });
      return;
    }
    if (request.kind === "entitlement") {
      res.status(409).json({ error: "The sponsor no longer has this pass entitlement." });
      return;
    }
    res.json({
      id: request.value.id,
      passLabel: request.value.passLabel,
      quantity: request.value.quantity,
      reason: request.value.reason,
      status: request.value.status,
      decisionNote: request.value.decisionNote,
      createdAt: request.value.createdAt.toISOString(),
    });
  },
);

router.get("/admin/sponsor-assets", adminAuth, async (_req, res): Promise<void> => {
  const rows = await db
    .select({ asset: sponsorAssetsTable, company: sponsorsTable.company })
    .from(sponsorAssetsTable)
    .innerJoin(sponsorsTable, eq(sponsorsTable.id, sponsorAssetsTable.sponsorId))
    .orderBy(asc(sponsorAssetsTable.createdAt));
  res.json(rows.map(({ asset, company }) => formatSponsorAsset(asset, company)));
});

router.patch(
  "/admin/sponsors/:sponsorId/assets/:assetId/review",
  adminAuth,
  async (req, res): Promise<void> => {
    const sponsorId = parseId(req.params.sponsorId);
    const assetId = Array.isArray(req.params.assetId) ? req.params.assetId[0] : req.params.assetId;
    const { status, reviewNote } = req.body ?? {};
    if (
      !sponsorId ||
      !assetId ||
      !["approved", "changes_requested", "rejected"].includes(status) ||
      (reviewNote !== undefined && reviewNote !== null && typeof reviewNote !== "string")
    ) {
      res.status(400).json({ error: "Asset review status is invalid." });
      return;
    }
    const [asset] = await db
      .update(sponsorAssetsTable)
      .set({
        status,
        reviewNote: typeof reviewNote === "string" ? reviewNote.trim() || null : null,
        updatedAt: new Date(),
      })
      .where(
        and(eq(sponsorAssetsTable.id, assetId), eq(sponsorAssetsTable.sponsorId, sponsorId)),
      )
      .returning();
    if (!asset) {
      res.status(404).json({ error: "Sponsor asset not found." });
      return;
    }
    res.json(formatSponsorAsset(asset));
  },
);

async function streamAsset(
  objectKey: string,
  filename: string,
  contentType: string,
  res: import("express").Response,
) {
  const safeFilename = filename.replace(/[\r\n"\\]/g, "_").slice(0, 180) || "sponsor-file";
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  const stream = getSponsorObjectStorage().stream(objectKey);
  stream.on("error", () => {
    if (!res.headersSent) res.status(404).json({ error: "Sponsor file is unavailable." });
    else res.destroy();
  });
  stream.pipe(res);
}

router.get(
  "/admin/sponsors/:sponsorId/assets/:assetId/download",
  adminAuth,
  async (req, res): Promise<void> => {
    const sponsorId = parseId(req.params.sponsorId);
    const assetId = Array.isArray(req.params.assetId) ? req.params.assetId[0] : req.params.assetId;
    if (!sponsorId || !assetId) {
      res.status(400).json({ error: "Invalid asset location." });
      return;
    }
    const [asset] = await db
      .select()
      .from(sponsorAssetsTable)
      .where(and(eq(sponsorAssetsTable.id, assetId), eq(sponsorAssetsTable.sponsorId, sponsorId)));
    if (!asset) {
      res.status(404).json({ error: "Sponsor asset not found." });
      return;
    }
    await streamAsset(asset.objectKey, asset.filename, asset.contentType, res);
  },
);

export default router;
