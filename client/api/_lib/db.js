import pg from 'pg';

let pool, ready;

// Parse DATABASE_URL ourselves so a password containing @ # / ? % etc. still works (split at the LAST @).
export function dbConfig(url = process.env.DATABASE_URL) {
  const m = /^postgres(?:ql)?:\/\/([^:@\/]+):(.*)@([^@\/?#]+?)(?::(\d+))?\/([^?]*)(?:\?.*)?$/.exec(String(url || '').trim());
  if (!m) return null;
  const dec = (v) => { try { return decodeURIComponent(v); } catch { return v; } };
  return { user: dec(m[1]), password: dec(m[2]), host: m[3], port: Number(m[4] || 5432), database: m[5] || 'postgres' };
}

const real = (text, params) => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set in Vercel');
  const cfg = dbConfig();
  if (!cfg) throw new Error('DATABASE_URL is not in the form postgresql://user:password@host:port/database');
  pool ||= new pg.Pool({ ...cfg, ssl: { rejectUnauthorized: false }, max: 1 });
  return pool.query(text, params);
};
export const query = (text, params) => (globalThis.__queryOverride || real)(text, params);   // override is used by tests only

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
`;

export function init() {                                   // creates the tables on first use
  ready ||= query(SCHEMA).catch((e) => { ready = null; throw e; });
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
