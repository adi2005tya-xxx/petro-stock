import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { PGlite } from '@electric-sql/pglite';

// The pump <-> Rojmel link, end to end, in one process: a real Postgres (PGlite), the real routers of BOTH apps, and a fake network
// that carries each "https" call from one app's server to the other's, exactly as the two Vercel backends would.
const db = new PGlite();
globalThis.__queryOverride = async (text, params) => (params ? db.query(text, params) : /;\s*\S/.test(text) ? (await db.exec(text), { rows: [] }) : db.query(text));
process.env.DATABASE_URL = 'test'; process.env.SESSION_SECRET = 'test-session-secret'; delete process.env.ROJMEL_LOGIN; delete process.env.CONNECTION_ENC_KEY;
const route = (await import('../../api/_lib/sync/router.js')).default;
const rojmelApi = (await import('../../api/_lib/rojmel.js')).default;
const { sign } = await import('../../api/_lib/auth.js');
const { dec, enc, makeSync } = await import('../../api/_lib/sync/core.js');
const S = { pump: makeSync('pump'), rojmel: makeSync('rojmel') };
const sides = () => S;
const C = await import('../../shared/connSync.js');

let ipc = 0;
const net = { down: { pump: false, rojmel: false }, calls: [] };
const PUMP = 'https://pump.test', ROJMEL = 'https://rojmel.test/rojmel';

// one HTTP request into an app's router, the way Vercel would deliver it (after the rewrites in vercel.json)
async function hit(app, method, kind, act, { headers = {}, body, raw, query = {}, ip = '9.9.9.9' } = {}) {
  const rawBody = raw !== undefined ? Buffer.from(raw) : body !== undefined ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0);
  let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } };
  const hs = Object.fromEntries(Object.entries({ 'x-forwarded-for': ip, 'x-forwarded-host': app === 'pump' ? 'pump.test' : 'rojmel.test', ...headers }).map(([k, v]) => [k.toLowerCase(), v]));
  await route({ method, headers: hs, query: { [kind]: act, ...(app === 'rojmel' ? { app: 'rojmel' } : {}), ...query }, rawBody, body: (() => { try { return rawBody.length ? JSON.parse(rawBody.toString()) : undefined; } catch { return undefined; } })() }, res);
  return out;
}
// the fake internet: https://pump.test/api/... and https://rojmel.test/rojmel/api/...
globalThis.__syncFetch = async (url, opts = {}) => {
  const u = new URL(url); const app = u.hostname === 'pump.test' ? 'pump' : 'rojmel';
  if (net.down[app]) throw new TypeError('fetch failed');
  const m = /^(?:\/rojmel)?\/api\/(connections|sync)\/([a-z-]+)$/.exec(u.pathname); assert.ok(m, 'unexpected URL ' + url);
  net.calls.push({ url, method: opts.method, headers: opts.headers });
  const r = await hit(app, opts.method || 'GET', m[1] === 'sync' ? 'sync' : 'conn', m[2], { headers: opts.headers, raw: opts.body, query: Object.fromEntries(u.searchParams), ip: '5.5.' + (++ipc % 250) + '.1' });
  return { ok: r.s >= 200 && r.s < 300, status: r.s, json: async () => r.d };
};

// ---- people
const rcall = async (act, who, body, method = 'POST') => {
  let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } };
  const headers = {}; if (who) { headers['x-rojmel-user'] = String(who.user); headers['x-rojmel-business'] = String(who.biz); }
  await rojmelApi({ method, headers, query: method === 'GET' ? { rojmel: '1', view: act } : { rojmel: '1' }, body: method === 'POST' ? { action: act, ...(body || {}) } : undefined }, res);
  return out;
};
async function newRojmel(name) {
  const r = await rcall('create_business', null, { name, type: 'kirana', language: 'en', start_date: '2026-12-01', cash: '5000', banks: [], parties: [], owner: { name: 'Owner ' + name, phone: String(9000000000 + Math.floor(Math.random() * 99999999)) } });
  assert.equal(r.s, 200, JSON.stringify(r.d));
  const owner = { user: r.d.user_id, biz: r.d.business_id };
  const mgr = (await rcall('user_add', owner, { name: 'Mgr', phone: String(9100000000 + Math.floor(Math.random() * 99999999)), role: 'manager' })).d.id;
  return { owner, mgr: { user: mgr, biz: owner.biz } };
}
const rj = (who) => ({ 'x-rojmel-user': String(who.user), 'x-rojmel-business': String(who.biz) });
const pumpOwner = { authorization: 'Bearer ' + sign('owner', { pump: 7, name: 'Pump Owner', kind: 'owner' }) };
const pumpLedger = { authorization: 'Bearer ' + sign('ledger', { pump: 7, name: 'Manager', kind: 'ledger' }) };
const PUMP_BIZ = 'pump-7';

