import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { Router, type IRouter, type Request, type Response } from "express";
import multer from "multer";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import {
  db,
  sponsorAssetsTable,
  sponsorContactsTable,
  sponsorMembersTable,
  sponsorPassEntitlementsTable,
  sponsorPassRequestsTable,
  sponsorPresentersTable,
  sponsorScannerDevicesTable,
  sponsorSessionEntitlementsTable,
  sponsorSessionsTable,
  sponsorStaffTable,
  sponsorTasksTable,
  sponsorsTable,
} from "@workspace/db";
import {
  consumeSponsorInvite as redeemSponsorInvite,
  requireSponsorRole,
  revokeCurrentSponsorSession,
  sponsorAuth,
  type SponsorSession,
} from "../middleware/sponsor-auth";
import { SponsorInviteError, issueSponsorInvite } from "../lib/sponsor-invites";
import { formatSponsorAsset, loadSponsorWorkspace } from "../lib/sponsor-service";
import { getSponsorObjectStorage, sponsorObjectKey } from "../lib/sponsor-storage";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
});
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function parseId(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function sessionFor(res: Response): SponsorSession {
  return res.locals.sponsorSession as SponsorSession;
}

function safeFilename(filename: string): string {
  const base = path.basename(filename).replace(/[\r\n"\\]/g, "_").trim();
  return base.slice(0, 180) || "sponsor-file";
}

function fileIsSafe(file: Express.Multer.File, category: string): boolean {
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) return false;
  const extension = path.extname(file.originalname).toLowerCase();
  const bytes = file.buffer;
  if (IMAGE_TYPES.has(file.mimetype) && IMAGE_EXTENSIONS.has(extension)) {
    if (file.mimetype === "image/png") {
      return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    }
    if (file.mimetype === "image/jpeg") {
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    return (
      file.mimetype === "image/webp" &&
      bytes.length >= 12 &&
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP"
    );
  }
  if (extension === ".pdf" && file.mimetype === "application/pdf" && category !== "logo") {
    return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (
    extension === ".pptx" &&
    file.mimetype === "application/vnd.openxmlformats-officedocument.presentationml.presentation" &&
    category === "slides"
  ) {
    const directory = bytes.toString("latin1").toLowerCase();
    return (
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      directory.includes("[content_types].xml") &&
      directory.includes("ppt/") &&
      !directory.includes("vbaproject.bin")
    );
  }
  return false;
}

function sponsorIdFromError(error: unknown, res: Response): boolean {
  if (!(error instanceof SponsorInviteError)) return false;
  res.status(error.statusCode).json({ error: error.message });
  return true;
}

router.post("/sponsor/invites/consume", async (req, res): Promise<void> => {
  const token = req.body?.token;
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,100}$/.test(token)) {
    res.status(401).json({ error: "This sponsor invitation is invalid or expired." });
    return;
  }
  try {
    const member = await redeemSponsorInvite(token, req, res);
    if (!member) {
      res.status(401).json({ error: "This sponsor invitation is invalid or expired." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.json(member);
  } catch (error) {
    logger.error({ error }, "Sponsor invitation redemption failed");
    res.status(503).json({ error: "Sponsor sign-in is temporarily unavailable." });
  }
});

router.get(
  "/sponsor/workspace",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (_req, res): Promise<void> => {
    const workspace = await loadSponsorWorkspace(sessionFor(res));
    if (!workspace) {
      res.status(404).json({ error: "Sponsor workspace not found." });
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.json(workspace);
  },
);

router.delete(
  "/sponsor/session",
  sponsorAuth,
  async (req, res): Promise<void> => {
    await revokeCurrentSponsorSession(req, res);
    res.status(204).end();
  },
);

router.put(
  "/sponsor/contacts",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const session = sessionFor(res);
    const contacts = req.body?.contacts;
    if (!Array.isArray(contacts) || contacts.length < 1 || contacts.length > 10) {
      res.status(400).json({ error: "Enter at least one sponsor contact." });
      return;
    }
    const saved = await db.transaction(async (tx) => {
      const current = await tx
        .select()
        .from(sponsorContactsTable)
        .where(eq(sponsorContactsTable.sponsorId, session.sponsorId));
      for (const contact of contacts) {
        if (
          !contact ||
          typeof contact.name !== "string" ||
          typeof contact.email !== "string" ||
          !["primary", "onsite", "billing", "other"].includes(contact.role)
        ) {
          throw new Error("Invalid sponsor contact.");
        }
        const email = contact.email.trim().toLowerCase();
        const existing = current.find((item) => item.role === contact.role);
        const values = {
          name: contact.name.trim(),
          email,
          phone: typeof contact.phone === "string" ? contact.phone.trim() || null : null,
          jobTitle: typeof contact.jobTitle === "string" ? contact.jobTitle.trim() || null : null,
          updatedAt: new Date(),
        };
        if (existing) {
          await tx
            .update(sponsorContactsTable)
            .set(values)
            .where(
              and(
                eq(sponsorContactsTable.id, existing.id),
                eq(sponsorContactsTable.sponsorId, session.sponsorId),
              ),
            );
        } else {
          await tx.insert(sponsorContactsTable).values({
            sponsorId: session.sponsorId,
            role: contact.role,
            ...values,
          });
        }
      }
      return tx
        .select()
        .from(sponsorContactsTable)
        .where(eq(sponsorContactsTable.sponsorId, session.sponsorId))
        .orderBy(asc(sponsorContactsTable.id));
    });
    res.json(
      saved.map((contact) => ({
        id: contact.id,
        role: contact.role,
        name: contact.name,
        email: contact.email,
        phone: contact.phone,
        jobTitle: contact.jobTitle,
      })),
    );
  },
);

router.post(
  "/sponsor/invites",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const { name, email, role, scannerCredit } = req.body ?? {};
    if (role !== "rep" || typeof name !== "string" || typeof email !== "string") {
      res.status(400).json({ error: "Representative name, email, and scan credit are required." });
      return;
    }
    try {
      const invite = await issueSponsorInvite({
        sponsorId: sessionFor(res).sponsorId,
        name,
        email,
        role: "rep",
        scannerCredit: Number(scannerCredit),
      });
      res.status(201).json(invite);
    } catch (error) {
      if (sponsorIdFromError(error, res)) return;
      throw error;
    }
  },
);

async function assignStaff(
  sponsorId: number,
  input: {
    entitlementId: number;
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    company?: string | null;
    jobTitle?: string | null;
    dietaryRequirements?: string | null;
    status?: "awaiting_details" | "confirmed" | "cancelled";
  },
  staffId?: number,
) {
  return db.transaction(async (tx) => {
    if (staffId) {
      await tx.execute(
        sql`SELECT id FROM hras_sponsor_staff WHERE id = ${staffId} AND sponsor_id = ${sponsorId} FOR UPDATE`,
      );
    }
    await tx.execute(
      sql`SELECT id FROM hras_sponsor_pass_entitlements WHERE id = ${input.entitlementId} AND sponsor_id = ${sponsorId} FOR UPDATE`,
    );
    const [entitlement] = await tx
      .select()
      .from(sponsorPassEntitlementsTable)
      .where(
        and(
          eq(sponsorPassEntitlementsTable.id, input.entitlementId),
          eq(sponsorPassEntitlementsTable.sponsorId, sponsorId),
        ),
      );
    if (!entitlement) return { kind: "entitlement" as const };

    const [existing] = staffId
      ? await tx
          .select()
          .from(sponsorStaffTable)
          .where(
            and(eq(sponsorStaffTable.id, staffId), eq(sponsorStaffTable.sponsorId, sponsorId)),
          )
      : [];
    if (staffId && !existing) return { kind: "missing" as const };

    const isCancelled = input.status === "cancelled";
    const desiredStatus =
      input.status ??
      (input.firstName?.trim() && input.lastName?.trim() ? "confirmed" : "awaiting_details");
    if (desiredStatus === "confirmed" && (!input.firstName?.trim() || !input.lastName?.trim())) {
      return { kind: "details" as const };
    }
    const entitlementChanging = existing && existing.entitlementId !== entitlement.id;
    const consumesPlace = !isCancelled && (!existing || existing.status === "cancelled" || entitlementChanging);
    if (consumesPlace) {
      const [count] = await tx
        .select({ assigned: sql<number>`count(*)::int` })
        .from(sponsorStaffTable)
        .where(
          and(
            eq(sponsorStaffTable.sponsorId, sponsorId),
            eq(sponsorStaffTable.entitlementId, entitlement.id),
            ne(sponsorStaffTable.status, "cancelled"),
          ),
        );
      if (Number(count?.assigned ?? 0) >= entitlement.quantity) return { kind: "full" as const };
    }

    const now = new Date();
    const values = {
      entitlementId: entitlement.id,
      firstName: input.firstName?.trim() || null,
      lastName: input.lastName?.trim() || null,
      email: input.email?.trim().toLowerCase() || null,
      company: input.company?.trim() || null,
      jobTitle: input.jobTitle?.trim() || null,
      dietaryRequirements: input.dietaryRequirements?.trim() || null,
      status: desiredStatus,
      updatedAt: now,
    };
    const [saved] = existing
      ? await tx
          .update(sponsorStaffTable)
          .set(values)
          .where(eq(sponsorStaffTable.id, existing.id))
          .returning()
      : await tx
          .insert(sponsorStaffTable)
          .values({ sponsorId, ...values })
          .returning();
    if (existing?.memberId && isCancelled) {
      const [member] = await tx
        .update(sponsorMembersTable)
        .set({
          isActive: false,
          accessVersion: sql`${sponsorMembersTable.accessVersion} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(sponsorMembersTable.id, existing.memberId),
            eq(sponsorMembersTable.sponsorId, sponsorId),
          ),
        )
        .returning();
      if (member) {
        await tx
          .update(sponsorScannerDevicesTable)
          .set({ revokedAt: now })
          .where(
            and(
              eq(sponsorScannerDevicesTable.memberId, member.id),
              eq(sponsorScannerDevicesTable.sponsorId, sponsorId),
            ),
          );
      }
    } else if (
      existing?.memberId &&
      input.email?.trim().toLowerCase() &&
      input.email.trim().toLowerCase() !== existing.email?.trim().toLowerCase()
    ) {
      const [member] = await tx
        .update(sponsorMembersTable)
        .set({
          email: input.email.trim().toLowerCase(),
          accessVersion: sql`${sponsorMembersTable.accessVersion} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(sponsorMembersTable.id, existing.memberId),
            eq(sponsorMembersTable.sponsorId, sponsorId),
          ),
        )
        .returning();
      if (member) {
        await tx
          .update(sponsorScannerDevicesTable)
          .set({ revokedAt: now })
          .where(
            and(
              eq(sponsorScannerDevicesTable.memberId, member.id),
              eq(sponsorScannerDevicesTable.sponsorId, sponsorId),
            ),
          );
      }
    }
    return { kind: "saved" as const, staff: saved, passLabel: entitlement.passLabel };
  });
}

function formatStaff(
  staff: typeof sponsorStaffTable.$inferSelect,
  passLabel: string,
) {
  return {
    id: staff.id,
    entitlementId: staff.entitlementId,
    passLabel,
    firstName: staff.firstName,
    lastName: staff.lastName,
    email: staff.email,
    company: staff.company,
    jobTitle: staff.jobTitle,
    dietaryRequirements: staff.dietaryRequirements,
    status: staff.status,
  };
}

function sendStaffResult(
  result: Awaited<ReturnType<typeof assignStaff>>,
  res: Response,
  successStatus: number,
): void {
  if (result.kind === "entitlement") {
    res.status(404).json({ error: "This sponsor pass entitlement is not available." });
  } else if (result.kind === "missing") {
    res.status(404).json({ error: "Sponsor staff place not found." });
  } else if (result.kind === "details") {
    res.status(400).json({ error: "Enter first and last names before confirming a staff place." });
  } else if (result.kind === "full") {
    res.status(409).json({ error: "No matching staff place remains in this package." });
  } else {
    res.status(successStatus).json(formatStaff(result.staff, result.passLabel));
  }
}

router.post(
  "/sponsor/staff",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const input = req.body ?? {};
    if (!Number.isSafeInteger(Number(input.entitlementId)) || Number(input.entitlementId) < 1) {
      res.status(400).json({ error: "Choose a sponsor pass entitlement." });
      return;
    }
    const result = await assignStaff(sessionFor(res).sponsorId, {
      ...input,
      entitlementId: Number(input.entitlementId),
    });
    sendStaffResult(result, res, 201);
  },
);

router.patch(
  "/sponsor/staff/:staffId",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const staffId = parseId(req.params.staffId);
    const input = req.body ?? {};
    if (!staffId || !Number.isSafeInteger(Number(input.entitlementId))) {
      res.status(400).json({ error: "Choose a valid sponsor pass place." });
      return;
    }
    const result = await assignStaff(
      sessionFor(res).sponsorId,
      { ...input, entitlementId: Number(input.entitlementId) },
      staffId,
    );
    sendStaffResult(result, res, 200);
  },
);

router.post(
  "/sponsor/pass-requests",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const session = sessionFor(res);
    const { passLabel, quantity, reason } = req.body ?? {};
    const count = Number(quantity);
    if (
      typeof passLabel !== "string" ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > 100 ||
      typeof reason !== "string" ||
      reason.trim().length < 5
    ) {
      res.status(400).json({ error: "Enter a pass type, quantity, and reason for the request." });
      return;
    }
    const [entitlement] = await db
      .select()
      .from(sponsorPassEntitlementsTable)
      .where(
        and(
          eq(sponsorPassEntitlementsTable.sponsorId, session.sponsorId),
          eq(sponsorPassEntitlementsTable.passLabel, passLabel),
        ),
      );
    if (!entitlement) {
      res.status(400).json({ error: "Choose a pass type from this sponsor package." });
      return;
    }
    const [request] = await db
      .insert(sponsorPassRequestsTable)
      .values({
        sponsorId: session.sponsorId,
        passLabel,
        quantity: count,
        reason: reason.trim(),
      })
      .returning();
    res.status(201).json({
      id: request.id,
      passLabel: request.passLabel,
      quantity: request.quantity,
      reason: request.reason,
      status: request.status,
      decisionNote: request.decisionNote,
      createdAt: request.createdAt.toISOString(),
    });
  },
);

router.patch(
  "/sponsor/tasks/:taskId",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const taskId = parseId(req.params.taskId);
    const { status } = req.body ?? {};
    if (!taskId || !["not_started", "in_progress", "complete"].includes(status)) {
      res.status(400).json({ error: "Choose a valid task status." });
      return;
    }
    const session = sessionFor(res);
    const [task] = await db
      .update(sponsorTasksTable)
      .set({
        status,
        completedAt: status === "complete" ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(
        and(eq(sponsorTasksTable.id, taskId), eq(sponsorTasksTable.sponsorId, session.sponsorId)),
      )
      .returning();
    if (!task) {
      res.status(404).json({ error: "Sponsor task not found." });
      return;
    }
    res.json(task);
  },
);

async function createSponsorSession(
  sponsorId: number,
  input: {
    entitlementId: number;
    title: string;
    sessionType: string;
    format?: string | null;
    description?: string | null;
    submitForReview?: boolean;
  },
  sessionId?: number,
) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT id FROM hras_sponsor_session_entitlements WHERE id = ${input.entitlementId} AND sponsor_id = ${sponsorId} FOR UPDATE`,
    );
    const [entitlement] = await tx
      .select()
      .from(sponsorSessionEntitlementsTable)
      .where(
        and(
          eq(sponsorSessionEntitlementsTable.id, input.entitlementId),
          eq(sponsorSessionEntitlementsTable.sponsorId, sponsorId),
          eq(sponsorSessionEntitlementsTable.sessionType, input.sessionType.trim()),
        ),
      );
    if (!entitlement) return { kind: "entitlement" as const };
    const [existing] = sessionId
      ? await tx
          .select()
          .from(sponsorSessionsTable)
          .where(
            and(
              eq(sponsorSessionsTable.id, sessionId),
              eq(sponsorSessionsTable.sponsorId, sponsorId),
            ),
          )
      : [];
    if (sessionId && !existing) return { kind: "missing" as const };
    if (!existing) {
      const [count] = await tx
        .select({ assigned: sql<number>`count(*)::int` })
        .from(sponsorSessionsTable)
        .where(eq(sponsorSessionsTable.entitlementId, entitlement.id));
      if (Number(count?.assigned ?? 0) >= entitlement.quantity) return { kind: "full" as const };
    }

    const now = new Date();
    const nextStatus =
      input.submitForReview || existing?.status === "approved" ? "submitted" : (existing?.status ?? "draft");
    const values = {
      entitlementId: entitlement.id,
      title: input.title.trim(),
      sessionType: input.sessionType.trim(),
      format: input.format?.trim() || null,
      description: input.description?.trim() || null,
      status: nextStatus,
      reviewNote: existing?.status === "approved" ? null : existing?.reviewNote,
      approvedAt: existing?.status === "approved" ? null : existing?.approvedAt,
      updatedAt: now,
    };
    const [session] = existing
      ? await tx
          .update(sponsorSessionsTable)
          .set(values)
          .where(eq(sponsorSessionsTable.id, existing.id))
          .returning()
      : await tx
          .insert(sponsorSessionsTable)
          .values({ sponsorId, ...values })
          .returning();
    return { kind: "saved" as const, session };
  });
}

function formatSession(
  session: typeof sponsorSessionsTable.$inferSelect,
  presenters: Array<typeof sponsorPresentersTable.$inferSelect>,
) {
  return {
    id: session.id,
    entitlementId: session.entitlementId,
    title: session.title,
    sessionType: session.sessionType,
    format: session.format,
    description: session.description,
    status: session.status,
    deadline: session.deadline?.toISOString() ?? null,
    reviewNote: session.reviewNote,
    presenters: presenters
      .filter((presenter) => presenter.sessionId === session.id)
      .map((presenter) => ({
        id: presenter.id,
        name: presenter.name,
        email: presenter.email,
        jobTitle: presenter.jobTitle,
        biography: presenter.biography,
      })),
  };
}

function sendSessionResult(
  result: Awaited<ReturnType<typeof createSponsorSession>>,
  res: Response,
  successStatus: number,
): void {
  if (result.kind === "entitlement") {
    res.status(400).json({ error: "This session type is not included in the sponsor package." });
  } else if (result.kind === "missing") {
    res.status(404).json({ error: "Sponsor session not found." });
  } else if (result.kind === "full") {
    res.status(409).json({ error: "All sessions in this entitlement have been assigned." });
  } else {
    res.status(successStatus).json(formatSession(result.session, []));
  }
}

router.post(
  "/sponsor/sessions",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const input = req.body ?? {};
    if (
      !Number.isSafeInteger(Number(input.entitlementId)) ||
      typeof input.title !== "string" ||
      typeof input.sessionType !== "string"
    ) {
      res.status(400).json({ error: "Session title, type, and entitlement are required." });
      return;
    }
    const result = await createSponsorSession(
      sessionFor(res).sponsorId,
      { ...input, entitlementId: Number(input.entitlementId) },
    );
    sendSessionResult(result, res, 201);
  },
);

router.patch(
  "/sponsor/sessions/:sessionId",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const sessionId = parseId(req.params.sessionId);
    const input = req.body ?? {};
    if (
      !sessionId ||
      !Number.isSafeInteger(Number(input.entitlementId)) ||
      typeof input.title !== "string" ||
      typeof input.sessionType !== "string"
    ) {
      res.status(400).json({ error: "Session title, type, and entitlement are required." });
      return;
    }
    const result = await createSponsorSession(
      sessionFor(res).sponsorId,
      { ...input, entitlementId: Number(input.entitlementId) },
      sessionId,
    );
    if (result.kind === "saved") {
      const presenters = await db
        .select()
        .from(sponsorPresentersTable)
        .where(eq(sponsorPresentersTable.sessionId, sessionId));
      res.json(formatSession(result.session, presenters));
      return;
    }
    sendSessionResult(result, res, 200);
  },
);

router.post(
  "/sponsor/sessions/:sessionId/presenters",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  async (req, res): Promise<void> => {
    const sessionId = parseId(req.params.sessionId);
    const { name, email, jobTitle, biography } = req.body ?? {};
    const session = sessionFor(res);
    if (!sessionId || typeof name !== "string" || !name.trim()) {
      res.status(400).json({ error: "Presenter name is required." });
      return;
    }
    const [ownSession] = await db
      .select()
      .from(sponsorSessionsTable)
      .where(
        and(
          eq(sponsorSessionsTable.id, sessionId),
          eq(sponsorSessionsTable.sponsorId, session.sponsorId),
        ),
      );
    if (!ownSession) {
      res.status(404).json({ error: "Sponsor session not found." });
      return;
    }
    const [presenter] = await db
      .insert(sponsorPresentersTable)
      .values({
        sessionId,
        name: name.trim(),
        email: typeof email === "string" ? email.trim().toLowerCase() || null : null,
        jobTitle: typeof jobTitle === "string" ? jobTitle.trim() || null : null,
        biography: typeof biography === "string" ? biography.trim() || null : null,
      })
      .returning();
    res.status(201).json({
      id: presenter.id,
      name: presenter.name,
      email: presenter.email,
      jobTitle: presenter.jobTitle,
      biography: presenter.biography,
    });
  },
);

router.get(
  "/sponsor/assets",
  sponsorAuth,
  async (_req, res): Promise<void> => {
    const session = sessionFor(res);
    const assets = await db
      .select()
      .from(sponsorAssetsTable)
      .where(eq(sponsorAssetsTable.sponsorId, session.sponsorId))
      .orderBy(asc(sponsorAssetsTable.createdAt));
    res.setHeader("Cache-Control", "private, no-store");
    res.json(assets.map((asset) => formatSponsorAsset(asset)));
  },
);

router.post(
  "/sponsor/assets",
  sponsorAuth,
  requireSponsorRole("coordinator"),
  upload.single("file"),
  async (req, res): Promise<void> => {
    const file = req.file;
    const session = sessionFor(res);
    const category = typeof req.body?.category === "string" ? req.body.category : "";
    const sessionId = req.body?.sessionId ? Number(req.body.sessionId) : null;
    if (!file || !["logo", "slides", "handout", "other"].includes(category)) {
      res.status(400).json({ error: "Choose a file and its HRAS use." });
      return;
    }
    if (!fileIsSafe(file, category)) {
      res.status(400).json({
        error: "This file type is not supported. Use a PNG, JPEG, WebP, PDF, or non-macro PPTX.",
      });
      return;
    }
    if (sessionId !== null) {
      if (!Number.isSafeInteger(sessionId) || sessionId < 1) {
        res.status(400).json({ error: "Choose one of this sponsor's sessions." });
        return;
      }
      const [ownSession] = await db
        .select({ id: sponsorSessionsTable.id })
        .from(sponsorSessionsTable)
        .where(
          and(
            eq(sponsorSessionsTable.id, sessionId),
            eq(sponsorSessionsTable.sponsorId, session.sponsorId),
          ),
        );
      if (!ownSession) {
        res.status(404).json({ error: "Sponsor session not found." });
        return;
      }
    }

    const id = randomUUID();
    const filename = safeFilename(file.originalname);
    const sha256 = createHash("sha256").update(file.buffer).digest("hex");
    const objectKey = sponsorObjectKey(session.sponsorId, id, 1);
    const storage = getSponsorObjectStorage();
    try {
      await storage.put(objectKey, file.buffer);
      const [asset] = await db
        .insert(sponsorAssetsTable)
        .values({
          id,
          sponsorId: session.sponsorId,
          uploadedByMemberId: session.memberId,
          sessionId,
          filename,
          contentType: file.mimetype,
          sizeBytes: file.size,
          sha256,
          objectKey,
          category,
        })
        .returning();
      res.status(201).json(formatSponsorAsset(asset));
    } catch (error) {
      try {
        await storage.delete(objectKey);
      } catch {
        logger.error({ sponsorId: session.sponsorId }, "Unable to remove orphaned sponsor asset");
      }
      logger.error({ error, sponsorId: session.sponsorId }, "Sponsor file upload failed");
      res.status(503).json({ error: "File upload failed. Please try again." });
    }
  },
);

router.get(
  "/sponsor/assets/:assetId/download",
  sponsorAuth,
  async (req, res): Promise<void> => {
    const assetId = Array.isArray(req.params.assetId) ? req.params.assetId[0] : req.params.assetId;
    if (!assetId) {
      res.status(400).json({ error: "Asset ID is required." });
      return;
    }
    const [asset] = await db
      .select()
      .from(sponsorAssetsTable)
      .where(
        and(
          eq(sponsorAssetsTable.id, assetId),
          eq(sponsorAssetsTable.sponsorId, sessionFor(res).sponsorId),
        ),
      );
    if (!asset) {
      res.status(404).json({ error: "Sponsor file not found." });
      return;
    }
    res.setHeader("Content-Type", asset.contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeFilename(asset.filename)}"`,
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    const stream = getSponsorObjectStorage().stream(asset.objectKey);
    stream.on("error", () => {
      if (!res.headersSent) res.status(404).json({ error: "Sponsor file is unavailable." });
      else res.destroy();
    });
    stream.pipe(res);
  },
);

export default router;
