import crypto from 'crypto';
import { tx, query } from '../db.js';
import * as C from '../../../shared/connSync.js';

// The server-to-server link between the pump app and the Rojmel app. One implementation, used by both sides with their own tables:
// pump uses pp_* and Rojmel uses rj_*. Nothing here ever runs in a browser and no secret ever leaves the server.

export class SyncError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }

// ---------- protecting the shared secrets in the database
// No new setting is needed: the key is derived from secrets the project already has (CONNECTION_ENC_KEY is used instead when someone sets it).
function masterKey() {
  const env = process.env.CONNECTION_ENC_KEY;
  if (env) { const b = /^[0-9a-f]{64}$/i.test(env) ? Buffer.from(env, 'hex') : Buffer.from(env, 'base64'); if (b.length === 32) return b; }
  const material = [process.env.SESSION_SECRET, process.env.DATABASE_URL, process.env.PIN_OWNER, process.env.PIN_LEDGER, process.env.ADMIN_PASSWORD].map((x) => x || '').join('|');
  if (!material.replace(/\|/g, '')) throw new SyncError(500, 'The server has nothing to protect the connection key with');
  return Buffer.from(crypto.hkdfSync('sha256', material, 'pump-rojmel-link', 'connection-secret-v1', 32));
}
export function enc(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}
export function dec(blob) {
  const [v, iv, tag, ct] = String(blob || '').split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new SyncError(500, 'A stored connection key could not be read');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64url')); d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  } catch { throw new SyncError(500, 'A stored connection key could not be read. Disconnect and connect again.'); }
}