async function pair(rjOwner, { pumpHeaders = pumpOwner } = {}) {
  await resetPump();
  const lc = await hit('rojmel', 'POST', 'conn', 'link-code', { headers: rj(rjOwner) }); assert.equal(lc.s, 200, JSON.stringify(lc.d));
  const l = await hit('pump', 'POST', 'conn', 'link', { headers: pumpHeaders, body: { code: lc.d.code, rojmel_url: ROJMEL } }); assert.equal(l.s, 200, JSON.stringify(l.d));
  const c = await hit('rojmel', 'POST', 'conn', 'confirm', { headers: rj(rjOwner) }); assert.equal(c.s, 200, JSON.stringify(c.d));
  const st = await hit('pump', 'GET', 'conn', 'status', { headers: pumpHeaders }); assert.equal(st.d.state, 'active', JSON.stringify(st.d));
  const rows = await Promise.all([db.query('SELECT * FROM pp_connections WHERE business_id=$1 ORDER BY created_at DESC LIMIT 1', [PUMP_BIZ]), db.query('SELECT * FROM rj_connections WHERE business_id=$1 ORDER BY created_at DESC LIMIT 1', [String(rjOwner.biz)])]);
  return { pp: rows[0].rows[0], rr: rows[1].rows[0], secret: dec(rows[0].rows[0].secret_enc) };
}
async function resetPump() { await db.query(`UPDATE pp_connections SET status='revoked' WHERE business_id=$1 AND status IN ('pending_confirm','active','suspended')`, [PUMP_BIZ]); }
// a signed message from one app to the other, built by hand so a test can tamper with it
function signed(connId, secret, body, { ts = Math.floor(Date.now() / 1000), eventId = crypto.randomUUID(), badSig = false } = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return { raw, eventId, headers: { 'x-connection-id': connId, 'x-event-id': eventId, 'x-timestamp': String(ts), 'x-signature': badSig ? 'ab'.repeat(32) : C.signature(secret, ts, eventId, raw) } };
}
const toRojmel = (m) => hit('rojmel', 'POST', 'sync', 'events', { headers: m.headers, raw: m.raw, ip: '7.7.7.7' });
const toPump = (m) => hit('pump', 'POST', 'sync', 'events', { headers: m.headers, raw: m.raw, ip: '7.7.7.7' });
const ping = () => ({ event_type: 'ping', payload: { sent_at: new Date().toISOString() } });

