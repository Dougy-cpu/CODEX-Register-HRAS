import nodemailer from "nodemailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  db,
  bookingsTable,
  attendeesTable,
  emailTemplatesTable,
  eventSettingsTable,
} from "@workspace/db";
import type { Attendee, Booking, EventSettings } from "@workspace/db";
import { approvedEmailTemplates } from "./approved-email-design";
import {
  resendConfirmationAndReceipt,
  sendBookingEmails,
  sendConfirmationAndReceiptEmail,
  sendReissuedInvoiceEmail,
  sendWelcomeEmail,
} from "./email";
import { generateReceiptPdfForBooking } from "./receipt-documents";

vi.mock("./receipt-documents", () => ({
  generateReceiptPdfForBooking: vi.fn(),
  archiveReceiptPdf: vi.fn(),
  archiveGeneratedReceiptForPaidBooking: vi.fn(),
}));

describe("real booking-email delivery paths with an intercepted transport", () => {
  let booking: Booking;
  let attendees: Attendee[];
  const sent = vi.fn().mockResolvedValue({ messageId: "intercepted-only" });
  const settings = {
    eventName: "HR Analytics Summit",
    eventDate: "Thursday, 3 September 2026",
    eventVenue: "155 Bishopsgate, London",
    eventVenuePostcode: "EC2M 3TQ",
    fromName: "HR Analytics Summit",
    fromEmail: "registration@example.invalid",
    eventStartAt: null,
    eventEndAt: null,
    socialEnabled: false,
  } as EventSettings;

  beforeEach(() => {
    sent.mockClear();
    vi.stubEnv("SMTP_HOST", "never-contacted.invalid");
    vi.stubEnv("SMTP_USER", "intercepted");
    vi.stubEnv("SMTP_PASS", "intercepted");
    vi.spyOn(nodemailer, "createTransport").mockReturnValue({
      sendMail: sent,
    } as unknown as nodemailer.Transporter);
    booking = {
      id: 7,
      status: "paid",
      registrationSource: "checkout",
      quantity: 2,
      passType: "single",
      paymentMethod: "card",
      subtotalAmount: "378.00",
      vatAmount: "75.60",
      totalAmount: "453.60",
      groupDiscountAmount: "0",
      promoDiscountAmount: "0",
      orderReference: "HRAS26-TEST",
      managementToken: "TEST-TOKEN",
    } as Booking;
    attendees = [
      {
        id: 1,
        bookingId: 7,
        isLead: true,
        isTbc: false,
        firstName: "Alex",
        lastName: "Morgan",
        company: "Example",
        jobTitle: "Director",
        workEmail: "alex@example.invalid",
      },
      {
        id: 2,
        bookingId: 7,
        isLead: false,
        isTbc: true,
        firstName: "TBC",
        lastName: "TBC",
        company: "Example",
        jobTitle: "TBC",
        workEmail: "internal@tbc.placeholder",
      },
    ] as Attendee[];
    vi.mocked(generateReceiptPdfForBooking).mockResolvedValue(
      Buffer.from("%PDF-1.4\nMock receipt\n%%EOF"),
    );
    vi.spyOn(db, "select").mockReturnValue({
      from: (table: unknown) => {
        const rows =
          table === bookingsTable
            ? [booking]
            : table === attendeesTable
              ? attendees
              : table === eventSettingsTable
                ? [settings]
                : [];
        return Object.assign(Promise.resolve(rows), {
          where: (condition: { queryChunks?: unknown[] }) => {
            if (table !== emailTemplatesTable) return Promise.resolve(rows);
            const welcome = condition.queryChunks?.some(
              (chunk) =>
                typeof chunk === "object" && chunk && "value" in chunk && chunk.value === "welcome",
            );
            return Promise.resolve([
              welcome ? approvedEmailTemplates.welcome : approvedEmailTemplates.confirmation,
            ]);
          },
        });
      },
    } as unknown as ReturnType<typeof db.select>);
    vi.spyOn(db, "insert").mockReturnValue({
      values: () => Promise.resolve([]),
    } as unknown as ReturnType<typeof db.insert>);
    vi.spyOn(db, "update").mockReturnValue({
      set: () => ({ where: () => Promise.resolve([]) }),
    } as unknown as ReturnType<typeof db.update>);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([sendConfirmationAndReceiptEmail, resendConfirmationAndReceipt])(
    "keeps receipt bytes and correct attachment copy in %s",
    async (send) => {
      await send(7);
      expect(sent).toHaveBeenCalledTimes(1);
      const message = sent.mock.calls[0][0];
      expect(message.to).toBe("alex@example.invalid");
      expect(message.html).toContain("Your receipt is attached");
      expect(message.html).toContain("receipt-HRAS26-TEST.pdf");
      expect(message.text).toContain("453.60");
      expect(
        message.attachments.filter((a: { contentType: string }) => a.contentType === "image/png"),
      ).toHaveLength(2);
      expect(Buffer.from(message.attachments[0].content, "base64").toString()).toContain(
        "Mock receipt",
      );
    },
  );
  it("remains truthful if generating the receipt fails", async () => {
    vi.mocked(generateReceiptPdfForBooking).mockRejectedValue(new Error("Fixture PDF failure"));
    await sendConfirmationAndReceiptEmail(7);
    expect(sent.mock.calls[0][0].text).not.toContain("is attached");
    expect(
      sent.mock.calls[0][0].attachments.every(
        (a: { contentType: string }) => a.contentType === "image/png",
      ),
    ).toBe(true);
  });
  it("sends one confirmation and one welcome for the named attendee, never a placeholder", async () => {
    await sendBookingEmails(7);
    expect(sent).toHaveBeenCalledTimes(2);
    expect(sent.mock.calls.every(([message]) => message.to === "alex@example.invalid")).toBe(true);
    const welcome = sent.mock.calls[1][0];
    expect(welcome.html).toContain("See you in London");
    expect(welcome.text).not.toContain("£");
    expect(
      welcome.attachments.every((a: { contentType: string }) => a.contentType === "image/png"),
    ).toBe(true);
  });
  it("uses the new welcome subject and includes the badge privacy notice once", async () => {
    await sendWelcomeEmail(7, "Alex & Sam", "alex@example.invalid");
    const message = sent.mock.calls[0][0];
    expect(message.subject).toContain("Your visit to HR Analytics Summit 2026");
    expect(message.html).toContain("Alex &amp; Sam");
    expect(message.text.match(/Badge scanning and sponsor leads/g)).toHaveLength(1);
    expect(message.text).toContain("Anyone with this link can view and update every attendee");
  });
  it("places the reissue notice inside the email and keeps invoice metadata and PDF", async () => {
    booking = {
      ...booking,
      status: "invoiced",
      paymentMethod: "invoice",
      billingEmail: "finance@example.invalid",
      poNumber: "PO-123",
    };
    await sendReissuedInvoiceEmail(7);
    const message = sent.mock.calls[0][0];
    expect(message.to).toBe("finance@example.invalid");
    expect(message.subject).toContain("Updated Invoice");
    expect(message.html.indexOf("Your invoice has been re-issued")).toBeGreaterThan(
      message.html.indexOf("<body"),
    );
    expect(message.html).toContain("invoice-HRAS26-TEST.pdf");
    expect(message.text).toContain("PO-123");
    expect(message.text).toContain("PAYMENT DUE");
  });
  it("includes the two HRAS community destinations once in the original attendee messages", async () => {
    await sendBookingEmails(7);
    for (const [message] of sent.mock.calls) {
      for (const url of [
        "https://www.linkedin.com/showcase/hr-analytics-summmit/",
        "https://www.linkedin.com/company/people-strategy-hub",
      ]) {
        expect(message.html.split(url)).toHaveLength(2);
        expect(message.text).toContain(url);
      }
      expect(message.html).not.toContain("linkedin.com/events/");
    }
  });

  it("includes the community on an attendee resend and omits it for a billing-only recipient", async () => {
    booking.billingEmail = "  ALEX@example.invalid  ";
    await resendConfirmationAndReceipt(7);
    expect(sent.mock.calls[0][0].html).toContain("linkedin.com/showcase/hr-analytics-summmit/");
    booking.billingEmail = "finance@example.invalid";
    await resendConfirmationAndReceipt(7);
    expect(sent.mock.calls[1][0].html).not.toContain("linkedin.com/");
  });

  it("sends an invoice reissue without a community invitation, even to a named attendee", async () => {
    Object.assign(booking, {
      paymentMethod: "invoice",
      status: "invoiced",
      stripeInvoicePaymentUrl: "https://invoice.example.invalid/test",
    });
    await sendReissuedInvoiceEmail(7);
    expect(sent).toHaveBeenCalledOnce();
    expect(sent.mock.calls[0][0].html).not.toContain("linkedin.com/");
  });
});
