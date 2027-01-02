import pg from 'pg';
import crypto from 'crypto';

let pool, ready;

// Parse DATABASE_URL ourselves so a password containing @ # / ? % etc. still works (split at the LAST @).
export function dbConfig(url = process.env.DATABASE_URL) {
  const m = /^postgres(?:ql)?:\/\/([^:@\/]+):(.*)@([^@\/?#]+?)(?::(\d+))?\/([^?]*)(?:\?.*)?$/.exec(String(url || '').trim());
  if (!m) return null;
  const dec = (v) => { try { return decodeURIComponent(v); } catch { return v; } };
  return { user: dec(m[1]), password: dec(m[2]), host: m[3], port: Number(m[4] || 5432), database: m[5] || 'postgres' };
}

const getPool = () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set in Vercel');
  const cfg = dbConfig();
  if (!cfg) throw new Error('DATABASE_URL is not in the form postgresql://user:password@host:port/database');
  return (pool ||= new pg.Pool({ ...cfg, ssl: { rejectUnauthorized: false }, max: 3 }));
};
const real = (text, params) => getPool().query(text, params);
export const query = (text, params) => (globalThis.__queryOverride || real)(text, params);   // override is used by tests only

// One transaction on ONE connection: fn gets a query function bound to it (used by Rojmel, which needs BEGIN ... COMMIT and per-transaction settings).
export async function tx(fn) {
  if (globalThis.__queryOverride) {                       // tests: a single in-process database, used one request at a time
    await query('BEGIN');
    try { const r = await fn((t, p) => query(t, p)); await query('COMMIT'); return r; }
    catch (e) { await query('ROLLBACK').catch(() => {}); throw e; }
  }
  const c = await getPool().connect();
  try { await c.query('BEGIN'); const r = await fn((t, p) => c.query(t, p)); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS photo TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS customers_name_idx ON customers (lower(name));
CREATE TABLE IF NOT EXISTS ledger (
  id SERIAL PRIMARY KEY,
  customer_id INT NOT NULL REFERENCES customers(id),
  kind TEXT NOT NULL CHECK (kind IN ('debt','payment')),
  fuel TEXT,
  litres NUMERIC(12,3),
  rate NUMERIC(10,2),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method TEXT,
  vehicle TEXT,
  note TEXT,
  by_role TEXT NOT NULL,
  client_id TEXT UNIQUE,
  voided BOOLEAN NOT NULL DEFAULT false,
  void_reason TEXT,
  voided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_customer_idx ON ledger (customer_id, created_at DESC);
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS shift_id INT;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS entered_in TEXT;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS photo2 TEXT;      -- the second proof photo of a credit entry (first: the person who took it, second: how much he filled)
ALTER TABLE customers ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS pinned_owner BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS pinned_manager BOOLEAN NOT NULL DEFAULT false;
UPDATE customers SET pinned_owner = true, pinned = false WHERE pinned;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS confirmed_by TEXT;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS ledger_edits (
  id SERIAL PRIMARY KEY,
  ledger_id INT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  role TEXT,
  before JSONB,
  after JSONB
);

CREATE TABLE IF NOT EXISTS workers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'salesperson',
  phone TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS workers_name_idx ON workers (lower(name));

CREATE TABLE IF NOT EXISTS shifts (
  id SERIAL PRIMARY KEY,
  shift_date DATE NOT NULL,
  shift_no INT NOT NULL CHECK (shift_no IN (1,2)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','locked')),
  rates JSONB NOT NULL,
  price_changed BOOLEAN NOT NULL DEFAULT false,
  prices_confirmed BOOLEAN NOT NULL DEFAULT false,
  opened_by TEXT,
  locked_by TEXT,
  locked_at TIMESTAMPTZ,
  summary JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shift_date, shift_no)
);
CREATE TABLE IF NOT EXISTS shift_meters (
  shift_id INT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  nozzle_id INT NOT NULL,
  opening NUMERIC(14,3),
  closing NUMERIC(14,3),
  worker_id INT REFERENCES workers(id),
  source TEXT,
  PRIMARY KEY (shift_id, nozzle_id)
);
CREATE TABLE IF NOT EXISTS shift_dips (
  shift_id INT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  tank TEXT NOT NULL,
  dip NUMERIC(8,2),
  litres NUMERIC(12,2),
  opening_litres NUMERIC(12,2),
  source TEXT,
  PRIMARY KEY (shift_id, tank)
);
CREATE TABLE IF NOT EXISTS shift_receipts (
  id SERIAL PRIMARY KEY,
  shift_id INT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  tank TEXT NOT NULL,
  litres NUMERIC(12,2) NOT NULL CHECK (litres > 0),
  note TEXT
);
CREATE TABLE IF NOT EXISTS shift_extras (
  id SERIAL PRIMARY KEY,
  shift_id INT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  worker_id INT REFERENCES workers(id)
);
CREATE TABLE IF NOT EXISTS shift_audit (
  id SERIAL PRIMARY KEY,
  shift_id INT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  role TEXT,
  action TEXT NOT NULL,
  reason TEXT,
  snapshot JSONB
);
CREATE TABLE IF NOT EXISTS dip_charts (
  tank TEXT NOT NULL,
  dip NUMERIC(8,2) NOT NULL,
  litres NUMERIC(12,2) NOT NULL,
  PRIMARY KEY (tank, dip)
);
ALTER TABLE dip_charts ADD COLUMN IF NOT EXISTS diff NUMERIC(10,3);
CREATE TABLE IF NOT EXISTS pumps (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  owner_name TEXT,
  phone TEXT,
  address TEXT,
  city TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pump_machines (
  id SERIAL PRIMARY KEY,
  pump_id INT NOT NULL REFERENCES pumps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pump_tanks (
  id SERIAL PRIMARY KEY,
  pump_id INT NOT NULL REFERENCES pumps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  fuel TEXT NOT NULL,
  capacity_litres NUMERIC(12,2)
);
CREATE TABLE IF NOT EXISTS pump_meters (
  id SERIAL PRIMARY KEY,
  pump_id INT NOT NULL REFERENCES pumps(id) ON DELETE CASCADE,
  machine_id INT NOT NULL REFERENCES pump_machines(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  fuel TEXT NOT NULL,
  tank_id INT REFERENCES pump_tanks(id) ON DELETE SET NULL,
  position INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pump_users (
  id SERIAL PRIMARY KEY,
  pump_id INT NOT NULL REFERENCES pumps(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','worker')),
  name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login TIMESTAMPTZ
);
ALTER TABLE pumps ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;
-- machine setup (admin "Add machine"): products sold, machines with a layout, and their nozzles. Changes apply from the next shift: rows carry an effective-from date.
CREATE TABLE IF NOT EXISTS pump_products (
  id SERIAL PRIMARY KEY,
  pump_id INT NOT NULL REFERENCES pumps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  base_type TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Litres',
  rate NUMERIC(12,2),
  tank_required BOOLEAN NOT NULL DEFAULT true,
  is_custom BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS pump_products_name ON pump_products (pump_id, lower(name));
CREATE TABLE IF NOT EXISTS pump_product_rates (
  id SERIAL PRIMARY KEY,
  product_id INT NOT NULL REFERENCES pump_products(id) ON DELETE CASCADE,
  rate NUMERIC(12,2) NOT NULL,
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE
);
ALTER TABLE pump_machines ADD COLUMN IF NOT EXISTS brand TEXT;
ALTER TABLE pump_machines ADD COLUMN IF NOT EXISTS layout_id TEXT;
ALTER TABLE pump_machines ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE pump_machines ADD COLUMN IF NOT EXISTS effective_from DATE NOT NULL DEFAULT CURRENT_DATE;
CREATE TABLE IF NOT EXISTS pump_nozzles (
  id SERIAL PRIMARY KEY,
  pump_id INT NOT NULL REFERENCES pumps(id) ON DELETE CASCADE,
  machine_id INT NOT NULL REFERENCES pump_machines(id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('A','B')),
  slot INT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  product_id INT REFERENCES pump_products(id) ON DELETE SET NULL,
  tank_id INT REFERENCES pump_tanks(id) ON DELETE SET NULL,
  has_own_meter BOOLEAN NOT NULL DEFAULT true,
  master_slot TEXT,
  opening_reading NUMERIC(14,3),
  active BOOLEAN NOT NULL DEFAULT true,
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (machine_id, side, slot)
);
CREATE TABLE IF NOT EXISTS collections (
  id SERIAL PRIMARY KEY,
  shift_date DATE NOT NULL,
  shift_no INT NOT NULL,
  worker_name TEXT NOT NULL,
  seq INT NOT NULL,
  notes JSONB NOT NULL DEFAULT '{}'::jsonb,
  other NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL,
  note TEXT,
  by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS collections_shift ON collections (shift_date, shift_no);
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS next_crew JSONB;
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS crew_default INT;
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS crew_att JSONB;
CREATE TABLE IF NOT EXISTS crew_settings (id INT PRIMARY KEY DEFAULT 1, day_count INT NOT NULL DEFAULT 2, night_count INT NOT NULL DEFAULT 2);
ALTER TABLE crew_settings ADD COLUMN IF NOT EXISTS rule JSONB;       -- who handles what: { mode: 'product' | 'machine', rows: [ { targets: [...] } ] }, row i = the i-th worker box
CREATE TABLE IF NOT EXISTS shift_attendance (id SERIAL, shift_id INT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE, worker_id INT NOT NULL REFERENCES workers(id), extra BOOLEAN NOT NULL DEFAULT false);
ALTER TABLE shift_attendance DROP CONSTRAINT IF EXISTS shift_attendance_pkey;           -- the same person may be in several boxes: every box is one row
ALTER TABLE shift_attendance ADD COLUMN IF NOT EXISTS id SERIAL;
CREATE TABLE IF NOT EXISTS attendance_log (id SERIAL PRIMARY KEY, shift_id INT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(), by_name TEXT, role TEXT, reason TEXT, before JSONB, after JSONB);
ALTER TABLE collections ADD COLUMN IF NOT EXISTS collected_at TIMESTAMPTZ;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS by_name TEXT;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS by_uid INT;
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS tallied_at TIMESTAMPTZ;
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS tallied_by TEXT;
CREATE TABLE IF NOT EXISTS shift_tally (
  id SERIAL PRIMARY KEY,
  shift_id INT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  worker_id INT,
  worker_name TEXT NOT NULL,
  needed NUMERIC(12,2) NOT NULL,
  handed NUMERIC(12,2),
  note TEXT,
  UNIQUE (shift_id, worker_name)
);
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS opening_source TEXT;
ALTER TABLE shift_dips ADD COLUMN IF NOT EXISTS opening_source TEXT;
ALTER TABLE shift_dips ADD COLUMN IF NOT EXISTS water_dip NUMERIC(8,2);      -- optional water dip (cm), shown in the Daily Sales Report
CREATE TABLE IF NOT EXISTS dsr_layouts (
  pump_id INT NOT NULL,
  owner_key TEXT NOT NULL,
  product TEXT NOT NULL,
  layout JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (pump_id, owner_key, product)
);
ALTER TABLE pump_nozzles ADD COLUMN IF NOT EXISTS meter_tag TEXT;      -- the tag printed on the dispenser display for this meter (e.g. 2N), used to know which meter a scan belongs to
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS test_is_default BOOLEAN NOT NULL DEFAULT true;      -- testing litres of this shift: as usual (default) or changed for the day
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS test_changed_by TEXT;
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS test_changed_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS testing_settings (pump_id INT PRIMARY KEY, default_litres NUMERIC(8,3) NOT NULL DEFAULT 5);
CREATE TABLE IF NOT EXISTS nozzle_shift_status (shift_id INT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE, nozzle_id INT NOT NULL, status TEXT NOT NULL CHECK (status IN ('in_use','not_in_use')), reason TEXT, set_by TEXT, set_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (shift_id, nozzle_id));
ALTER TABLE customers ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false;        -- true = an account that is not for credit (its name is in credit_exclusions)
CREATE TABLE IF NOT EXISTS credit_exclusions (name_lower TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS device_pins (user_id INT NOT NULL REFERENCES pump_users(id) ON DELETE CASCADE, device_id TEXT NOT NULL, pin_hash TEXT NOT NULL, fails INT NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (user_id, device_id));       -- a 4-digit PIN kept per person and per phone
ALTER TABLE device_pins ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;           -- 5 wrong PINs: wait a minute
ALTER TABLE pump_users ADD COLUMN IF NOT EXISTS pin_blocked BOOLEAN NOT NULL DEFAULT false;       -- 10 wrong PINs: a staff member needs the owner to reset the PIN
CREATE TABLE IF NOT EXISTS holidays (id SERIAL PRIMARY KEY, pump_id INT, hdate DATE NOT NULL, name TEXT NOT NULL, banks_closed BOOLEAN NOT NULL DEFAULT false);
ALTER TABLE holidays ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE holidays ADD COLUMN IF NOT EXISTS name_hi TEXT;
ALTER TABLE holidays ADD COLUMN IF NOT EXISTS name_mr TEXT;
ALTER TABLE holidays ADD COLUMN IF NOT EXISTS festival BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE holidays ADD COLUMN IF NOT EXISTS may_change BOOLEAN NOT NULL DEFAULT false;
DELETE FROM holidays a USING holidays b WHERE a.pump_id IS NULL AND b.pump_id IS NULL AND a.state = b.state AND a.hdate = b.hdate AND a.name = b.name AND a.id > b.id;       -- removes days that were loaded twice
CREATE UNIQUE INDEX IF NOT EXISTS holidays_state_day_uniq ON holidays (state, hdate, name) WHERE pump_id IS NULL;       -- and stops it happening again
CREATE TABLE IF NOT EXISTS holiday_years (state TEXT NOT NULL, year INT NOT NULL, PRIMARY KEY (state, year));       -- the lists that have been added (a year with no row = "Holiday list not added yet")
CREATE TABLE IF NOT EXISTS holiday_hidden (pump_id INT NOT NULL, holiday_id INT NOT NULL, PRIMARY KEY (pump_id, holiday_id));       -- state days a pump has removed or changed
CREATE TABLE IF NOT EXISTS tank_low (pump_id INT NOT NULL DEFAULT 0, tank_id TEXT NOT NULL, pct INT NOT NULL DEFAULT 15, PRIMARY KEY (pump_id, tank_id));
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS tally_signature TEXT;       -- the owner's finger signature when approving a shift
CREATE TABLE IF NOT EXISTS reminders (
  id SERIAL PRIMARY KEY, pump_id INT REFERENCES pumps(id) ON DELETE CASCADE, title TEXT NOT NULL, note TEXT,
  due_date DATE NOT NULL, due_time TEXT, repeat TEXT NOT NULL DEFAULT 'none', repeat_days INT, remind_before INT[] NOT NULL DEFAULT '{}',
  assigned_to TEXT NOT NULL DEFAULT 'owner', linked_customer_id INT REFERENCES customers(id) ON DELETE SET NULL, category TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','snoozed')), done_at TIMESTAMPTZ, done_by TEXT, snoozed_until TIMESTAMPTZ,
  created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), deleted_at TIMESTAMPTZ);
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS parent_id INT;
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS lock_show BOOLEAN NOT NULL DEFAULT false;       -- show the title on the lock screen (off = "1 private reminder")       -- the reminder this repeat was made from
CREATE INDEX IF NOT EXISTS reminders_pump_due ON reminders (pump_id, due_date) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS msg_templates (id SERIAL PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('statement','payment')), name TEXT NOT NULL, body TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT false, updated_by TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS test_litres NUMERIC(10,3) NOT NULL DEFAULT 0;     -- fuel taken out for testing (put back in the tank), counted as credit
CREATE TABLE IF NOT EXISTS test_defaults (nozzle_id INT PRIMARY KEY, litres NUMERIC(10,3) NOT NULL DEFAULT 0, set_by TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE shifts DROP CONSTRAINT IF EXISTS shifts_shift_no_check;     -- a pump can have 1 to 4 shifts a day (shift length is set under Machines)
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS reset_reason TEXT;
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS reset_by TEXT;
ALTER TABLE shift_meters ADD COLUMN IF NOT EXISTS reset_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS cash_counts (
  id SERIAL PRIMARY KEY,
  pump_id INT REFERENCES pumps(id) ON DELETE SET NULL,
  client_id TEXT UNIQUE,
  given_by_worker_id INT REFERENCES workers(id) ON DELETE SET NULL,
  given_by_name TEXT NOT NULL,
  counted_by_user_id INT,
  counted_by_name TEXT,
  denominations JSONB NOT NULL,
  total NUMERIC(12,2) NOT NULL CHECK (total > 0),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at TIMESTAMPTZ,
  cancelled_by TEXT,
  cancel_reason TEXT
);
ALTER TABLE cash_counts ADD COLUMN IF NOT EXISTS given_by_customer_id INT;       -- the owner can record cash from a creditor (a customer) too
ALTER TABLE cash_counts ADD COLUMN IF NOT EXISTS owner_only BOOLEAN NOT NULL DEFAULT false;       -- counts the owner added: shown to the owner only
ALTER TABLE cash_counts ADD COLUMN IF NOT EXISTS entry_id INT;
ALTER TABLE cash_counts ADD COLUMN IF NOT EXISTS entry_text TEXT;       -- 'Anil Lahane ₹31,460': the customer payment the owner created from this count
CREATE INDEX IF NOT EXISTS cash_counts_created ON cash_counts (created_at DESC);
`;

// Creates the tables on first use. The big script is run only when it has changed since the last time (its fingerprint is kept in the database),
// so a cold start costs two tiny queries instead of a hundred statements.
const SCHEMA_ID = crypto.createHash('sha1').update(SCHEMA).digest('hex');
async function ensureSchema() {
  try {
    await query('CREATE TABLE IF NOT EXISTS app_meta (k TEXT PRIMARY KEY, v TEXT)');
    const r = await query("SELECT v FROM app_meta WHERE k='schema'");
    if (r.rows[0] && r.rows[0].v === SCHEMA_ID) return;
  } catch { /* fall through and run the script */ }
  await query(SCHEMA);
  await query("INSERT INTO app_meta (k, v) VALUES ('schema', $1) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v", [SCHEMA_ID]);
  await migrateTesting().catch((e) => console.error('testing migration', e.message));
  await migrateExclusions().catch((e) => console.error('exclusions', e.message));
}
// which customers are "not for credit": the ones whose name is in the owner's list
export const syncCreditExclusions = () => query("UPDATE customers SET hidden = (lower(btrim(name)) IN (SELECT name_lower FROM credit_exclusions))");
async function migrateExclusions() {
  if ((await query("SELECT 1 FROM app_meta WHERE k='credit-exclusions-v1'")).rows[0]) return;
  await query("INSERT INTO credit_exclusions (name_lower, name) VALUES ('ms testing','MS Testing'), ('hs testing','HS Testing') ON CONFLICT DO NOTHING");
  await query("INSERT INTO credit_exclusions (name_lower, name) SELECT lower(btrim(name)), btrim(name) FROM customers WHERE hidden ON CONFLICT DO NOTHING");
  await syncCreditExclusions();
  await query("INSERT INTO app_meta (k, v) VALUES ('credit-exclusions-v1', '1') ON CONFLICT (k) DO NOTHING");
}
// Testing used to be recorded as credit given to customers named "MS Testing" / "HS Testing". Move those litres into the shifts' own testing figures (the built-in
// petrol and diesel nozzles) and hide the customers. Runs once.
export async function migrateTesting() {
  if ((await query("SELECT 1 FROM app_meta WHERE k='testing-migrated-v1'")).rows[0]) return;
  const custs = (await query("SELECT id, name FROM customers WHERE name ~* '^\\s*(ms|hs|hsd)\\s+testing\\s*$'")).rows;
  for (const c of custs) {
    const nozzle = /^\s*ms/i.test(c.name) ? 1 : 2;
    const rows = (await query("SELECT shift_id, litres::float8 AS litres FROM ledger WHERE customer_id=$1 AND kind='debt' AND NOT voided AND shift_id IS NOT NULL AND litres > 0", [c.id])).rows;
    for (const r of rows) await query("UPDATE shift_meters SET test_litres = test_litres + $3, test_is_default=false, test_changed_by='migration', test_changed_at=now() WHERE shift_id=$1 AND nozzle_id=$2", [r.shift_id, nozzle, r.litres]);
    await query('UPDATE customers SET hidden=true WHERE id=$1', [c.id]);
  }
  await query("INSERT INTO app_meta (k, v) VALUES ('testing-migrated-v1', $1) ON CONFLICT (k) DO NOTHING", [String(custs.length)]);
}
export function init() {
  ready ||= ensureSchema().catch((e) => { ready = null; throw e; });
  return ready;
}

export async function balanceOf(customerId) {
  const r = await query(
    `SELECT COALESCE(SUM(CASE WHEN kind='debt' THEN amount ELSE -amount END),0)::float8 AS b
     FROM ledger WHERE customer_id=$1 AND NOT voided`, [customerId]);
  return r.rows[0].b;
}

// Readable message for any error (pg connection failures are AggregateErrors with an empty .message).
export function errMsg(e) {
  const inner = e?.errors?.[0];
  const msg = e?.message || inner?.message || e?.code || inner?.code || String(e);
  const code = e?.code || inner?.code;
  const hint = ['ENETUNREACH', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED'].includes(code)
    ? ' (cannot reach the database: in Supabase use the "Transaction pooler" connection string, port 6543, not the direct one)' : '';
  return (msg + (code && !msg.includes(code) ? ' [' + code + ']' : '') + hint).slice(0, 300);
}