// ======================================================= pairing
test('pairing: code, claim, owner confirm, the secret arrives once and is stored encrypted on both sides', async () => {
  const a = await newRojmel('Pair');
  const lc = await hit('rojmel', 'POST', 'conn', 'link-code', { headers: rj(a.owner) });
  assert.equal(lc.s, 200); assert.match(lc.d.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/); assert.equal(lc.d.ttl_seconds, 600);
  const stored = (await db.query('SELECT code_hash, expires_at, used_at FROM rj_link_codes WHERE business_id=$1', [String(a.owner.biz)])).rows[0];
  assert.equal(stored.code_hash, C.sha256hex(lc.d.code)); assert.ok(!JSON.stringify(stored).includes(lc.d.code));            // only a hash is kept
  const l = await hit('pump', 'POST', 'conn', 'link', { headers: pumpOwner, body: { code: lc.d.code.toLowerCase(), rojmel_url: ROJMEL } });
  assert.equal(l.s, 200, JSON.stringify(l.d));
  assert.equal((await hit('pump', 'GET', 'conn', 'status', { headers: pumpOwner })).d.state, 'pending_confirm');
  const rs = (await hit('rojmel', 'GET', 'conn', 'status', { headers: rj(a.owner) })).d;
  assert.equal(rs.state, 'pending_confirm'); assert.equal(rs.connection.remote_name, 'Petrol pump'); assert.equal(rs.connection.remote_base_url, PUMP);
  assert.equal((await hit('rojmel', 'POST', 'conn', 'confirm', { headers: rj(a.owner) })).s, 200);
  const ps = (await hit('pump', 'GET', 'conn', 'status', { headers: pumpOwner })).d;
  assert.equal(ps.state, 'active'); assert.equal(ps.connection.remote_base_url, ROJMEL);
  assert.deepEqual([...ps.connection.permissions].sort(), ['payment.received', 'ping']);
  const pp = (await db.query('SELECT * FROM pp_connections WHERE business_id=$1 AND status=$2', [PUMP_BIZ, 'active'])).rows[0], rr = (await db.query('SELECT * FROM rj_connections WHERE business_id=$1 AND status=$2', [String(a.owner.biz), 'active'])).rows[0];
  assert.equal(pp.id, rr.id); assert.equal(dec(pp.secret_enc), dec(rr.secret_enc)); assert.equal(Buffer.from(dec(pp.secret_enc), 'base64url').length, 32);
  assert.ok(!pp.secret_enc.includes(dec(pp.secret_enc)) && pp.secret_enc.startsWith('v1.'));                                      // encrypted at rest
  assert.equal(pp.claim_token_enc, null); assert.equal(rr.claim_token_hash, null); assert.ok(rr.secret_delivered_at);
  const log = (await hit('rojmel', 'GET', 'conn', 'log', { headers: rj(a.owner) })).d.rows; assert.ok(log.some((r) => r.event_type === 'confirm'));
  await resetPump();
});
test('pairing: the claim token returns the secret once, then is dead', async () => {
  const a = await newRojmel('Once');
  const lc = (await hit('rojmel', 'POST', 'conn', 'link-code', { headers: rj(a.owner) })).d;
  const cl = await hit('rojmel', 'POST', 'conn', 'claim', { body: { code: lc.code, pump_business_id: 'pump-1', pump_business_name: 'P', pump_callback_url: PUMP }, ip: '2.2.2.2' });
  assert.equal(cl.s, 200); const t = cl.d.claim_token;
  assert.equal((await hit('rojmel', 'GET', 'conn', 'claim-status', { query: { claim_token: t } })).d.status, 'pending');
  await hit('rojmel', 'POST', 'conn', 'confirm', { headers: rj(a.owner) });
  const first = await hit('rojmel', 'GET', 'conn', 'claim-status', { query: { claim_token: t } }); assert.equal(first.d.status, 'active'); assert.ok(first.d.secret);
  assert.equal((await hit('rojmel', 'GET', 'conn', 'claim-status', { query: { claim_token: t } })).s, 404);
});
test('pairing: owner can reject; an expired code, a reused code and a wrong code all fail the same way', async () => {
  const a = await newRojmel('Bad');
  const mk = async () => (await hit('rojmel', 'POST', 'conn', 'link-code', { headers: rj(a.owner) })).d.code;
  const claim = (code, ip = '3.3.3.3') => hit('rojmel', 'POST', 'conn', 'claim', { body: { code, pump_business_id: 'p', pump_business_name: 'P', pump_callback_url: PUMP }, ip });
  const c1 = await mk(); await db.query('UPDATE rj_link_codes SET expires_at = now() - interval \'1 minute\' WHERE code_hash=$1', [C.sha256hex(c1)]);
  assert.equal((await claim(c1)).s, 404);                                                                                      // expired
  const c2 = await mk(); assert.equal((await claim(c2, '3.3.3.4')).s, 200);
  assert.equal((await hit('rojmel', 'POST', 'conn', 'reject', { headers: rj(a.owner) })).s, 200);
  assert.equal((await hit('rojmel', 'GET', 'conn', 'status', { headers: rj(a.owner) })).d.state, 'not_connected');
  assert.equal((await claim(c2, '3.3.3.5')).s, 404);                                                                           // reused
  assert.equal((await claim('ZZZZZZZZ', '3.3.3.6')).s, 404);                                                                   // wrong
  assert.equal((await hit('rojmel', 'POST', 'conn', 'link-code', { headers: rj(a.owner) })).s, 200);                           // a new code after a rejection is fine
});
test('pairing: 5 wrong tries lock the code; 5 attempts per address per 10 minutes', async () => {
  const a = await newRojmel('Lock');
  const code = (await hit('rojmel', 'POST', 'conn', 'link-code', { headers: rj(a.owner) })).d.code;
  const claim = (c, ip) => hit('rojmel', 'POST', 'conn', 'claim', { body: { code: c, pump_business_id: 'p', pump_business_name: 'P', pump_callback_url: PUMP }, ip });
  for (let i = 0; i < 5; i++) assert.equal((await claim('ABCDEFGH', '4.4.4.' + i)).s, 404);
  assert.equal((await claim(code, '4.4.4.9')).s, 404, 'the right code is locked after 5 wrong tries');
  assert.ok((await db.query('SELECT attempts FROM rj_link_codes WHERE code_hash=$1', [C.sha256hex(code)])).rows[0].attempts >= 5);
  for (let i = 0; i < 5; i++) await claim('ABCDEFGH', '8.8.8.8');
  assert.equal((await claim('ABCDEFGH', '8.8.8.8')).s, 429);
});
test('pairing: only the owner can start, confirm, or disconnect (checked on the server) and addresses must be https', async () => {
  const a = await newRojmel('Roles');
  assert.equal((await hit('rojmel', 'POST', 'conn', 'link-code', { headers: rj(a.mgr) })).s, 403);
  assert.equal((await hit('rojmel', 'POST', 'conn', 'confirm', { headers: rj(a.mgr) })).s, 403);
  assert.equal((await hit('rojmel', 'POST', 'conn', 'disconnect', { headers: rj(a.mgr) })).s, 403);
  assert.equal((await hit('rojmel', 'GET', 'conn', 'status', { headers: rj(a.mgr) })).s, 403);
  assert.equal((await hit('pump', 'POST', 'conn', 'link', { headers: pumpLedger, body: { code: 'ABCDEFGH', rojmel_url: ROJMEL } })).s, 403);
  assert.equal((await hit('pump', 'POST', 'conn', 'disconnect', { headers: pumpLedger })).s, 403);
  assert.equal((await hit('pump', 'POST', 'conn', 'link', { body: { code: 'ABCDEFGH', rojmel_url: ROJMEL } })).s, 401);
  const code = (await hit('rojmel', 'POST', 'conn', 'link-code', { headers: rj(a.owner) })).d.code;
  assert.equal((await hit('pump', 'POST', 'conn', 'link', { headers: pumpOwner, body: { code, rojmel_url: 'http://rojmel.test/rojmel' } })).s, 400);
  assert.equal((await hit('pump', 'POST', 'conn', 'link', { headers: pumpOwner, body: { code, rojmel_url: 'https://127.0.0.1/rojmel' } })).s, 400);
  assert.equal((await hit('pump', 'POST', 'conn', 'link', { headers: pumpOwner, body: { code: 'not a code', rojmel_url: ROJMEL } })).s, 400);
  assert.equal((await hit('rojmel', 'POST', 'conn', 'claim', { body: { code, pump_business_id: 'p', pump_business_name: 'P', pump_callback_url: 'http://pump.test' }, ip: '6.6.6.6' })).s, 400);
});

