import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { and, eq, gt, isNull } from "drizzle-orm";
import {
  db,
  sponsorInvitesTable,
  sponsorMembersTable,
  sponsorScannerDevicesTable,
  sponsorsTable,
} from "@workspace/db";
import { getSponsorTokenSecretEnv, isProductionEnv } from "../lib/env";
import { logger } from "../lib/logger";

const SESSION_COOKIE = "hras_sponsor_session";
const CSRF_COOKIE = "hras_sponsor_csrf";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const TOKEN_SALT = "hras-sponsor-session-v1";
const CSRF_SALT = "hras-sponsor-csrf-v1";

export interface SponsorSession {
  memberId: number;
  sponsorId: number;
  role: "coordinator" | "rep";
  memberName: string;
  memberEmail: string;
  scannerCredit: number;
  shareLeadsWithTeam: boolean;
  csrfToken: string;
}

interface SignedSession {
  memberId: number;
  sponsorId: number;
  memberVersion: number;
  sponsorVersion: number;
  deviceId: string;
  deviceToken: string;
  expiresAt: number;
}

function sessionKey(): Buffer | null {
  const secret = getSponsorTokenSecretEnv();
  if (!secret || secret.length < 32) return null;
  return createHmac("sha256", secret).update(TOKEN_SALT).digest();
}

function csrfKey(): Buffer | null {
  const secret = getSponsorTokenSecretEnv();
  if (!secret || secret.length < 32) return null;
  return createHmac("sha256", secret).update(CSRF_SALT).digest();
}

export function hashSponsorToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function sign(key: Buffer, payload: string): string {
  return createHmac("sha256", key).update(payload).digest("hex");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieValue(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const piece of header.split(";")) {
    const [key, ...rest] = piece.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function appendCookie(res: Response, value: string): void {
  const prior = res.getHeader("Set-Cookie");
  const cookies = Array.isArray(prior) ? prior : prior ? [String(prior)] : [];
  res.setHeader("Set-Cookie", [...cookies, value]);
}

function cookieAttributes(maxAgeSeconds: number): string {
  return [
    "Path=/",
    "SameSite=Strict",
    `Max-Age=${maxAgeSeconds}`,
    ...(isProductionEnv() ? ["Secure"] : []),
  ].join("; ");
}

function createCsrfToken(): string | null {
  const key = csrfKey();
  if (!key) return null;
  const nonce = randomBytes(24).toString("base64url");
  return `${nonce}.${sign(key, nonce)}`;
}

function validCsrfToken(token: string): boolean {
  const key = csrfKey();
  if (!key) return false;
  const separator = token.lastIndexOf(".");
  if (separator < 1) return false;
  const nonce = token.slice(0, separator);
  const supplied = token.slice(separator + 1);
  return /^[A-Za-z0-9_-]{24,64}$/.test(nonce) && safeEqual(supplied, sign(key, nonce));
}

export function sponsorSessionCookieNames(): { session: string; csrf: string } {
  return { session: SESSION_COOKIE, csrf: CSRF_COOKIE };
}

export function clearSponsorSession(res: Response): void {
  appendCookie(res, `${SESSION_COOKIE}=; ${cookieAttributes(0)}; HttpOnly`);
  appendCookie(res, `${CSRF_COOKIE}=; ${cookieAttributes(0)}`);
}

export async function revokeCurrentSponsorSession(req: Request, res: Response): Promise<void> {
  const token = cookieValue(req, SESSION_COOKIE);
  if (token) {
    const payload = decodeSession(token);
    if (payload) {
      await db
        .update(sponsorScannerDevicesTable)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sponsorScannerDevicesTable.id, payload.deviceId),
            eq(sponsorScannerDevicesTable.memberId, payload.memberId),
            eq(sponsorScannerDevicesTable.sponsorId, payload.sponsorId),
            isNull(sponsorScannerDevicesTable.revokedAt),
          ),
        );
    }
  }
  clearSponsorSession(res);
}

