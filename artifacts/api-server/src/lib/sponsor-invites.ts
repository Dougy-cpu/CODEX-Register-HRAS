import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import {
  db,
  sponsorInvitesTable,
  sponsorMembersTable,
  sponsorScannerDevicesTable,
  sponsorStaffTable,
  sponsorsTable,
} from "@workspace/db";
import { hashSponsorToken } from "../middleware/sponsor-auth";

export class SponsorInviteError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "SponsorInviteError";
  }
}

export async function issueSponsorInvite(input: {
  sponsorId: number;
  name: string;
  email: string;
  role: "coordinator" | "rep";
  scannerCredit?: number;
}) {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const scannerCredit = Math.max(0, Math.floor(input.scannerCredit ?? 0));
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new SponsorInviteError("Enter a name and valid email address.", 400);
  }
  if (input.role === "rep" && scannerCredit < 1) {
    throw new SponsorInviteError("A representative must have at least one scan credit.", 400);
  }

  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSponsorToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const invite = await db.transaction(async (tx) => {
    const [sponsor] = await tx
      .select()
      .from(sponsorsTable)
      .where(eq(sponsorsTable.id, input.sponsorId));
    if (!sponsor) throw new SponsorInviteError("Sponsor not found.", 404);
    if (sponsor.status !== "active") {
      throw new SponsorInviteError("Activate this sponsor before creating an invitation.", 409);
    }

    let staffId: number | null = null;
    if (input.role === "rep") {
      const [staff] = await tx
        .select()
        .from(sponsorStaffTable)
        .where(
          and(
            eq(sponsorStaffTable.sponsorId, input.sponsorId),
            eq(sponsorStaffTable.email, email),
            eq(sponsorStaffTable.status, "confirmed"),
          ),
        );
      if (!staff) {
        throw new SponsorInviteError(
          "Assign and confirm a sponsor staff place for this email before inviting the representative.",
          409,
        );
      }
      if (staff.memberId) {
        throw new SponsorInviteError("This staff place already has a representative account.", 409);
      }
      staffId = staff.id;
    }

    const [existingMember] = await tx
      .select()
      .from(sponsorMembersTable)
      .where(
        and(
          eq(sponsorMembersTable.sponsorId, input.sponsorId),
          eq(sponsorMembersTable.email, email),
        ),
      );
    let memberId: number;
    if (existingMember) {
      if (existingMember.role !== input.role) {
        throw new SponsorInviteError("This email already has a different sponsor role.", 409);
      }
      const [updated] = await tx
        .update(sponsorMembersTable)
        .set({
          name,
          isActive: true,
          scannerCredit,
          staffId: staffId ?? existingMember.staffId,
          accessVersion: existingMember.accessVersion + 1,
          updatedAt: now,
        })
        .where(eq(sponsorMembersTable.id, existingMember.id))
        .returning();
      memberId = updated.id;
      await tx
        .update(sponsorScannerDevicesTable)
        .set({ revokedAt: now })
        .where(
          and(
            eq(sponsorScannerDevicesTable.memberId, memberId),
            isNull(sponsorScannerDevicesTable.revokedAt),
          ),
        );
    } else {
      const [created] = await tx
        .insert(sponsorMembersTable)
        .values({
          sponsorId: input.sponsorId,
          staffId,
          role: input.role,
          name,
          email,
          scannerCredit,
        })
        .returning();
      memberId = created.id;
    }

    if (staffId !== null) {
      await tx
        .update(sponsorStaffTable)
        .set({ memberId, updatedAt: now })
        .where(
          and(
            eq(sponsorStaffTable.id, staffId),
            eq(sponsorStaffTable.sponsorId, input.sponsorId),
            isNull(sponsorStaffTable.memberId),
          ),
        );
    }

    const inviteId = randomUUID();
    await tx.insert(sponsorInvitesTable).values({
      id: inviteId,
      sponsorId: input.sponsorId,
      memberId,
      tokenHash,
      expiresAt,
    });
    return { expiresAt };
  });

  return {
    inviteUrl: `/sponsor/invite#${token}`,
    expiresAt: invite.expiresAt.toISOString(),
  };
}