// ======================================================= signed messages
test('messages: a valid signed ping is accepted both ways; the round trip is measured', async () => {
  const a = await newRojmel('Ping'); const { pp, secret } = await pair(a.owner);
  const t = await hit('pump', 'POST', 'conn', 'send-test', { headers: pumpOwner }); assert.equal(t.d.ok, true); assert.ok(t.d.rtt_ms >= 0);
  const t2 = await hit('rojmel', 'POST', 'conn', 'send-test', { headers: rj(a.owner) }); assert.equal(t2.d.ok, true);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rj_inbox WHERE connection_id=$1', [pp.id])).rows[0].n, 1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM pp_inbox WHERE connection_id=$1', [pp.id])).rows[0].n, 1);
  assert.equal((await hit('pump', 'GET', 'conn', 'status', { headers: pumpOwner })).d.connection.last_rtt_ms >= 0, true);
  const sent = net.calls.filter((c) => /sync\/events/.test(c.url)).pop(); assert.ok(sent.headers['x-signature'] && sent.headers['x-timestamp'] && sent.headers['x-event-id'] && sent.headers['x-connection-id']);
  const st = await hit('rojmel', 'GET', 'sync', 'status', { headers: signed(pp.id, secret, '').headers }); assert.equal(st.s, 200); assert.equal(st.d.status, 'active');
  assert.equal((await hit('rojmel', 'GET', 'sync', 'status', { headers: signed(pp.id, secret, '', { badSig: true }).headers })).s, 401);
  const log = (await hit('pump', 'GET', 'conn', 'log', { headers: pumpOwner })).d.rows; assert.ok(log.some((r) => r.direction === 'out' && r.event_type === 'ping' && r.outcome === 'sent') && log.some((r) => r.direction === 'in' && r.event_type === 'ping' && r.outcome === 'accepted'));
  await resetPump();
});
test('messages: tampered body, old timestamp, replay, wrong permission, unknown connection', async () => {
  const a = await newRojmel('Guard'); const { pp, secret } = await pair(a.owner);
  const good = signed(pp.id, secret, ping()); assert.equal((await toRojmel(good)).s, 200);
  const tampered = signed(pp.id, secret, ping()); tampered.raw = tampered.raw.replace('ping', 'pong'); assert.equal((await toRojmel(tampered)).s, 401);
  assert.equal((await toRojmel(signed(pp.id, secret, ping(), { ts: Math.floor(Date.now() / 1000) - 301 }))).s, 401);
  assert.equal((await toRojmel(signed(pp.id, secret, ping(), { ts: Math.floor(Date.now() / 1000) + 400 }))).s, 401);
  assert.equal((await toRojmel(signed(pp.id, 'a-different-secret', ping()))).s, 401);
  const again = await toRojmel(good); assert.equal(again.s, 200); assert.equal(again.d.duplicate, true);                      // replay: no re-processing
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rj_inbox WHERE event_id=$1', [good.eventId])).rows[0].n, 1);
  assert.equal((await toRojmel(signed(pp.id, secret, { event_type: 'payment.received', payload: {} }))).s, 403);               // Rojmel does not accept what only Rojmel may send
  assert.equal((await toRojmel(signed(pp.id, secret, { event_type: 'something.else', payload: {} }))).s, 403);
  assert.equal((await toRojmel(signed(pp.id, secret, { event_type: 'shift.tallied', payload: {} }))).s, 501);                  // allowed but not built yet
  assert.equal((await toRojmel(signed(pp.id, secret, { event_type: 'shift.reversed', payload: {} }))).s, 501);
  assert.equal((await toPump(signed(pp.id, secret, { event_type: 'payment.received', payload: {} }))).s, 501);
  assert.equal((await toPump(signed(pp.id, secret, { event_type: 'shift.tallied', payload: {} }))).s, 403);                    // the pump does not accept what only the pump sends
  assert.equal((await toRojmel(signed(pp.id, secret, '{not json'))).s, 400);
  assert.equal((await toRojmel(signed(crypto.randomUUID(), secret, ping()))).s, 401);
  assert.equal((await toRojmel({ headers: { 'x-connection-id': 'nope' }, raw: '{}' })).s, 401);
  const big = signed(pp.id, secret, { event_type: 'ping', payload: { x: 'a'.repeat(C.BODY_LIMIT) } }); assert.equal((await toRojmel(big)).s, 413);
  const log = (await hit('rojmel', 'GET', 'conn', 'log', { headers: rj(a.owner) })).d.rows;
  assert.ok(log.some((r) => r.outcome === 'rejected' && /signature/.test(r.reason)) && log.some((r) => r.outcome === 'duplicate'));
  assert.ok(!JSON.stringify(log).includes(secret));                                                                              // the secret is never written to the log
  await resetPump();
});
test('messages: 60 events a minute per connection; 10 bad signatures in a row suspend it', async () => {
  const a = await newRojmel('Rate'); const { pp, secret } = await pair(a.owner);
  await db.query('DELETE FROM rj_sync_rate'); let last;
  for (let i = 0; i < 61; i++) last = await toRojmel(signed(pp.id, secret, ping()));
  assert.equal(last.s, 429);
  await db.query('DELETE FROM rj_sync_rate');
  for (let i = 0; i < 10; i++) assert.equal((await toRojmel(signed(pp.id, secret, ping(), { badSig: true }))).s, 401);
  assert.equal((await db.query('SELECT status FROM rj_connections WHERE id=$1', [pp.id])).rows[0].status, 'suspended');
  assert.equal((await toRojmel(signed(pp.id, secret, ping()))).s, 401);                                                         // even a good message is refused now
  assert.equal((await hit('rojmel', 'GET', 'conn', 'status', { headers: rj(a.owner) })).d.state, 'suspended');
  await resetPump();
});