// ---------- tables (same shape on both sides, different prefix) and row-level security by business_id
const tablesFor = (P) => ['connections', ...(P === 'rj' ? ['link_codes'] : []), 'outbox', 'inbox', 'sync_audit'].map((n) => `${P}_${n}`);
function schemaSQL(P) {
  const withCodes = P === 'rj';
  const T = (n) => `${P}_${n}`;
  const sql = `
CREATE TABLE IF NOT EXISTS ${T('connections')} (
  id UUID PRIMARY KEY, business_id TEXT NOT NULL, remote_business_id TEXT, remote_name TEXT, remote_base_url TEXT NOT NULL,
  secret_enc TEXT, secret_prev_enc TEXT, secret_prev_expires_at TIMESTAMPTZ, secret_next_enc TEXT,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK (status IN ('pending_confirm','active','revoked','suspended')),
  created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), revoked_at TIMESTAMPTZ, last_ok_at TIMESTAMPTZ, last_error TEXT,
  claim_token_hash TEXT, claim_token_enc TEXT, claim_expires_at TIMESTAMPTZ, secret_delivered_at TIMESTAMPTZ,
  fail_count INT NOT NULL DEFAULT 0, last_rtt_ms INT);
CREATE UNIQUE INDEX IF NOT EXISTS ${T('connections_one')} ON ${T('connections')} (business_id) WHERE status IN ('pending_confirm','active','suspended');
${withCodes ? `CREATE TABLE IF NOT EXISTS ${T('link_codes')} (
  id BIGSERIAL PRIMARY KEY, business_id TEXT NOT NULL, code_hash TEXT NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ,
  attempts INT NOT NULL DEFAULT 0, created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());` : ''}
CREATE TABLE IF NOT EXISTS ${T('outbox')} (
  id BIGSERIAL PRIMARY KEY, business_id TEXT NOT NULL, connection_id UUID NOT NULL REFERENCES ${T('connections')}(id), event_id UUID NOT NULL UNIQUE,
  event_type TEXT NOT NULL, payload JSONB NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts INT NOT NULL DEFAULT 0, next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(), last_error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ);
CREATE INDEX IF NOT EXISTS ${T('outbox_due')} ON ${T('outbox')} (status, next_attempt_at);
CREATE TABLE IF NOT EXISTS ${T('inbox')} (
  id BIGSERIAL PRIMARY KEY, business_id TEXT NOT NULL, connection_id UUID NOT NULL REFERENCES ${T('connections')}(id), event_id UUID NOT NULL UNIQUE,
  event_type TEXT NOT NULL, payload JSONB NOT NULL DEFAULT '{}', received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  result TEXT NOT NULL CHECK (result IN ('accepted','rejected')), reason TEXT);
CREATE TABLE IF NOT EXISTS ${T('sync_audit')} (
  id BIGSERIAL PRIMARY KEY, business_id TEXT NOT NULL, connection_id UUID, direction TEXT NOT NULL CHECK (direction IN ('in','out','local')),
  event_id TEXT, event_type TEXT, outcome TEXT NOT NULL, reason TEXT, at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ${T('sync_audit_at')} ON ${T('sync_audit')} (business_id, at DESC);
CREATE TABLE IF NOT EXISTS ${T('sync_rate')} (key TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ${T('sync_rate_key')} ON ${T('sync_rate')} (key, at);`;
  const rls = tablesFor(P).map((t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sync_tenant ON ${t};
CREATE POLICY sync_tenant ON ${t} USING (business_id = NULLIF(current_setting('app.sync_biz', true), '') OR current_setting('app.sync_admin', true) = '1')
  WITH CHECK (business_id = NULLIF(current_setting('app.sync_biz', true), '') OR current_setting('app.sync_admin', true) = '1');`).join('\n');
  return sql + '\n' + rls;
}
const ready = {};
const init = (P) => (ready[P] ||= query(schemaSQL(P)).catch((e) => { ready[P] = null; throw e; }));

const asBiz = (biz, fn) => tx(async (q) => { await q("SELECT set_config('app.sync_biz', $1, true)", [String(biz)]); return fn(q); });
const asAdmin = (fn) => tx(async (q) => { await q("SELECT set_config('app.sync_admin', '1', true)"); return fn(q); });
const fetchFn = () => globalThis.__syncFetch || fetch;
const nowS = () => Math.floor(Date.now() / 1000);

export function makeSync(side) {
  const P = side === 'pump' ? 'pp' : 'rj';
  const T = (n) => `${P}_${n}`;
  const MAY_SEND = side === 'pump' ? C.PUMP_MAY_SEND : C.ROJMEL_MAY_SEND;
  const ready_ = () => init(P);
  const err = (s, m, c) => new SyncError(s, m, c);

  const audit = (q, biz, connId, direction, eventId, type, outcome, reason) =>
    q(`INSERT INTO ${T('sync_audit')} (business_id, connection_id, direction, event_id, event_type, outcome, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [String(biz), connId || null, direction, eventId || null, type || null, outcome, reason ? String(reason).slice(0, 200) : null]);
  async function rate(q, key, windowS, limit) {
    const n = (await q(`SELECT count(*)::int AS n FROM ${T('sync_rate')} WHERE key=$1 AND at > now() - make_interval(secs => $2)`, [key, windowS])).rows[0].n;
    if (n >= limit) return false;
    await q(`INSERT INTO ${T('sync_rate')} (key) VALUES ($1)`, [key]);
    if (Math.random() < 0.02) await q(`DELETE FROM ${T('sync_rate')} WHERE at < now() - interval '1 day'`);
    return true;
  }
  const current = async (q, biz) => (await q(`SELECT * FROM ${T('connections')} WHERE business_id=$1 ORDER BY (status IN ('pending_confirm','active','suspended')) DESC, created_at DESC LIMIT 1`, [String(biz)])).rows[0] || null;
  const safe = (c) => (c ? { id: c.id, status: c.status, remote_name: c.remote_name, remote_business_id: c.remote_business_id, remote_base_url: c.remote_base_url, permissions: c.permissions, created_at: c.created_at, revoked_at: c.revoked_at, last_ok_at: c.last_ok_at, last_error: c.last_error, last_rtt_ms: c.last_rtt_ms, created_by: c.created_by } : null);

  // ================= pairing: Rojmel side =================
  async function createLinkCode(biz, actor) {
    await ready_();
    return asBiz(biz, async (q) => {
      const c = await current(q, biz);
      if (c && ['active', 'pending_confirm', 'suspended'].includes(c.status)) throw err(409, 'This book is already connected. Disconnect it first.', 'connected');
      await q(`UPDATE ${T('link_codes')} SET expires_at = now() WHERE business_id=$1 AND used_at IS NULL AND expires_at > now()`, [String(biz)]);
      const code = C.newCode(); const exp = new Date(Date.now() + C.CODE_TTL_MS);
      await q(`INSERT INTO ${T('link_codes')} (business_id, code_hash, expires_at, created_by) VALUES ($1,$2,$3,$4)`, [String(biz), C.sha256hex(code), exp, String(actor || '')]);
      await audit(q, biz, null, 'local', null, 'link_code', 'created', null);
      return { code, expires_at: exp.toISOString(), ttl_seconds: C.CODE_TTL_MS / 1000 };
    });
  }
  // called by the pump SERVER (never a browser). No sign-in: the one-time code is the proof.
  async function claim({ ip, body }) {
    await ready_();
    // counted in its own transaction, so a refused attempt still counts
    if (!(await asAdmin((q) => rate(q, 'claim:' + (ip || 'unknown'), 600, 5)))) throw err(429, 'Too many attempts. Try again in a few minutes.', 'rate');
    const b = body || {};
    const url = C.cleanRemoteUrl(b.pump_callback_url);
    const code = C.cleanCode(b.code);
    const out = await asAdmin(async (q) => {
      const row = code ? (await q(`SELECT * FROM ${T('link_codes')} WHERE code_hash=$1 AND used_at IS NULL AND expires_at > now() AND attempts < 5 FOR UPDATE`, [C.sha256hex(code)])).rows[0] : null;
      if (!row) {                                                                       // a wrong guess counts against every live code, so a code locks after 5 wrong tries
        await q(`UPDATE ${T('link_codes')} SET attempts = attempts + 1 WHERE used_at IS NULL AND expires_at > now()`);
        return { bad: 'That code is not valid. Ask for a new one.', status: 404, code: 'bad_code' };
      }
      if (!url || !b.pump_business_id) return { bad: 'The pump address must be a public https address', status: 400, code: 'bad_request' };
      await q(`UPDATE ${T('link_codes')} SET used_at = now() WHERE id=$1`, [row.id]);
      const id = crypto.randomUUID(), token = C.newToken();
      const dup = await q(`SELECT 1 FROM ${T('connections')} WHERE business_id=$1 AND status IN ('pending_confirm','active','suspended')`, [row.business_id]);
      if (dup.rows.length) return { bad: 'This book is already connected', status: 409, code: 'connected' };
      await q(`INSERT INTO ${T('connections')} (id, business_id, remote_business_id, remote_name, remote_base_url, permissions, status, created_by, claim_token_hash, claim_expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,'pending_confirm',$7,$8, now() + interval '24 hours')`,
      [id, row.business_id, String(b.pump_business_id).slice(0, 64), String(b.pump_business_name || 'Petrol pump').slice(0, 80), url, C.mayReceive(side), row.created_by, C.sha256hex(token)]);
      await audit(q, row.business_id, id, 'local', null, 'claim', 'pending_confirm', null);
      return { connection_id: id, claim_token: token, status: 'pending_confirm' };
    });
    if (out.bad) throw err(out.status, out.bad, out.code);
    return out;
  }
  async function decideClaim(biz, actor, accept) {
    await ready_();
    return asBiz(biz, async (q) => {
      const c = (await q(`SELECT * FROM ${T('connections')} WHERE business_id=$1 AND status='pending_confirm' AND (claim_expires_at IS NULL OR claim_expires_at > now()) FOR UPDATE`, [String(biz)])).rows[0];
      if (!c) throw err(404, 'There is nothing waiting to be confirmed', 'none');
      if (accept) {
        await q(`UPDATE ${T('connections')} SET status='active', secret_enc=$2, last_error=NULL WHERE id=$1`, [c.id, enc(C.newSecret())]);
        await audit(q, biz, c.id, 'local', null, 'confirm', 'active', actor);
      } else {
        await q(`UPDATE ${T('connections')} SET status='revoked', revoked_at=now(), claim_token_hash=NULL, last_error='Rejected by the owner' WHERE id=$1`, [c.id]);
        await audit(q, biz, c.id, 'local', null, 'reject', 'revoked', actor);
      }
      return { ok: true };
    });
  }
  // the pump polls this with its claim token; the shared secret is handed over exactly once
  async function claimStatus(token) {
    await ready_();
    return asAdmin(async (q) => {
      const c = token ? (await q(`SELECT * FROM ${T('connections')} WHERE claim_token_hash=$1 FOR UPDATE`, [C.sha256hex(token)])).rows[0] : null;
      if (!c) throw err(404, 'Unknown or finished pairing', 'none');
      if (c.status === 'pending_confirm') {
        if (c.claim_expires_at && new Date(c.claim_expires_at) < new Date()) { await q(`UPDATE ${T('connections')} SET status='revoked', revoked_at=now(), claim_token_hash=NULL, last_error='Pairing expired' WHERE id=$1`, [c.id]); return { status: 'rejected' }; }
        return { status: 'pending' };
      }
      if (c.status === 'revoked') { await q(`UPDATE ${T('connections')} SET claim_token_hash=NULL WHERE id=$1`, [c.id]); return { status: 'rejected' }; }
      if (c.status === 'active' && !c.secret_delivered_at) {
        const secret = dec(c.secret_enc);
        await q(`UPDATE ${T('connections')} SET secret_delivered_at=now(), claim_token_hash=NULL WHERE id=$1`, [c.id]);
        await audit(q, c.business_id, c.id, 'out', null, 'secret_delivery', 'delivered', null);
        return { status: 'active', connection_id: c.id, secret, permissions: c.permissions };
      }
      throw err(404, 'Unknown or finished pairing', 'none');
    });
  }

  // ================= pairing: pump side =================
  async function link(biz, actor, { code, remoteUrl, myUrl, myName, myId }) {
    await ready_();
    const remote = C.cleanRemoteUrl(remoteUrl); const mine = C.cleanRemoteUrl(myUrl);
    if (!remote) throw err(400, 'The Rojmel address must be a public https address', 'bad_url');
    if (!mine) throw err(400, 'This server could not work out its own https address', 'bad_url');
    const clean = C.cleanCode(code); if (!clean) throw err(400, 'Enter the 8 letter code shown in Rojmel', 'bad_code');
    const existing = await asBiz(biz, (q) => current(q, biz));
    if (existing && ['active', 'pending_confirm', 'suspended'].includes(existing.status)) throw err(409, 'Already connected. Disconnect first.', 'connected');
    let resp, data;
    try {
      resp = await fetchFn()(remote + '/api/connections/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: clean, pump_business_id: String(myId), pump_business_name: myName, pump_callback_url: mine }), signal: AbortSignal.timeout(10000) });
      data = await resp.json().catch(() => ({}));
    } catch { throw err(502, 'Could not reach Rojmel. Check the address and try again.', 'unreachable'); }
    if (!resp.ok) throw err(resp.status === 429 ? 429 : resp.status === 404 ? 400 : 502, data.error || 'Rojmel refused the code', 'refused');
    if (!C.UUID.test(String(data.connection_id || '')) || !data.claim_token) throw err(502, 'Rojmel gave an unexpected answer', 'bad_reply');
    return asBiz(biz, async (q) => {
      await q(`INSERT INTO ${T('connections')} (id, business_id, remote_business_id, remote_name, remote_base_url, permissions, status, created_by, claim_token_enc) VALUES ($1,$2,NULL,'Rojmel',$3,$4,'pending_confirm',$5,$6)`,
        [data.connection_id, String(biz), remote, C.mayReceive(side), String(actor || ''), enc(data.claim_token)]);
      await audit(q, biz, data.connection_id, 'out', null, 'claim', 'sent', null);
      return { ok: true };
    });
  }
  // the pump asks Rojmel whether the owner confirmed; on yes it stores the secret (encrypted) and becomes active
  async function refreshPending(biz) {
    await ready_();
    const c = await asBiz(biz, (q) => current(q, biz));
    if (!c || c.status !== 'pending_confirm' || !c.claim_token_enc) return;
    let resp, data;
    try { resp = await fetchFn()(c.remote_base_url + '/api/connections/claim-status?claim_token=' + encodeURIComponent(dec(c.claim_token_enc)), { method: 'GET', signal: AbortSignal.timeout(8000) }); data = await resp.json().catch(() => ({})); }
    catch { return; }
    await asBiz(biz, async (q) => {
      if (resp.status === 404 || data.status === 'rejected') { await q(`UPDATE ${T('connections')} SET status='revoked', revoked_at=now(), claim_token_enc=NULL, last_error='Rojmel did not accept the connection' WHERE id=$1 AND status='pending_confirm'`, [c.id]); await audit(q, biz, c.id, 'in', null, 'claim_status', 'rejected', null); return; }
      if (data.status === 'active' && data.secret && String(data.connection_id) === String(c.id)) {
        await q(`UPDATE ${T('connections')} SET status='active', secret_enc=$2, claim_token_enc=NULL, last_error=NULL, last_ok_at=now() WHERE id=$1 AND status='pending_confirm'`, [c.id, enc(data.secret)]);
        await audit(q, biz, c.id, 'in', null, 'claim_status', 'active', null);
      }
    });
  }

  // ================= sending: outbox =================
  async function enqueue(q, biz, connId, type, payload) {
    if (!MAY_SEND.includes(type) && !C.CONTROL_EVENTS.includes(type)) throw err(400, 'This app may not send that kind of event', 'not_allowed');
    const eventId = crypto.randomUUID();
    await q(`INSERT INTO ${T('outbox')} (business_id, connection_id, event_id, event_type, payload) VALUES ($1,$2,$3,$4,$5)`, [String(biz), connId, eventId, type, JSON.stringify(payload || {})]);
    return eventId;
  }
  const leased = (rows) => rows.map((r) => r);
  async function leaseDue(limit) {
    return asAdmin(async (q) => leased((await q(`UPDATE ${T('outbox')} SET next_attempt_at = now() + interval '2 minutes' WHERE id IN
      (SELECT id FROM ${T('outbox')} WHERE status='pending' AND next_attempt_at <= now() ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING *`, [limit])).rows));
  }
  async function leaseOne(eventId) {
    return asAdmin(async (q) => (await q(`UPDATE ${T('outbox')} SET next_attempt_at = now() + interval '2 minutes' WHERE event_id=$1 AND status='pending' RETURNING *`, [eventId])).rows[0] || null);
  }
  async function deliver(row) {
    const conn = await asAdmin(async (q) => (await q(`SELECT * FROM ${T('connections')} WHERE id=$1`, [row.connection_id])).rows[0]);
    const done = (fn) => asAdmin(fn);
    const fail = (reason, connNote) => done(async (q) => {
      await q(`UPDATE ${T('outbox')} SET status='failed', last_error=$2, attempts=attempts+1 WHERE id=$1`, [row.id, reason]);
      if (connNote) await q(`UPDATE ${T('connections')} SET last_error=$2 WHERE id=$1`, [row.connection_id, connNote]);
      await audit(q, row.business_id, row.connection_id, 'out', row.event_id, row.event_type, 'failed', reason);
    });
    const retry = (reason) => done(async (q) => {
      const attempts = row.attempts + 1;
      if (Date.now() - new Date(row.created_at).getTime() > C.GIVE_UP_MS) {
        await q(`UPDATE ${T('outbox')} SET status='failed', attempts=$2, last_error='Gave up after 3 days' WHERE id=$1`, [row.id, attempts]);
        await q(`UPDATE ${T('connections')} SET last_error='Events could not be delivered for 3 days' WHERE id=$1`, [row.connection_id]);
        await audit(q, row.business_id, row.connection_id, 'out', row.event_id, row.event_type, 'failed', 'gave up after 3 days');
      } else {
        await q(`UPDATE ${T('outbox')} SET attempts=$2, last_error=$3, next_attempt_at = now() + make_interval(secs => $4) WHERE id=$1`, [row.id, attempts, reason, C.backoffSeconds(attempts)]);
        await audit(q, row.business_id, row.connection_id, 'out', row.event_id, row.event_type, 'retry', reason);
      }
    });
    const live = conn && conn.secret_enc && (conn.status === 'active' || (conn.status === 'revoked' && row.event_type === 'connection.revoke'));
    if (!live) { await fail('The connection is not active', null); return { ok: false, status: 0, reason: 'inactive' }; }
    let secret, payload = row.payload;
    try { secret = dec(conn.secret_enc); if (row.event_type === 'connection.rotate') payload = { new_secret: dec(row.payload.new_secret_enc) }; } catch (e) { await fail(e.message, e.message); return { ok: false, status: 0, reason: 'key' }; }
    const body = JSON.stringify({ event_type: row.event_type, payload }); const ts = nowS();
    const t0 = Date.now(); let resp, data = {};
    try {
      resp = await fetchFn()(conn.remote_base_url + '/api/sync/events', { method: 'POST', body, signal: AbortSignal.timeout(8000), headers: { 'content-type': 'application/json', 'x-connection-id': conn.id, 'x-event-id': row.event_id, 'x-timestamp': String(ts), 'x-signature': C.signature(secret, ts, row.event_id, body) } });
      data = await resp.json().catch(() => ({}));
    } catch { await retry('Could not reach the other app'); return { ok: false, status: 0, reason: 'network' }; }
    const rtt = Date.now() - t0;
    if (resp.status === 401 || resp.status === 403) { await fail('Refused (' + resp.status + ')', 'Connection problem — reconnect'); return { ok: false, status: resp.status, reason: 'refused' }; }
    if (resp.status === 408 || resp.status === 429 || resp.status >= 500) { await retry('Remote answered ' + resp.status); return { ok: false, status: resp.status, reason: 'retry' }; }
    if (!resp.ok) { await fail('Remote refused (' + resp.status + ')', null); return { ok: false, status: resp.status, reason: 'refused' }; }
    // delivered (a duplicate answer counts as delivered)
    let promote = false;
    if (row.event_type === 'connection.rotate') {
      const want = crypto.createHmac('sha256', payload.new_secret).update('rotate.' + row.event_id).digest('hex');
      if (!C.sameSignature(data.proof, want)) { await fail('The other app did not confirm the new key', 'Key change was not confirmed'); return { ok: false, status: resp.status, reason: 'unconfirmed' }; }
      promote = true;
    }
    await done(async (q) => {
      await q(`UPDATE ${T('outbox')} SET status='sent', sent_at=now(), attempts=attempts+1, last_error=NULL, payload = CASE WHEN event_type='connection.rotate' THEN '{"redacted":true}'::jsonb ELSE payload END WHERE id=$1`, [row.id]);
      await q(`UPDATE ${T('connections')} SET last_ok_at=now(), last_error=NULL, last_rtt_ms=$2 WHERE id=$1`, [row.connection_id, rtt]);
      if (promote) await q(`UPDATE ${T('connections')} SET secret_prev_enc=secret_enc, secret_prev_expires_at = now() + interval '24 hours', secret_enc=secret_next_enc, secret_next_enc=NULL WHERE id=$1 AND secret_next_enc IS NOT NULL`, [row.connection_id]);
      if (row.event_type === 'connection.revoke') await q(`UPDATE ${T('connections')} SET secret_enc=NULL, secret_prev_enc=NULL, secret_next_enc=NULL WHERE id=$1`, [row.connection_id]);
      await audit(q, row.business_id, row.connection_id, 'out', row.event_id, row.event_type, data.duplicate ? 'duplicate' : 'sent', null);
    });
    return { ok: true, status: resp.status, data, rtt };
  }
  async function sendNow(eventId) { const r = await leaseOne(eventId); return r ? deliver(r) : null; }
  async function flushDue(limit = 20) {
    await ready_(); const started = Date.now(); let n = 0;
    for (const r of await leaseDue(limit)) { if (Date.now() - started > 7000) break; await deliver(r); n++; }
    return n;
  }
  let lastTick = 0;                                        // busy servers flush due retries about once a minute (after the answer has been sent)
  async function tick() { if (Date.now() - lastTick < 60000) return 0; lastTick = Date.now(); try { return await flushDue(10); } catch { return 0; } }

  // ================= owner actions (both sides) =================
  async function status(biz) {
    await ready_();
    await refreshPending(biz).catch(() => {});
    if (await asBiz(biz, async (q) => { const c = await current(q, biz); return c && c.status === 'active'; })) await flushDue(5).catch(() => {});
    return asBiz(biz, async (q) => {
      const c = await current(q, biz);
      const n = async (st) => (c ? (await q(`SELECT count(*)::int AS n FROM ${T('outbox')} WHERE connection_id=$1 AND status=$2`, [c.id, st])).rows[0].n : 0);
      let state = 'not_connected';
      if (c) state = c.status === 'revoked' ? 'not_connected' : c.status === 'active' ? (c.last_error ? 'problem' : 'active') : c.status;
      return { state, connection: safe(c), waiting: await n('pending'), failed: await n('failed') };
    });
  }
  async function sendTest(biz, actor) {
    await ready_();
    const { c, eventId } = await asBiz(biz, async (q) => {
      const c = await current(q, biz); if (!c || c.status !== 'active') throw err(409, 'Not connected', 'not_connected');
      const eventId = await enqueue(q, biz, c.id, 'ping', { sent_at: new Date().toISOString() });
      await audit(q, biz, c.id, 'local', eventId, 'ping', 'requested', actor); return { c, eventId };
    });
    const r = await sendNow(eventId);
    return r && r.ok ? { ok: true, rtt_ms: r.rtt } : { ok: false, queued: true, reason: r ? r.reason : 'busy' };
  }
  async function rotate(biz, actor) {
    await ready_();
    const eventId = await asBiz(biz, async (q) => {
      const c = await current(q, biz); if (!c || c.status !== 'active') throw err(409, 'Not connected', 'not_connected');
      const pend = (await q(`SELECT 1 FROM ${T('outbox')} WHERE connection_id=$1 AND event_type='connection.rotate' AND status='pending'`, [c.id])).rows[0];
      if (pend) throw err(409, 'A key change is already on its way', 'busy');
      const next = C.newSecret();
      await q(`UPDATE ${T('connections')} SET secret_next_enc=$2 WHERE id=$1`, [c.id, enc(next)]);
      const id = await enqueue(q, biz, c.id, 'connection.rotate', { new_secret_enc: enc(next) });
      await audit(q, biz, c.id, 'local', id, 'connection.rotate', 'requested', actor); return id;
    });
    const r = await sendNow(eventId);
    return { ok: !!(r && r.ok), queued: !(r && r.ok) };
  }
  async function disconnect(biz, actor) {
    await ready_();
    const eventId = await asBiz(biz, async (q) => {
      const c = await current(q, biz); if (!c || c.status === 'revoked') return null;
      let id = null;
      if (['active', 'suspended'].includes(c.status) && c.secret_enc) {
        await q(`UPDATE ${T('connections')} SET status='active' WHERE id=$1`, [c.id]);
        id = await enqueue(q, biz, c.id, 'connection.revoke', {});
      }
      await q(`UPDATE ${T('connections')} SET status='revoked', revoked_at=now(), claim_token_hash=NULL, claim_token_enc=NULL, last_error=NULL ${id ? '' : ', secret_enc=NULL'} WHERE id=$1`, [c.id]);
      await audit(q, biz, c.id, 'local', id, 'disconnect', 'revoked', actor); return id;
    });
    if (eventId) await sendNow(eventId);
    return { ok: true };
  }
  async function retryNow(biz, actor) {
    await ready_();
    await asBiz(biz, async (q) => {
      const c = await current(q, biz); if (!c || c.status !== 'active') throw err(409, 'Not connected', 'not_connected');
      await q(`UPDATE ${T('outbox')} SET status='pending', attempts=0, next_attempt_at=now(), last_error=NULL WHERE connection_id=$1 AND status IN ('pending','failed') AND created_at > now() - interval '3 days' AND event_type <> 'connection.rotate'`, [c.id]);
      await q(`UPDATE ${T('connections')} SET last_error=NULL WHERE id=$1`, [c.id]);
      await audit(q, biz, c.id, 'local', null, 'retry', 'requested', actor);
    });
    return { sent: await flushDue(50) };
  }
  async function log(biz) {
    await ready_();
    return asBiz(biz, async (q) => (await q(`SELECT at, direction, event_id, event_type, outcome, reason FROM ${T('sync_audit')} WHERE business_id=$1 ORDER BY at DESC, id DESC LIMIT 100`, [String(biz)])).rows);
  }

  // ================= receiving =================
  async function authenticate({ headers, raw, ip }, { needEventId = true } = {}) {
    await ready_();
    const h = (k) => String(headers[k] || '');
    const connId = h('x-connection-id');
    if (!C.UUID.test(connId)) throw err(401, 'Not authorised', 'auth');
    const conn = await asAdmin(async (q) => (await q(`SELECT * FROM ${T('connections')} WHERE id=$1`, [connId])).rows[0]);
    if (!conn || conn.status !== 'active' || !conn.secret_enc) throw err(401, 'Not authorised', 'auth');
    const biz = conn.business_id; const eventId = h('x-event-id'); const type = null;
    const reject = async (status, message, outcome, reason, code) => { await asBiz(biz, (q) => audit(q, biz, conn.id, 'in', eventId, type, outcome, reason)); throw err(status, message, code); };
    if (!(await asAdmin((q) => rate(q, 'ev:' + conn.id, 60, C.EVENTS_PER_MIN)))) return reject(429, 'Too many messages', 'rejected', 'rate limit', 'rate');
    const ts = Number(h('x-timestamp'));
    if (!Number.isInteger(ts) || Math.abs(nowS() - ts) > C.MAX_SKEW_S) return reject(401, 'Not authorised', 'rejected', 'timestamp outside 5 minutes', 'auth');
    if (needEventId && !C.UUID.test(eventId)) return reject(400, 'Bad event id', 'rejected', 'bad event id', 'bad_request');
    const sig = h('x-signature');
    const secrets = [dec(conn.secret_enc)];
    if (conn.secret_prev_enc && conn.secret_prev_expires_at && new Date(conn.secret_prev_expires_at) > new Date()) secrets.push(dec(conn.secret_prev_enc));
    const okSig = secrets.some((s) => C.sameSignature(sig, C.signature(s, ts, eventId, raw)));
    if (!okSig) {
      await asBiz(biz, async (q) => {
        const f = (await q(`UPDATE ${T('connections')} SET fail_count = fail_count + 1 WHERE id=$1 RETURNING fail_count`, [conn.id])).rows[0].fail_count;
        if (f >= C.SIG_FAIL_SUSPEND) await q(`UPDATE ${T('connections')} SET status='suspended', last_error='Suspended after repeated bad signatures. Disconnect and connect again.' WHERE id=$1`, [conn.id]);
        await audit(q, biz, conn.id, 'in', eventId, null, 'rejected', f >= C.SIG_FAIL_SUSPEND ? 'bad signature, connection suspended' : 'bad signature');
      });
      throw err(401, 'Not authorised', 'auth');
    }
    if (conn.fail_count) await asBiz(biz, (q) => q(`UPDATE ${T('connections')} SET fail_count=0 WHERE id=$1`, [conn.id]));
    return { conn, biz, eventId, ts, reject };
  }
  async function receiveEvent(req) {
    const a = await authenticate(req);
    const { conn, biz, eventId } = a;
    let msg; try { msg = JSON.parse(req.raw.toString('utf8')); } catch { return a.reject(400, 'Body must be JSON', 'rejected', 'invalid json', 'bad_request'); }
    const type = String(msg && msg.event_type || ''), payload = msg && typeof msg.payload === 'object' && msg.payload ? msg.payload : {};
    const deny = async (status, message, outcome, reason) => { await asBiz(biz, (q) => audit(q, biz, conn.id, 'in', eventId, type, outcome, reason)); throw err(status, message, 'denied'); };
    if (!conn.permissions.includes(type) && !C.CONTROL_EVENTS.includes(type)) return deny(403, 'This event type is not allowed on this connection', 'rejected', 'event type not permitted');
    if (C.NOT_BUILT_YET.includes(type)) return deny(501, 'This event type is not available yet', 'rejected', 'not implemented');
    return asBiz(biz, async (q) => {
      const ins = await q(`INSERT INTO ${T('inbox')} (business_id, connection_id, event_id, event_type, payload, result) VALUES ($1,$2,$3,$4,$5,'accepted') ON CONFLICT (event_id) DO NOTHING RETURNING id`,
        [String(biz), conn.id, eventId, type, JSON.stringify(type === 'connection.rotate' ? { redacted: true } : payload)]);
      if (!ins.rows.length) { await audit(q, biz, conn.id, 'in', eventId, type, 'duplicate', null); return { ok: true, duplicate: true }; }
      let reply = {};
      if (type === 'ping') reply = { pong: true, received_at: new Date().toISOString() };
      else if (type === 'connection.rotate') {
        const next = String(payload.new_secret || '');
        if (next.length < 32 || next.length > 128) throw err(400, 'Bad key', 'bad_request');
        await q(`UPDATE ${T('connections')} SET secret_prev_enc=secret_enc, secret_prev_expires_at = now() + interval '24 hours', secret_enc=$2 WHERE id=$1`, [conn.id, enc(next)]);
        reply = { rotated: true, proof: crypto.createHmac('sha256', next).update('rotate.' + eventId).digest('hex') };
      } else if (type === 'connection.revoke') {
        await q(`UPDATE ${T('connections')} SET status='revoked', revoked_at=now(), secret_enc=NULL, secret_prev_enc=NULL, secret_next_enc=NULL, last_error='The other app disconnected' WHERE id=$1`, [conn.id]);
      }
      await q(`UPDATE ${T('connections')} SET last_ok_at=now(), last_error=NULL WHERE id=$1 AND status='active'`, [conn.id]);
      await audit(q, biz, conn.id, 'in', eventId, type, 'accepted', null);
      return { ok: true, ...reply };
    });
  }
  async function receiveStatus(req) {
    const a = await authenticate(req);
    const counts = await asBiz(a.biz, async (q) => (await q(`SELECT count(*) FILTER (WHERE status='pending')::int AS waiting FROM ${T('outbox')} WHERE connection_id=$1`, [a.conn.id])).rows[0]);
    return { ok: true, status: 'active', waiting: counts.waiting, time: new Date().toISOString() };
  }

  return { init: ready_, createLinkCode, claim, decideClaim, claimStatus, link, refreshPending, enqueue, flushDue, tick, sendNow, status, sendTest, rotate, disconnect, retryNow, log, receiveEvent, receiveStatus, _T: T };
}
