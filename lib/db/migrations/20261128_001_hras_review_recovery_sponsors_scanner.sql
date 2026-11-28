-- Additive HRAS review migration.
-- This is a versioned, review-only migration. It is never called by application startup.
-- Existing bookings are retained; event_key receives the current HRAS 2026 value.

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS event_key TEXT NOT NULL DEFAULT 'hras-2026';

DO $$ BEGIN
  CREATE TYPE hras_sponsor_status AS ENUM ('draft', 'active', 'paused', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_sponsor_member_role AS ENUM ('coordinator', 'rep');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_sponsor_contact_role AS ENUM ('primary', 'onsite', 'billing', 'other');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_sponsor_staff_status AS ENUM ('awaiting_details', 'confirmed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_sponsor_request_status AS ENUM ('pending', 'approved', 'declined');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_sponsor_session_status AS ENUM ('draft', 'submitted', 'changes_requested', 'approved');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_sponsor_asset_status AS ENUM ('pending_review', 'approved', 'changes_requested', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_sponsor_task_status AS ENUM ('not_started', 'in_progress', 'complete', 'overdue');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_scanner_event_kind AS ENUM ('scan', 'note');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_payment_attempt_status AS ENUM (
    'started', 'provider_pending', 'succeeded', 'failed', 'uncertain', 'reconciliation_required'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE hras_stripe_webhook_status AS ENUM (
    'processing', 'processed', 'retryable', 'reconciliation_required'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS hras_sponsor_packages (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  asset_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_packages_name_uniq
  ON hras_sponsor_packages(name);

CREATE TABLE IF NOT EXISTS hras_sponsor_package_passes (
  id SERIAL PRIMARY KEY,
  package_id INTEGER NOT NULL REFERENCES hras_sponsor_packages(id) ON DELETE CASCADE,
  pass_label TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_package_passes_package_idx
  ON hras_sponsor_package_passes(package_id);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_package_passes_label_uniq
  ON hras_sponsor_package_passes(package_id, pass_label);

CREATE TABLE IF NOT EXISTS hras_sponsor_package_sessions (
  id SERIAL PRIMARY KEY,
  package_id INTEGER NOT NULL REFERENCES hras_sponsor_packages(id) ON DELETE CASCADE,
  session_type TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_package_sessions_package_idx
  ON hras_sponsor_package_sessions(package_id);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_package_sessions_type_uniq
  ON hras_sponsor_package_sessions(package_id, session_type);

CREATE TABLE IF NOT EXISTS hras_sponsors (
  id SERIAL PRIMARY KEY,
  company TEXT NOT NULL,
  package_id INTEGER REFERENCES hras_sponsor_packages(id) ON DELETE SET NULL,
  status hras_sponsor_status NOT NULL DEFAULT 'draft',
  access_version INTEGER NOT NULL DEFAULT 1,
  share_leads_with_team BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsors_status_idx ON hras_sponsors(status);
CREATE INDEX IF NOT EXISTS hras_sponsors_company_idx ON hras_sponsors(company);

CREATE TABLE IF NOT EXISTS hras_sponsor_contacts (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  role hras_sponsor_contact_role NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  job_title TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_contacts_sponsor_idx
  ON hras_sponsor_contacts(sponsor_id);

CREATE TABLE IF NOT EXISTS hras_sponsor_members (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  staff_id INTEGER,
  role hras_sponsor_member_role NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  scanner_credit INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  access_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_members_sponsor_idx
  ON hras_sponsor_members(sponsor_id);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_members_email_uniq
  ON hras_sponsor_members(sponsor_id, email);

CREATE TABLE IF NOT EXISTS hras_sponsor_invites (
  id TEXT PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES hras_sponsor_members(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_invites_sponsor_idx
  ON hras_sponsor_invites(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_invites_member_idx
  ON hras_sponsor_invites(member_id);

CREATE TABLE IF NOT EXISTS hras_sponsor_pass_entitlements (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  pass_label TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  package_quantity INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_pass_entitlements_sponsor_idx
  ON hras_sponsor_pass_entitlements(sponsor_id);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_pass_entitlements_uniq
  ON hras_sponsor_pass_entitlements(sponsor_id, pass_label);

CREATE TABLE IF NOT EXISTS hras_sponsor_staff (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  entitlement_id INTEGER NOT NULL REFERENCES hras_sponsor_pass_entitlements(id) ON DELETE RESTRICT,
  member_id INTEGER REFERENCES hras_sponsor_members(id) ON DELETE SET NULL,
  first_name TEXT,
  last_name TEXT,
  email TEXT,
  company TEXT,
  job_title TEXT,
  dietary_requirements TEXT,
  status hras_sponsor_staff_status NOT NULL DEFAULT 'awaiting_details',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_staff_sponsor_idx ON hras_sponsor_staff(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_staff_entitlement_idx ON hras_sponsor_staff(entitlement_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_staff_member_idx ON hras_sponsor_staff(member_id);

CREATE TABLE IF NOT EXISTS hras_sponsor_pass_requests (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  pass_label TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  reason TEXT NOT NULL,
  status hras_sponsor_request_status NOT NULL DEFAULT 'pending',
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_pass_requests_sponsor_idx
  ON hras_sponsor_pass_requests(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_pass_requests_status_idx
  ON hras_sponsor_pass_requests(status);

CREATE TABLE IF NOT EXISTS hras_sponsor_session_entitlements (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  session_type TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_session_entitlements_sponsor_idx
  ON hras_sponsor_session_entitlements(sponsor_id);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_session_entitlements_uniq
  ON hras_sponsor_session_entitlements(sponsor_id, session_type);

CREATE TABLE IF NOT EXISTS hras_sponsor_sessions (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  entitlement_id INTEGER NOT NULL REFERENCES hras_sponsor_session_entitlements(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  session_type TEXT NOT NULL,
  format TEXT,
  description TEXT,
  status hras_sponsor_session_status NOT NULL DEFAULT 'draft',
  deadline TIMESTAMPTZ,
  review_note TEXT,
  approved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_sessions_sponsor_idx ON hras_sponsor_sessions(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_sessions_entitlement_idx
  ON hras_sponsor_sessions(entitlement_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_sessions_status_idx ON hras_sponsor_sessions(status);

CREATE TABLE IF NOT EXISTS hras_sponsor_presenters (
  id SERIAL PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES hras_sponsor_sessions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT,
  job_title TEXT,
  biography TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_presenters_session_idx
  ON hras_sponsor_presenters(session_id);

CREATE TABLE IF NOT EXISTS hras_sponsor_assets (
  id TEXT PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  uploaded_by_member_id INTEGER REFERENCES hras_sponsor_members(id) ON DELETE SET NULL,
  session_id INTEGER REFERENCES hras_sponsor_sessions(id) ON DELETE SET NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  status hras_sponsor_asset_status NOT NULL DEFAULT 'pending_review',
  review_note TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_assets_sponsor_idx ON hras_sponsor_assets(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_assets_session_idx ON hras_sponsor_assets(session_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_assets_status_idx ON hras_sponsor_assets(status);

CREATE TABLE IF NOT EXISTS hras_sponsor_tasks (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  task_key TEXT NOT NULL,
  label TEXT NOT NULL,
  due_at TIMESTAMPTZ,
  status hras_sponsor_task_status NOT NULL DEFAULT 'not_started',
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_tasks_sponsor_idx ON hras_sponsor_tasks(sponsor_id);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_tasks_key_uniq
  ON hras_sponsor_tasks(sponsor_id, task_key);

CREATE TABLE IF NOT EXISTS hras_sponsor_activity (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  actor_member_id INTEGER REFERENCES hras_sponsor_members(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_activity_sponsor_idx
  ON hras_sponsor_activity(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_activity_created_idx
  ON hras_sponsor_activity(created_at);

CREATE TABLE IF NOT EXISTS hras_attendee_badges (
  id SERIAL PRIMARY KEY,
  attendee_id INTEGER NOT NULL REFERENCES attendees(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  badge_code TEXT NOT NULL UNIQUE,
  disabled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS hras_attendee_badges_attendee_event_uniq
  ON hras_attendee_badges(attendee_id, event_key);
CREATE INDEX IF NOT EXISTS hras_attendee_badges_event_idx ON hras_attendee_badges(event_key);

CREATE TABLE IF NOT EXISTS hras_sponsor_scanner_devices (
  id TEXT PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES hras_sponsor_members(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  access_version INTEGER NOT NULL DEFAULT 1,
  revoked_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_scanner_devices_sponsor_idx
  ON hras_sponsor_scanner_devices(sponsor_id);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_scanner_devices_member_uniq
  ON hras_sponsor_scanner_devices(member_id);

CREATE TABLE IF NOT EXISTS hras_sponsor_leads (
  id SERIAL PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  attendee_id INTEGER NOT NULL REFERENCES attendees(id) ON DELETE CASCADE,
  first_scanned_by_member_id INTEGER NOT NULL REFERENCES hras_sponsor_members(id) ON DELETE RESTRICT,
  first_scanned_at TIMESTAMPTZ NOT NULL,
  last_scanned_at TIMESTAMPTZ NOT NULL,
  scan_count INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS hras_sponsor_leads_sponsor_attendee_uniq
  ON hras_sponsor_leads(sponsor_id, attendee_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_leads_sponsor_idx ON hras_sponsor_leads(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_leads_first_rep_idx
  ON hras_sponsor_leads(first_scanned_by_member_id);

CREATE TABLE IF NOT EXISTS hras_sponsor_lead_scan_events (
  id TEXT PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES hras_sponsor_members(id) ON DELETE RESTRICT,
  attendee_id INTEGER NOT NULL REFERENCES attendees(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_lead_scan_events_sponsor_idx
  ON hras_sponsor_lead_scan_events(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_lead_scan_events_member_idx
  ON hras_sponsor_lead_scan_events(member_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_lead_scan_events_attendee_idx
  ON hras_sponsor_lead_scan_events(attendee_id);

CREATE TABLE IF NOT EXISTS hras_sponsor_lead_notes (
  id TEXT PRIMARY KEY,
  sponsor_id INTEGER NOT NULL REFERENCES hras_sponsors(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES hras_sponsor_members(id) ON DELETE RESTRICT,
  attendee_id INTEGER NOT NULL REFERENCES attendees(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hras_sponsor_lead_notes_sponsor_idx
  ON hras_sponsor_lead_notes(sponsor_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_lead_notes_member_idx
  ON hras_sponsor_lead_notes(member_id);
CREATE INDEX IF NOT EXISTS hras_sponsor_lead_notes_attendee_idx
  ON hras_sponsor_lead_notes(attendee_id);

CREATE TABLE IF NOT EXISTS hras_payment_attempts (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  event_key TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  status hras_payment_attempt_status NOT NULL DEFAULT 'started',
  provider_object_id TEXT,
  result JSONB,
  error_code TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS hras_payment_attempts_booking_idx
  ON hras_payment_attempts(booking_id);
CREATE INDEX IF NOT EXISTS hras_payment_attempts_provider_object_idx
  ON hras_payment_attempts(provider_object_id);

CREATE TABLE IF NOT EXISTS hras_stripe_webhook_events (
  stripe_event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  event_key TEXT,
  status hras_stripe_webhook_status NOT NULL DEFAULT 'processing',
  attempt_count INTEGER NOT NULL DEFAULT 1,
  last_error TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS hras_stripe_webhook_events_booking_idx
  ON hras_stripe_webhook_events(booking_id);
CREATE INDEX IF NOT EXISTS hras_stripe_webhook_events_status_idx
  ON hras_stripe_webhook_events(status);
