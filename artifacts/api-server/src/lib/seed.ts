import { db } from "@workspace/db";
import { emailTemplatesTable, discountTiersTable, passConfigTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { logger } from "./logger";

export async function runMigrations() {
  try {
    await db.execute(
      sql`ALTER TYPE email_template_type ADD VALUE IF NOT EXISTS 'community_social'`,
    );
    await db.execute(sql`ALTER TYPE email_log_type ADD VALUE IF NOT EXISTS 'community_social'`);
    await db.execute(sql`
      ALTER TABLE bookings
      ADD COLUMN IF NOT EXISTS community_social_email_sent BOOLEAN NOT NULL DEFAULT FALSE
    `);
    logger.info("Migration: Community Social email types and delivery flag ensured");
  } catch (err) {
    logger.warn({ err }, "Migration: could not ensure Community Social email support");
  }

  try {
    await db.execute(sql`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS hear_about_us TEXT`);
    logger.info("Migration: hear_about_us column ensured");
  } catch (err) {
    logger.warn({ err }, "Migration: could not ensure hear_about_us column");
  }

  try {
    await db.execute(sql`
      ALTER TABLE notification_emails
      ADD COLUMN IF NOT EXISTS notify_checkout_expired BOOLEAN NOT NULL DEFAULT FALSE
    `);
    logger.info("Migration: notification email checkout expiry preference ensured");
  } catch (err) {
    logger.warn(
      { err },
      "Migration: could not ensure notification email checkout expiry preference",
    );
  }

  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS booking_documents (
        id SERIAL PRIMARY KEY,
        booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        document_type TEXT NOT NULL,
        filename TEXT NOT NULL,
        content_type TEXT NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS booking_documents_booking_id_idx
      ON booking_documents(booking_id)
    `);
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS booking_documents_booking_type_uniq
      ON booking_documents(booking_id, document_type)
    `);
    logger.info("Migration: booking_documents table ensured");
  } catch (err) {
    logger.warn({ err }, "Migration: could not ensure booking_documents table");
  }
}

const DEFAULT_CONFIRMATION_SUBJECT =
  "Booking Confirmed: {{orderReference}}, HR Analytics Summit 2026";

const DEFAULT_CONFIRMATION_BODY = `
<h2>Booking Confirmed!</h2>
<p>Dear {{firstName}},</p>
<p>Thank you for registering for the <strong>HR Analytics Summit 2026</strong>. Your booking is confirmed.</p>

<div class="info-box">
  <strong>Order Reference:</strong> {{orderReference}}<br>
  <strong>Pass Type:</strong> {{passLabel}}<br>
  <strong>Quantity:</strong> {{quantity}} {{quantityLabel}}
  {{poNumberSection}}
</div>

<h3>Registered Attendees</h3>
{{attendeesTable}}

<h3>Price Summary</h3>
{{priceSummary}}

<div class="info-box" style="margin-top: 24px;">
  <strong>Event Details</strong><br>
  <strong>Date:</strong> {{eventDate}}<br>
  <strong>Venue:</strong> {{eventVenue}}, {{eventVenuePostcode}}
</div>

{{eventCalendarLinks}}
{{socialCalendarLinks}}

<h3 style="margin-top: 28px; margin-bottom: 12px; color: #000;">Update Attendee Details Anytime</h3>
<p style="margin: 0 0 16px; color: #444; line-height: 1.6;">You have a secure self-service link to manage all your attendee information. You can fill in placeholder passes, update existing details and add dietary requirements without logging in. Need to share registration with colleagues? Forward them the link to enter their own details.</p>

{{managementLink}}

<p>A PDF VAT receipt is attached to this email for your records.</p>
<p>If the email does not arrive within a few minutes, please check your junk or spam folder.</p>
{{invoicePaymentButton}}
<p>We look forward to seeing you at the HR Analytics Summit!</p>
`;

const DEFAULT_WELCOME_SUBJECT = "Welcome to HR Analytics Summit 2026. We Can't Wait to See You!";