export async function establishSponsorSession(
  req: Request,
  res: Response,
  memberId: number,
  sponsorId: number,
): Promise<SponsorSession | null> {
  const key = sessionKey();
  const csrfToken = createCsrfToken();
  if (!key || !csrfToken) return null;

  const [member, sponsor] = await Promise.all([
    db
      .select()
      .from(sponsorMembersTable)
      .where(and(eq(sponsorMembersTable.id, memberId), eq(sponsorMembersTable.sponsorId, sponsorId))),
      db.select().from(sponsorsTable).where(eq(sponsorsTable.id, sponsorId)),
  ]);
  const memberRow = member[0];
  const sponsorRow = sponsor[0];
  if (!memberRow?.isActive || sponsorRow?.status !== "active") return null;

  const deviceId = randomUUID();
  const deviceToken = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + SESSION_TTL_MS;
  await db.insert(sponsorScannerDevicesTable).values({
    id: deviceId,
    sponsorId,
    memberId,
    tokenHash: hashSponsorToken(deviceToken),
    accessVersion: memberRow.accessVersion,
  });

  const payload: SignedSession = {
    memberId,
    sponsorId,
    memberVersion: memberRow.accessVersion,
    sponsorVersion: sponsorRow.accessVersion,
    deviceId,
    deviceToken,
    expiresAt,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign(key, encoded);
  const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
  appendCookie(
    res,
    `${SESSION_COOKIE}=${encodeURIComponent(`${encoded}.${signature}`)}; ${cookieAttributes(maxAgeSeconds)}; HttpOnly`,
  );
  appendCookie(
    res,
    `${CSRF_COOKIE}=${encodeURIComponent(csrfToken)}; ${cookieAttributes(maxAgeSeconds)}`,
  );
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");

  logger.info({ sponsorId, memberId, role: memberRow.role }, "Sponsor member session established");
  return {
    memberId,
    sponsorId,
    role: memberRow.role,
    memberName: memberRow.name,
    memberEmail: memberRow.email,
    scannerCredit: memberRow.scannerCredit,
    shareLeadsWithTeam: sponsorRow.shareLeadsWithTeam,
    csrfToken,
  };
}

function decodeSession(token: string): SignedSession | null {
  const key = sessionKey();
  if (!key) return null;
  const separator = token.lastIndexOf(".");
  if (separator < 1) return null;
  const encoded = token.slice(0, separator);
  const supplied = token.slice(separator + 1);
  if (!safeEqual(supplied, sign(key, encoded))) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SignedSession;
    if (
      !Number.isSafeInteger(payload.memberId) ||
      !Number.isSafeInteger(payload.sponsorId) ||
      !Number.isSafeInteger(payload.memberVersion) ||
      !Number.isSafeInteger(payload.sponsorVersion) ||
      typeof payload.deviceId !== "string" ||
      typeof payload.deviceToken !== "string" ||
      !Number.isSafeInteger(payload.expiresAt) ||
      Date.now() >= payload.expiresAt
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function sponsorAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = cookieValue(req, SESSION_COOKIE);
  if (!token) {
    res.status(401).json({ error: "Sponsor sign-in required." });
    return;
  }
  const payload = decodeSession(token);
  if (!payload) {
    res.status(401).json({ error: "Sponsor session is invalid or expired." });
    return;
  }

  try {
    const [member, sponsor, device] = await Promise.all([
      db
        .select()
        .from(sponsorMembersTable)
        .where(
          and(
            eq(sponsorMembersTable.id, payload.memberId),
            eq(sponsorMembersTable.sponsorId, payload.sponsorId),
          ),
        ),
      db.select().from(sponsorsTable).where(eq(sponsorsTable.id, payload.sponsorId)),
      db
        .select()
        .from(sponsorScannerDevicesTable)
        .where(
          and(
            eq(sponsorScannerDevicesTable.id, payload.deviceId),
            eq(sponsorScannerDevicesTable.memberId, payload.memberId),
            eq(sponsorScannerDevicesTable.sponsorId, payload.sponsorId),
            isNull(sponsorScannerDevicesTable.revokedAt),
          ),
        ),
    ]);
    const memberRow = member[0];
    const sponsorRow = sponsor[0];
    const deviceRow = device[0];
    if (
      !memberRow?.isActive ||
      !sponsorRow ||
      sponsorRow.status !== "active" ||
      memberRow.accessVersion !== payload.memberVersion ||
      sponsorRow.accessVersion !== payload.sponsorVersion ||
      !deviceRow ||
      deviceRow.accessVersion !== payload.memberVersion ||
      !safeEqual(deviceRow.tokenHash, hashSponsorToken(payload.deviceToken))
    ) {
      res.status(401).json({ error: "Sponsor access has been revoked." });
      return;
    }

    const csrfHeader = req.headers["x-sponsor-csrf"];
    const csrfCookie = cookieValue(req, CSRF_COOKIE);
    if (req.method !== "GET" && req.method !== "HEAD") {
      if (
        typeof csrfHeader !== "string" ||
        !csrfCookie ||
        !safeEqual(csrfHeader, csrfCookie) ||
        !validCsrfToken(csrfHeader)
      ) {
        res.status(403).json({ error: "Sponsor request security check failed." });
        return;
      }
    }

    await db
      .update(sponsorScannerDevicesTable)
      .set({ lastSeenAt: new Date() })
      .where(eq(sponsorScannerDevicesTable.id, payload.deviceId));
    const currentCsrf = csrfCookie ?? "";
    res.locals.sponsorSession = {
      memberId: memberRow.id,
      sponsorId: sponsorRow.id,
      role: memberRow.role,
      memberName: memberRow.name,
      memberEmail: memberRow.email,
      scannerCredit: memberRow.scannerCredit,
      shareLeadsWithTeam: sponsorRow.shareLeadsWithTeam,
      csrfToken: currentCsrf,
    } satisfies SponsorSession;
    next();
  } catch (error) {
    logger.error({ error }, "Sponsor session lookup failed");
    res.status(503).json({ error: "Sponsor access is temporarily unavailable." });
  }
}

export function requireSponsorRole(
  ...allowedRoles: SponsorSession["role"][]
): (req: Request, res: Response, next: NextFunction) => void {
  return (_req, res, next) => {
    const session = res.locals.sponsorSession as SponsorSession | undefined;
    if (!session || !allowedRoles.includes(session.role)) {
      res.status(403).json({ error: "This action is not available for your sponsor role." });
      return;
    }
    next();
  };
}

export async function consumeSponsorInvite(
  token: string,
  req: Request,
  res: Response,
): Promise<SponsorSession | null> {
  const hashedToken = hashSponsorToken(token);
  const now = new Date();
  const redeemed = await db.transaction(async (tx) => {
    const [invite] = await tx
      .select()
      .from(sponsorInvitesTable)
      .where(
        and(
          eq(sponsorInvitesTable.tokenHash, hashedToken),
          isNull(sponsorInvitesTable.consumedAt),
          isNull(sponsorInvitesTable.revokedAt),
          gt(sponsorInvitesTable.expiresAt, now),
        ),
      );
    if (!invite) return null;
    const [claimed] = await tx
      .update(sponsorInvitesTable)
      .set({ consumedAt: now })
      .where(
        and(
          eq(sponsorInvitesTable.id, invite.id),
          isNull(sponsorInvitesTable.consumedAt),
          isNull(sponsorInvitesTable.revokedAt),
        ),
      )
      .returning();
    return claimed ? { memberId: invite.memberId, sponsorId: invite.sponsorId } : null;
  });
  if (!redeemed) return null;
  return establishSponsorSession(req, res, redeemed.memberId, redeemed.sponsorId);
}
