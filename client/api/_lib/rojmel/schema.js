import { query } from '../db.js';

// Rojmel's own tables (rj_*): a double-entry book (vouchers + entries) under a daily cash book. Nothing here touches the pump app's tables.
// Rules enforced IN THE DATABASE (not only in the API):
//   - a voucher's debits equal its credits (deferred constraint trigger)
//   - posted vouchers/entries can never be updated or deleted (corrections are reversal vouchers)
//   - nothing can be posted on a locked day or inside a locked period
//   - row-level security on business_id (needs a database role without BYPASSRLS; the API also filters by business in every query)
const TABLES = ['rj_businesses', 'rj_memberships', 'rj_account_groups', 'rj_accounts', 'rj_vouchers', 'rj_entries', 'rj_approvals', 'rj_day_close', 'rj_period_lock', 'rj_comments', 'rj_recurring', 'rj_audit_log'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS rj_businesses (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'other',
  language TEXT NOT NULL DEFAULT 'en',
  financial_year_start DATE,
  gst_enabled BOOLEAN NOT NULL DEFAULT false,
  approval_limit NUMERIC(14,2),
  day_close_reminder_time TEXT,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rj_users (
  id SERIAL PRIMARY KEY,
  phone TEXT NOT NULL,
  name TEXT NOT NULL,
  language TEXT,
  pin_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS rj_users_phone_idx ON rj_users (phone);
CREATE TABLE IF NOT EXISTS rj_memberships (
  user_id INT NOT NULL REFERENCES rj_users(id),
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  role TEXT NOT NULL CHECK (role IN ('owner','manager','staff','ca')),
  active BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, business_id)
);
CREATE TABLE IF NOT EXISTS rj_account_groups (
  id SERIAL PRIMARY KEY,
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  name TEXT NOT NULL,
  nature TEXT NOT NULL CHECK (nature IN ('asset','liability','income','expense','capital')),
  tally_name TEXT,
  UNIQUE (business_id, name)
);
CREATE TABLE IF NOT EXISTS rj_accounts (
  id SERIAL PRIMARY KEY,
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cash','bank','customer','supplier','staff','expense','income','owner','loan')),
  group_id INT NOT NULL REFERENCES rj_account_groups(id),
  system_key TEXT,
  opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  opening_date DATE,
  phone TEXT, gstin TEXT, pan TEXT,
  credit_limit NUMERIC(14,2),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE rj_accounts ADD COLUMN IF NOT EXISTS account_no TEXT;
ALTER TABLE rj_accounts ADD COLUMN IF NOT EXISTS ifsc TEXT;
ALTER TABLE rj_accounts ADD COLUMN IF NOT EXISTS branch TEXT;
ALTER TABLE rj_accounts ADD COLUMN IF NOT EXISTS photo_url TEXT;
ALTER TABLE rj_accounts ADD COLUMN IF NOT EXISTS note TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS rj_accounts_name_idx ON rj_accounts (business_id, lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS rj_accounts_key_idx ON rj_accounts (business_id, system_key) WHERE system_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS rj_vouchers (
  id UUID PRIMARY KEY,
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  date DATE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('receipt','payment','contra','sales','purchase','journal')),
  type TEXT,
  narration TEXT,
  mode TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  source_ref TEXT,
  bill_no TEXT, bill_date DATE, photo_url TEXT,
  created_by INT REFERENCES rj_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_ca_entry BOOLEAN NOT NULL DEFAULT false,
  reversed_of UUID REFERENCES rj_vouchers(id),
  reversal_reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS rj_vouchers_src_idx ON rj_vouchers (business_id, source, source_ref) WHERE source_ref IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rj_vouchers_rev_idx ON rj_vouchers (reversed_of) WHERE reversed_of IS NOT NULL;
CREATE INDEX IF NOT EXISTS rj_vouchers_day_idx ON rj_vouchers (business_id, date);
CREATE TABLE IF NOT EXISTS rj_entries (
  id SERIAL PRIMARY KEY,
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  voucher_id UUID NOT NULL REFERENCES rj_vouchers(id),
  account_id INT NOT NULL REFERENCES rj_accounts(id),
  debit NUMERIC(14,2) NOT NULL DEFAULT 0,
  credit NUMERIC(14,2) NOT NULL DEFAULT 0,
  tax_type TEXT, tax_amount NUMERIC(14,2),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);
CREATE INDEX IF NOT EXISTS rj_entries_voucher_idx ON rj_entries (voucher_id);
CREATE INDEX IF NOT EXISTS rj_entries_account_idx ON rj_entries (account_id);
CREATE TABLE IF NOT EXISTS rj_approvals (
  voucher_id UUID PRIMARY KEY REFERENCES rj_vouchers(id),
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by INT REFERENCES rj_users(id),
  decided_at TIMESTAMPTZ,
  note TEXT
);
CREATE TABLE IF NOT EXISTS rj_day_close (
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  date DATE NOT NULL,
  expected_cash NUMERIC(14,2),
  counted_cash NUMERIC(14,2),
  difference NUMERIC(14,2),
  reason TEXT,
  denominations JSONB,
  counted_by INT REFERENCES rj_users(id),
  counted_at TIMESTAMPTZ,
  adjust_voucher UUID REFERENCES rj_vouchers(id),
  locked_by INT REFERENCES rj_users(id),
  locked_at TIMESTAMPTZ,
  reopened_by INT REFERENCES rj_users(id),
  reopen_reason TEXT,
  PRIMARY KEY (business_id, date)
);
CREATE TABLE IF NOT EXISTS rj_period_lock (
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  period_end_date DATE NOT NULL,
  locked_by INT REFERENCES rj_users(id),
  locked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, period_end_date)
);
CREATE TABLE IF NOT EXISTS rj_comments (
  id SERIAL PRIMARY KEY,
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  voucher_id UUID REFERENCES rj_vouchers(id),
  author_id INT REFERENCES rj_users(id),
  body TEXT NOT NULL,
  resolved BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rj_recurring (
  id SERIAL PRIMARY KEY,
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  template JSONB NOT NULL,
  schedule TEXT NOT NULL,
  next_date DATE NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS rj_audit_log (
  id SERIAL PRIMARY KEY,
  business_id INT NOT NULL REFERENCES rj_businesses(id),
  user_id INT REFERENCES rj_users(id),
  action TEXT NOT NULL,
  voucher_id UUID,
  before JSONB, after JSONB,
  reason TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rj_audit_idx ON rj_audit_log (business_id, at DESC);

CREATE OR REPLACE FUNCTION rj_frozen() RETURNS trigger AS $f$
BEGIN
  -- the only way a posted entry goes away: a PIN-checked delete in the API, which sets app.allow_delete for that one transaction. Updates are never allowed.
  IF TG_OP = 'DELETE' AND current_setting('app.allow_delete', true) = '1' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Posted entries cannot be changed. Delete the entry with the PIN instead.';
END $f$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS rj_vouchers_frozen ON rj_vouchers;
CREATE TRIGGER rj_vouchers_frozen BEFORE UPDATE OR DELETE ON rj_vouchers FOR EACH ROW EXECUTE FUNCTION rj_frozen();
DROP TRIGGER IF EXISTS rj_entries_frozen ON rj_entries;
CREATE TRIGGER rj_entries_frozen BEFORE UPDATE OR DELETE ON rj_entries FOR EACH ROW EXECUTE FUNCTION rj_frozen();

CREATE OR REPLACE FUNCTION rj_balanced() RETURNS trigger AS $f$
DECLARE d NUMERIC; c NUMERIC;
BEGIN
  SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0) INTO d, c FROM rj_entries WHERE voucher_id = NEW.voucher_id;
  IF d <> c THEN RAISE EXCEPTION 'Voucher is not balanced (debit % and credit %)', d, c; END IF;
  RETURN NULL;
END $f$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS rj_entries_balanced ON rj_entries;
CREATE CONSTRAINT TRIGGER rj_entries_balanced AFTER INSERT ON rj_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rj_balanced();

CREATE OR REPLACE FUNCTION rj_day_open() RETURNS trigger AS $f$
BEGIN
  IF EXISTS (SELECT 1 FROM rj_day_close WHERE business_id = NEW.business_id AND date = NEW.date AND locked_at IS NOT NULL) THEN
    RAISE EXCEPTION 'This day is locked. The owner has to reopen it first.'; END IF;
  IF EXISTS (SELECT 1 FROM rj_period_lock WHERE business_id = NEW.business_id AND period_end_date >= NEW.date) THEN
    RAISE EXCEPTION 'This period is locked.'; END IF;
  RETURN NEW;
END $f$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS rj_vouchers_open ON rj_vouchers;
CREATE TRIGGER rj_vouchers_open BEFORE INSERT ON rj_vouchers FOR EACH ROW EXECUTE FUNCTION rj_day_open();
`;

// row-level security: a row is visible only when the session says it is working for that business (set per transaction) or is the non-tenant "admin" scope (sign-in, onboarding)
const RLS = TABLES.map((t) => {
  const col = t === 'rj_businesses' ? 'id' : 'business_id';
  return `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rj_tenant ON ${t};
CREATE POLICY rj_tenant ON ${t} USING (${col} = NULLIF(current_setting('app.biz', true), '')::int OR current_setting('app.admin', true) = '1')
  WITH CHECK (${col} = NULLIF(current_setting('app.biz', true), '')::int OR current_setting('app.admin', true) = '1');`;
}).join('\n');

let ready;
export const initRojmel = () => (ready ||= query(SCHEMA + '\n' + RLS).catch((e) => { ready = null; throw e; }));