const DEFAULT_WELCOME_BODY = `
<h2>Welcome, {{firstName}}!</h2>

<p>We're absolutely thrilled to have you joining us at the <strong>HR Analytics Summit 2026</strong>, the UK's leading event for HR leaders, people analytics practitioners, and business innovators who are shaping the future of work.</p>

<p>Here's what to look forward to on <strong>3 September 2026</strong> at <strong>155 Bishopsgate, London</strong>:</p>

<ul>
  <li><strong>Inspiring keynotes</strong> from world-class HR and analytics leaders</li>
  <li><strong>Practical breakout sessions</strong> covering the latest in people data, AI in HR, and workforce planning</li>
  <li><strong>Networking opportunities</strong> throughout the day to meet your peers and discover new solutions</li>
  <li><strong>Happy Hour with entertainment</strong> to close out the day</li>
  <li><strong>Award-winning food & drink</strong> served throughout</li>
</ul>

<div class="info-box">
  <strong>Event Details</strong><br>
  <strong>Date:</strong> Thursday, 3 September 2026<br>
  <strong>Venue:</strong> 155 Bishopsgate, London EC2M 3TQ<br>
  <strong>Registration:</strong> From 8:30am<br>
  <strong>Event Opens:</strong> 9:00am
</div>

<p>Your conference pass and receipt are included in the accompanying email. Please bring a digital or printed copy for check-in.</p>

{{eventCalendarLinks}}
{{socialCalendarLinks}}

{{managementLink}}

<p>If you have any questions before the event, please don't hesitate to reach out to us at <a href="mailto:info@hranalyticssummit.com">info@hranalyticssummit.com</a>.</p>

<p>We look forward to seeing you there!</p>

<p>Warm regards,<br>
<strong>The HR Analytics Summit Team</strong></p>
`;

const DEFAULT_COMMUNITY_SOCIAL_SUBJECT =
  "Your invitation to the HR Analytics Summit Community Social";

const DEFAULT_COMMUNITY_SOCIAL_BODY = `
<h2>Join us the night before the Summit</h2>

<p>Hi {{firstName}},</p>

<p>Hope you're well and looking forward to the HR Analytics Summit.</p>

<p>This year, the HR Analytics Summit begins the night before.</p>

<div class="info-box">
  <strong>{{socialName}}</strong><br>
  {{socialVenue}}<br>
  {{socialDate}}<br>
  From {{socialTime}}
</div>

<p>Just two minutes from Liverpool Street station and a short walk from 155 Bishopsgate, the evening is an opportunity to:</p>

<ul>
  <li>Meet fellow attendees and speakers before the Summit begins</li>
  <li>Start conversations in a relaxed setting</li>
  <li>Build some early connections and arrive the following morning with familiar faces</li>
  <li>Enjoy artisan pizza and complimentary drinks</li>
</ul>

<p style="text-align:center;margin:28px 0;">
  <a href="{{socialDetailsUrl}}" style="display:inline-block;background:#E74F3E;color:#fff;padding:13px 28px;border-radius:6px;text-decoration:none;font-weight:700;">Explore the Community Social</a>
</p>

{{socialCalendarLinks}}

<p>Your place is complimentary as a Summit attendee, but capacity is limited and advance registration is essential.</p>

<p>If you'd like to join us, simply reply to this email and let me know about any dietary requirements. If you have none, please reply with "none" so we can plan accurately.</p>

<p>We'll confirm your place by return email.</p>

<p>Looking forward to seeing you there.</p>

<p>Best,<br>
<strong>Douglas</strong></p>
`;

const DEFAULT_SPONSOR_WELCOME_SUBJECT =
  "HR Analytics Summit 2026 | {{company}} sponsor welcome and workspace";

