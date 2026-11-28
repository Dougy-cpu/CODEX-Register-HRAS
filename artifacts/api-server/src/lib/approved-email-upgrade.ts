import { createHash } from "node:crypto";
import { approvedEmailTemplates } from "./approved-email-design";

// Only exact HRAS seed templates qualify. Organiser edits require manual review.
export const reviewedEmailTemplates = {
  confirmation: {
    subject: "Booking Confirmed: {{orderReference}}, HR Analytics Summit 2026",
    sha256: "1406df2737c3f0bbc8cd3648eda5145ef5454920b551e987ad012c233f0f1c71",
  },
  welcome: {
    subject: "Welcome to HR Analytics Summit 2026. We Can't Wait to See You!",
    sha256: "36608333ff6f8cf7e1f63c5cd4d3432e1d131c61b40548ceb283f04cda372092",
  },
};

export function emailTemplateHash(html: string): string {
  return createHash("sha256").update(html, "utf8").digest("hex");
}
export interface StoredEmailTemplate {
  id: number;
  type: string;
  subject: string;
  htmlBody: string;
}

export function planApprovedEmailUpgrade(rows: StoredEmailTemplate[]) {
  return (
    Object.keys(approvedEmailTemplates) as Array<keyof typeof approvedEmailTemplates>
  ).flatMap((type) => {
    const current = rows.find((row) => row.type === type);
    if (!current)
      throw new Error(`${type} template is missing; review the database before upgrading.`);
    const target = approvedEmailTemplates[type];
    if (current.htmlBody === target.htmlBody && current.subject === target.subject) return [];
    const reviewed = reviewedEmailTemplates[type];
    if (
      emailTemplateHash(current.htmlBody) !== reviewed.sha256 ||
      current.subject !== reviewed.subject
    ) {
      throw new Error(
        `${type} template differs from the reviewed version; no templates were changed.`,
      );
    }
    return [{ current, target }];
  });
}