// ======================================================= key rotation, disconnect
test('rotate: the new key replaces the old one on both sides; the old key works for 24 hours, then not', async () => {
  const a = await newRojmel('Rotate'); const { pp, secret: s1 } = await pair(a.owner);
  const r = await hit('pump', 'POST', 'conn', 'rotate', { headers: pumpOwner }); assert.equal(r.d.ok, true, JSON.stringify(r.d));
  const P = (await db.query('SELECT * FROM pp_connections WHERE id=$1', [pp.id])).rows[0], R = (await db.query('SELECT * FROM rj_connections WHERE id=$1', [pp.id])).rows[0];
  const s2 = dec(P.secret_enc); assert.notEqual(s2, s1); assert.equal(dec(R.secret_enc), s2); assert.equal(dec(P.secret_prev_enc), s1); assert.equal(dec(R.secret_prev_enc), s1); assert.equal(P.secret_next_enc, null);
  assert.ok(new Date(R.secret_prev_expires_at) > new Date(Date.now() + 23 * 3600e3));
  assert.equal((await toRojmel(signed(pp.id, s2, ping()))).s, 200); assert.equal((await toRojmel(signed(pp.id, s1, ping()))).s, 200);      // new and old both accepted
  assert.equal((await hit('pump', 'POST', 'conn', 'send-test', { headers: pumpOwner })).d.ok, true);                                      // and the apps keep talking
  await db.query(`UPDATE rj_connections SET secret_prev_expires_at = now() - interval '1 minute' WHERE id=$1`, [pp.id]);
  assert.equal((await toRojmel(signed(pp.id, s1, ping()))).s, 401);                                                                        // old key expired
  assert.equal((await toRojmel(signed(pp.id, s2, ping()))).s, 200);
  const ob = (await db.query(`SELECT payload FROM pp_outbox WHERE event_type='connection.rotate'`)).rows[0]; assert.deepEqual(ob.payload, { redacted: true });
  const ib = (await db.query(`SELECT payload FROM rj_inbox WHERE event_type='connection.rotate'`)).rows[0]; assert.deepEqual(ib.payload, { redacted: true });   // keys are not kept in the message tables
  await resetPump();
});
test('disconnect: a signed revoke reaches the other side; everything is refused after; synced data stays', async () => {
  const a = await newRojmel('Bye'); const { pp, secret } = await pair(a.owner);
  assert.equal((await hit('pump', 'POST', 'conn', 'send-test', { headers: pumpOwner })).d.ok, true);
  const d = await hit('pump', 'POST', 'conn', 'disconnect', { headers: pumpOwner }); assert.equal(d.d.ok, true);
  assert.equal((await db.query('SELECT status FROM pp_connections WHERE id=$1', [pp.id])).rows[0].status, 'revoked');
  assert.equal((await db.query('SELECT status, secret_enc FROM rj_connections WHERE id=$1', [pp.id])).rows[0].status, 'revoked');
  assert.equal((await db.query('SELECT secret_enc FROM pp_connections WHERE id=$1', [pp.id])).rows[0].secret_enc, null);               // the key is wiped once the other side knows
  assert.equal((await toRojmel(signed(pp.id, secret, ping()))).s, 401);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rj_inbox WHERE connection_id=$1 AND event_type=$2', [pp.id, 'ping'])).rows[0].n, 1);   // already-synced data stays
  assert.equal((await hit('rojmel', 'POST', 'conn', 'send-test', { headers: rj(a.owner) })).s, 409);
  const log = (await hit('rojmel', 'GET', 'conn', 'log', { headers: rj(a.owner) })).d.rows; assert.ok(log.some((r) => r.event_type === 'connection.revoke' && r.direction === 'in'));
  const again = await newRojmel('Again'); await pair(again.owner);                                                                       // a new connection can be made afterwards
  await resetPump();
});

