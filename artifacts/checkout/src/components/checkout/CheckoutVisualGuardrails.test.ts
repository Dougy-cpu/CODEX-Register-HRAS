import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const checkoutRoot = path.resolve(__dirname, "../..");

function read(relativePath: string) {
  return readFileSync(path.join(checkoutRoot, relativePath), "utf8");
}

describe("checkout visual guardrails", () => {
  it("uses the HRAS colour system across checkout", () => {
    const source = [
      read("index.css"),
      read("pages/checkout/Step1Lead.tsx"),
      read("pages/checkout/Step2Passes.tsx"),
      read("pages/checkout/Step3Attendees.tsx"),
      read("pages/checkout/Step4Payment.tsx"),
    ].join("\n");

    expect(source).not.toMatch(/#004eb9|rgba\(0,\s*78,\s*185/i);
  });

  it("uses HRAS accents in the sponsor workspace, scanner and printable badge kit", () => {
    for (const file of [
      "components/badge-camera-view.tsx",
      "components/phone-scanner-link.tsx",
      "components/scanner-save-status.tsx",
      "pages/admin/lead-scanner.tsx",
      "pages/admin/sponsor-detail.tsx",
      "pages/admin/sponsors.tsx",
      "pages/scanner-test-badges.tsx",
      "pages/scanner-test.tsx",
      "pages/sponsor/portal-event.tsx",
      "pages/sponsor/portal-scanner-access.tsx",
      "pages/sponsor/portal-session.tsx",
      "pages/sponsor/portal-team.tsx",
      "pages/sponsor/portal.tsx",
      "pages/sponsor/scanner.tsx",
    ]) {
      expect(read(file), file).not.toMatch(/(?:bg|border|ring|text)-blue-\d+/);
    }
  });

  it("keeps the shared primary CTA treatment across checkout", () => {
    for (const file of [
      "pages/checkout/Step1Lead.tsx",
      "pages/checkout/Step2Passes.tsx",
      "pages/checkout/Step3Attendees.tsx",
      "pages/checkout/Step4Payment.tsx",
    ]) {
      const source = read(file);
      expect(source, file).toContain("checkout-primary-action");
    }
  });
});