const DEFAULT_SPONSOR_WELCOME_BODY = `
<h2>Welcome to HR Analytics Summit 2026</h2>
<p>Hi {{firstName}},</p>
<p>It is great to have the <strong>{{company}}</strong> team joining us as a {{packageLabel}} sponsor.</p>
<p>I have brought your passes, sponsor team, content, assets and logistics together in one private workspace. It shows what we have received, what is still needed and any deadlines, so you do not need to keep track of a long email thread.</p>
<p style="text-align:center;margin:28px 0;"><a href="{{workspaceUrl}}" style="display:inline-block;background:#e74f3e;color:#fff;padding:13px 26px;border-radius:6px;text-decoration:none;font-weight:700;">Open your sponsor workspace</a></p>
<h3>Your passes</h3>
<div class="info-box"><strong>Private VIP People & Workforce passes</strong><br>Code: <strong>{{vipCode}}</strong><br>Allocation: {{vipAllocation}}<br>Maximum per booking: {{vipMaxPerBooking}}<br><a href="{{vipUrl}}">Open the VIP registration link</a></div>
<div class="info-box" style="margin-top:16px;"><strong>Public Workforce discount</strong><br>Code: <strong>{{publicCode}}</strong><br>Discount: 20% after any group discount<br><a href="{{publicUrl}}">Open the public registration link</a></div>
<h3>Your sponsor team</h3>
<p>You have <strong>{{staffAllocation}}</strong> sponsor staff places. Please register each person in the workspace once their details are confirmed, including whether they will join the Community Social and any dietary or accessibility information.</p>
<h3>Content, assets and logistics</h3>
<p>Any session, speaker, slides, artwork or logistics actions included in your package are listed in the workspace. Where a session is included, you can submit the title, a concise description, presenter details, headshot and up to three takeaways there.</p>
<p>Please open the workspace, check the actions and confirm any logistics documents once reviewed. If you need more passes or anything is unclear, you can send us a request directly from the workspace.</p>
<p>Thanks,<br><strong>Douglas</strong></p>
`;

const DEFAULT_SPONSOR_STAFF_SUBJECT =
  "Your HR Analytics Summit 2026 sponsor staff registration is confirmed";

const DEFAULT_SPONSOR_STAFF_BODY = `
<h2>Your place is confirmed</h2>
<p>Hi {{firstName}},</p>
<p>You have been registered as part of the <strong>{{company}}</strong> sponsor team for <strong>{{eventName}}</strong>.</p>
<div class="info-box"><strong>Date:</strong> {{eventDate}}<br><strong>Venue:</strong> {{eventVenue}}</div>
<p>There is nothing to pay and no invoice or receipt is needed. If any details change, your sponsor contact can update them in the sponsor workspace.</p>
<div class="info-box"><strong>Badge scanning and sponsor leads</strong><br>At the event, sponsors may scan the QR on your badge to save your name, job title, company and work email as a lead. The QR itself contains only an attendee reference. Scanning is optional. Contact the HR Analytics Summit team if you want your badge excluded from sponsor scanning.</div>
<p>We look forward to seeing you there.</p>
<p>Best,<br><strong>The HR Analytics Summit team</strong></p>
`;

const DEFAULT_DISCOUNT_TIERS = [
  { passType: "single" as const, minQuantity: 4, discountPercent: "10", label: "4+ passes" },
  { passType: "single" as const, minQuantity: 8, discountPercent: "15", label: "8+ passes" },
  { passType: "single" as const, minQuantity: 12, discountPercent: "20", label: "12+ passes" },
  {
    passType: "business" as const,
    minQuantity: 2,
    discountPercent: "10",
    label: "2+ Business Passes",
  },
  {
    passType: "business" as const,
    minQuantity: 5,
    discountPercent: "15",
    label: "5+ Business Passes",
  },
];