// ======================================================= outbox and retries
test('outbox: remote down -> retries with the planned waits -> delivered exactly once when it is back', async () => {
  const a = await newRojmel('Outbox'); const { pp } = await pair(a.owner);
  net.down.rojmel = true;
  const t = await hit('pump', 'POST', 'conn', 'send-test', { headers: pumpOwner }); assert.equal(t.d.ok, false); assert.equal(t.d.queued, true);
  let ob = (await db.query(`SELECT * FROM pp_outbox WHERE connection_id=$1 AND event_type='ping'`, [pp.id])).rows[0];
  assert.equal(ob.status, 'pending'); assert.equal(ob.attempts, 1); assert.match(ob.last_error, /reach/);
  const wait = (row) => Math.round((new Date(row.next_attempt_at) - Date.now()) / 1000);
  assert.ok(Math.abs(wait(ob) - 60) < 5, 'first retry in about 1 minute, got ' + wait(ob));
  assert.equal(await sides().pump.flushDue(), 0, 'nothing is due yet');
  const waits = [60, 300, 900, 3600, 21600, 21600];
  for (let i = 1; i < waits.length; i++) {
    await db.query(`UPDATE pp_outbox SET next_attempt_at = now() WHERE id=$1`, [ob.id]); await sides().pump.flushDue();
    ob = (await db.query('SELECT * FROM pp_outbox WHERE id=$1', [ob.id])).rows[0]; assert.equal(ob.attempts, i + 1);
    assert.ok(Math.abs(wait(ob) - waits[i]) < 5, `attempt ${i + 1}: wait ${wait(ob)} should be ${waits[i]}`);
  }
  assert.equal((await hit('pump', 'GET', 'conn', 'status', { headers: pumpOwner })).d.waiting, 1);
  net.down.rojmel = false;
  await db.query(`UPDATE pp_outbox SET next_attempt_at = now() WHERE id=$1`, [ob.id]); assert.equal(await sides().pump.flushDue(), 1);
  ob = (await db.query('SELECT * FROM pp_outbox WHERE id=$1', [ob.id])).rows[0]; assert.equal(ob.status, 'sent'); assert.ok(ob.sent_at);
  assert.equal(await sides().pump.flushDue(), 0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rj_inbox WHERE event_id=$1', [ob.event_id])).rows[0].n, 1);       // once
  assert.equal((await hit('pump', 'GET', 'conn', 'status', { headers: pumpOwner })).d.waiting, 0);
  await resetPump();
});
test('outbox: a delivered-but-unacknowledged event is not processed twice; 401/403 stop retrying; 3 days gives up; Retry now works', async () => {
  const a = await newRojmel('Outbox2'); const { pp, secret } = await pair(a.owner);
  // the remote processed it but the answer was lost: the retry is answered "duplicate" and counts as sent
  const m = signed(pp.id, secret, ping()); assert.equal((await toRojmel(m)).s, 200);
  await db.query(`INSERT INTO pp_outbox (business_id, connection_id, event_id, event_type, payload) VALUES ($1,$2,$3,'ping','{}')`, [PUMP_BIZ, pp.id, m.eventId]);
  assert.equal(await sides().pump.flushDue(), 1);
  assert.equal((await db.query('SELECT status FROM pp_outbox WHERE event_id=$1', [m.eventId])).rows[0].status, 'sent');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM rj_inbox WHERE event_id=$1', [m.eventId])).rows[0].n, 1);
  // the other side no longer knows this connection: refused, no more retries, the owner sees a problem
  const keep = (await db.query('SELECT status FROM rj_connections WHERE id=$1', [pp.id])).rows[0].status;
  await db.query(`UPDATE rj_connections SET status='suspended' WHERE id=$1`, [pp.id]);
  await hit('pump', 'POST', 'conn', 'send-test', { headers: pumpOwner });
  const ob = (await db.query(`SELECT * FROM pp_outbox WHERE connection_id=$1 AND event_type='ping' AND status='failed'`, [pp.id])).rows[0]; assert.ok(ob); assert.match(ob.last_error, /401/);
  const st = (await hit('pump', 'GET', 'conn', 'status', { headers: pumpOwner })).d; assert.equal(st.state, 'problem'); assert.match(st.connection.last_error, /reconnect/); assert.equal(st.failed, 1);
  await db.query(`UPDATE rj_connections SET status=$2 WHERE id=$1`, [pp.id, keep]);
  const rn = await hit('pump', 'POST', 'conn', 'retry', { headers: pumpOwner }); assert.equal(rn.s, 200, JSON.stringify(rn.d));
  assert.equal((await db.query('SELECT status FROM pp_outbox WHERE id=$1', [ob.id])).rows[0].status, 'sent');
  assert.equal((await hit('pump', 'GET', 'conn', 'status', { headers: pumpOwner })).d.state, 'active');
  // 3 days of failing: give up
  net.down.rojmel = true; await hit('pump', 'POST', 'conn', 'send-test', { headers: pumpOwner });
  await db.query(`UPDATE pp_outbox SET created_at = now() - interval '4 days', next_attempt_at = now() WHERE status='pending'`); await sides().pump.flushDue();
  const gone = (await db.query(`SELECT * FROM pp_outbox WHERE status='failed' AND last_error LIKE 'Gave up%'`)).rows; assert.equal(gone.length, 1);
  net.down.rojmel = false; await resetPump();
});
test('the sender only ever uses the stored address, never one from an incoming message', async () => {
  const a = await newRojmel('Fixed'); const { pp, secret } = await pair(a.owner);
  const before = net.calls.length;
  const m = signed(pp.id, secret, ping()); m.headers['x-callback-url'] = 'https://evil.test'; m.headers['host'] = 'evil.test'; m.headers['x-forwarded-host'] = 'evil.test';
  assert.equal((await toRojmel(m)).s, 200);
  assert.equal((await db.query('SELECT remote_base_url FROM rj_connections WHERE id=$1', [pp.id])).rows[0].remote_base_url, PUMP);
  assert.equal(net.calls.length, before);
  await resetPump();
});


// the way Vercel really delivers it: through the health function, body not pre-parsed (a stream), the raw bytes are what gets signed
test('the real entry point reads the raw body itself, so a signature over those exact bytes verifies', async () => {
  const { Readable } = await import('node:stream'); const health = (await import('../../api/health.js')).default;
  const a = await newRojmel('Stream'); const { pp, secret } = await pair(a.owner);
  const send = async (body, q) => {
    const m = signed(pp.id, secret, body); let out; const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { out = { s: this.code, d: b }; } };
    const req = Object.assign(Readable.from([Buffer.from(m.raw.slice(0, 7)), Buffer.from(m.raw.slice(7))]), { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4', ...m.headers }, query: q });
    await health(req, res); return out;
  };
  const ok = await send(ping(), { sync: 'events', app: 'rojmel' }); assert.equal(ok.s, 200, JSON.stringify(ok.d)); assert.equal(ok.d.ok, true);
  const odd = await send('{"event_type":"ping",  "payload":{"k":"v" }}', { sync: 'events', app: 'rojmel' });                          // odd spacing: still the same bytes that were signed
  assert.equal(odd.s, 200, JSON.stringify(odd.d));
  const big = await send({ event_type: 'ping', payload: { x: 'a'.repeat(C.BODY_LIMIT) } }, { sync: 'events', app: 'rojmel' }); assert.equal(big.s, 413);
  await resetPump();
});
