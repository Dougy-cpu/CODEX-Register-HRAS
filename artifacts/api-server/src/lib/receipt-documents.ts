import { and, eq } from "drizzle-orm";
import {
  attendeesTable,
  bookingDocumentsTable,
  bookingsTable,
  db,
  type Booking,
  type Attendee,
} from "@workspace/db";
import { generatePdfReceipt } from "./pdf";
import { logger } from "./logger";
import { getStripe } from "./stripe-client";
import type Stripe from "stripe";

const RECEIPT_DOCUMENT_TYPE = "receipt";
const PDF_CONTENT_TYPE = "application/pdf";

interface CardReceiptDetails {
  brand: string;
  last4: string;
}

function receiptFilename(booking: Pick<Booking, "id" | "orderReference">): string {
  const ref = booking.orderReference || String(booking.id);
  return `receipt-${ref}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export async function generateReceiptPdfForBooking(booking: Booking, attendees: Attendee[]) {
  const card = await getCardReceiptDetails(booking);
  return generatePdfReceipt(
    card ? { ...booking, cardBrand: card.brand, cardLast4: card.last4 } : booking,
    attendees,
  );
}

export async function archiveReceiptPdf(bookingId: number, buffer: Buffer, filename: string) {
  const values = { filename, contentType: PDF_CONTENT_TYPE, data: buffer, updatedAt: new Date() };
  await db
    .insert(bookingDocumentsTable)
    .values({ bookingId, documentType: RECEIPT_DOCUMENT_TYPE, ...values })
    .onConflictDoUpdate({
      target: [bookingDocumentsTable.bookingId, bookingDocumentsTable.documentType],
      set: values,
    });
  logger.info({ bookingId, sizeBytes: buffer.length }, "Receipt PDF archived");
}

export async function saveReceiptDocumentForBooking(booking: Booking, attendees: Attendee[]) {
  const buffer = await generateReceiptPdfForBooking(booking, attendees);
  const filename = receiptFilename(booking);
  await archiveReceiptPdf(booking.id, buffer, filename);
  return { buffer, filename, contentType: PDF_CONTENT_TYPE };
}

export async function archiveGeneratedReceiptForPaidBooking(
  booking: Booking,
  attendees: Attendee[],
) {
  return booking.status === "paid" ? saveReceiptDocumentForBooking(booking, attendees) : null;
}

async function getCardReceiptDetails(booking: Booking): Promise<CardReceiptDetails | null> {
  if (booking.paymentMethod !== "card" || !booking.stripePaymentIntentId) return null;

  const stripe = getStripe();
  if (!stripe) return null;

  try {
    const paymentIntent = await stripe.paymentIntents.retrieve(booking.stripePaymentIntentId, {
      expand: ["latest_charge"],
    });
    const latestCharge = paymentIntent.latest_charge;
    const charge =
      typeof latestCharge === "string" || latestCharge === null
        ? null
        : (latestCharge as Stripe.Charge);
    const card = charge?.payment_method_details?.card;
    if (!card?.brand || !card?.last4) return null;
    return { brand: card.brand, last4: card.last4 };
  } catch (err) {
    logger.warn(
      { err, bookingId: booking.id, paymentIntentId: booking.stripePaymentIntentId },
      "Could not retrieve Stripe card details for receipt",
    );
    return null;
  }
}

export async function getStoredReceiptDocumentForBooking(bookingId: number): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string;
} | null> {
  const [document] = await db
    .select()
    .from(bookingDocumentsTable)
    .where(
      and(
        eq(bookingDocumentsTable.bookingId, bookingId),
        eq(bookingDocumentsTable.documentType, RECEIPT_DOCUMENT_TYPE),
      ),
    );

  if (!document) return null;

  return {
    buffer: Buffer.isBuffer(document.data) ? document.data : Buffer.from(document.data),
    filename: document.filename,
    contentType: document.contentType,
  };
}

export async function getOrCreateReceiptDocumentForBooking(bookingId: number): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string;
} | null> {
  const stored = await getStoredReceiptDocumentForBooking(bookingId);
  if (stored) return stored;

  return createReceiptDocumentForBooking(bookingId);
}

export async function refreshReceiptDocumentForBooking(bookingId: number): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string;
} | null> {
  return createReceiptDocumentForBooking(bookingId);
}

async function createReceiptDocumentForBooking(bookingId: number): Promise<{
  buffer: Buffer;
  filename: string;
  contentType: string;
} | null> {
  const [booking] = await db.select().from(bookingsTable).where(eq(bookingsTable.id, bookingId));
  if (!booking) return null;

  const attendees = await db
    .select()
    .from(attendeesTable)
    .where(eq(attendeesTable.bookingId, bookingId));

  return saveReceiptDocumentForBooking(booking, attendees);
}