export async function seed() {
  try {
    const existing = await db
      .select()
      .from(emailTemplatesTable)
      .where(eq(emailTemplatesTable.type, "welcome"));

    if (existing.length === 0) {
      await db.insert(emailTemplatesTable).values({
        type: "welcome",
        subject: DEFAULT_WELCOME_SUBJECT,
        htmlBody: DEFAULT_WELCOME_BODY,
      });
      logger.info("Seeded welcome email template");
    } else {
      logger.debug("Welcome email template already present, skipping seed");
    }

    // Seed confirmation email template (insert-only; never overwrite admin edits)
    const existingConfirmation = await db
      .select()
      .from(emailTemplatesTable)
      .where(eq(emailTemplatesTable.type, "confirmation"));

    if (existingConfirmation.length === 0) {
      await db.insert(emailTemplatesTable).values({
        type: "confirmation",
        subject: DEFAULT_CONFIRMATION_SUBJECT,
        htmlBody: DEFAULT_CONFIRMATION_BODY,
      });
      logger.info("Seeded confirmation email template");
    } else {
      logger.debug("Confirmation email template already present, skipping seed");
    }

    // This template is available for manual sends only. It is intentionally
    // not part of the automatic post-booking email sequence.
    const existingCommunitySocial = await db
      .select()
      .from(emailTemplatesTable)
      .where(eq(emailTemplatesTable.type, "community_social"));

    if (existingCommunitySocial.length === 0) {
      await db.insert(emailTemplatesTable).values({
        type: "community_social",
        subject: DEFAULT_COMMUNITY_SOCIAL_SUBJECT,
        htmlBody: DEFAULT_COMMUNITY_SOCIAL_BODY,
      });
      logger.info("Seeded Community Social email template");
    } else {
      logger.debug("Community Social email template already present, skipping seed");
    }

    const sponsorTemplates = [
      {
        type: "sponsor_welcome" as const,
        subject: DEFAULT_SPONSOR_WELCOME_SUBJECT,
        htmlBody: DEFAULT_SPONSOR_WELCOME_BODY,
      },
      {
        type: "sponsor_staff" as const,
        subject: DEFAULT_SPONSOR_STAFF_SUBJECT,
        htmlBody: DEFAULT_SPONSOR_STAFF_BODY,
      },
    ];
    for (const sponsorTemplate of sponsorTemplates) {
      const [existingSponsorTemplate] = await db
        .select({ id: emailTemplatesTable.id })
        .from(emailTemplatesTable)
        .where(eq(emailTemplatesTable.type, sponsorTemplate.type));
      if (!existingSponsorTemplate) {
        await db.insert(emailTemplatesTable).values(sponsorTemplate);
        logger.info({ type: sponsorTemplate.type }, "Seeded sponsor email template");
      }
    }

    const existingTiers = await db.select().from(discountTiersTable);
    if (existingTiers.length === 0) {
      await db.insert(discountTiersTable).values(DEFAULT_DISCOUNT_TIERS);
      logger.info("Seeded default discount tiers");
    }

    const existingPasses = await db.select().from(passConfigTable);
    if (existingPasses.length === 0) {
      await db.insert(passConfigTable).values([
        {
          passType: "single",
          currentPrice: "199.00",
          originalPrice: "429.00",
          pricingPeriodName: "Super Early Bird",
          benefits: [
            "Conference Sessions",
            "Networking Sessions",
            "Happy Hour Networking",
            "Personalised Agenda",
            "Access to Pre-Event Social",
            "Exhibition Hall",
            "Award-winning Food & Drink",
            "On-Demand Recordings",
            "Additional Content Access",
            "Presentation Slides",
            "Post-Event Content",
          ],
          extraBenefits: [],
        },
        {
          passType: "business",
          currentPrice: "499.00",
          originalPrice: "999.00",
          pricingPeriodName: "Super Early Bird",
          benefits: [
            "Conference Sessions",
            "Networking Sessions",
            "Happy Hour with Entertainment",
            "Exhibition Hall",
            "Award-winning Food & Drink",
            "On-Demand Recordings",
            "Additional Content Access",
            "Presentation Slides",
            "Post-Event Content",
          ],
          extraBenefits: ["Exclusive Attendee Report", "Company Branding at the Summit"],
        },
      ]);
      logger.info("Seeded default pass config");
    }
  } catch (err) {
    logger.error({ err }, "Seed failed");
  }
}
