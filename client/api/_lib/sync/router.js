import { makeSync } from './core.js';
import * as C from '../../../shared/connSync.js';
import { authed } from '../auth.js';
import { query, tx } from '../db.js';

// HTTP face of the pump <-> Rojmel link. It rides on /api/health (the Vercel project is at its function limit); vercel.json rewrites
//   /api/connections/*  /api/sync/*            -> pump side
//   /rojmel/api/connections/*  /rojmel/api/sync/*  -> Rojmel side
const sides = { pump: makeSync('pump'), rojmel: makeSync('rojmel') };

const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || 'unknown';
const hostOf = (req) => String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
const lower = (h) => Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k.toLowerCase(), v]));

async function ownerOf(app, req, res) {
  if (app === 'pump') {
    const u = authed(req, res, ['owner']); if (!u) return null;
    const pumpId = u.pump ? String(u.pump) : 'main';
    let name = 'Petrol pump'; try { const r = await query('SELECT name FROM pumps WHERE id=$1', [Number(u.pump) || 0]); if (r.rows[0]) name = r.rows[0].name; } catch { /* no pumps table yet */ }
    return { biz: 'pump-' + pumpId, actor: u.name || 'owner', name, id: 'pump-' + pumpId };
  }
  const { rojmelWho } = await import('../rojmel.js');
  const a = await rojmelWho(req);
  if (a.role !== 'owner') { res.status(403).json({ error: 'Only the owner can do this' }); return null; }
  const name = await tx(async (q) => { await q("SELECT set_config('app.admin','1',true)"); return (await q('SELECT name FROM rj_businesses WHERE id=$1', [a.biz])).rows[0]?.name || 'Rojmel book'; });
  return { biz: String(a.biz), actor: a.name || 'owner', name, id: String(a.biz) };
}

function fail(res, e) {
  if (e && e.status && e.message && e.status < 600) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  console.error('sync error', e && (e.code || e.name));                 // never the message: it could carry a value
  return res.status(500).json({ error: 'Something went wrong' });
}

export default async function route(req, res) {
  const q = req.query || {}; const app = q.app === 'rojmel' ? 'rojmel' : 'pump'; const S = sides[app];
  try {
    // ---- the daily sweep: it only sends events that are already queued, and reveals nothing
    if (q.cron !== undefined) { await Promise.all([sides.pump.flushDue(20), sides.rojmel.flushDue(20)]); return res.json({ ok: true }); }

    // ---- machine to machine
    if (q.sync !== undefined) {
      const act = String(q.sync); const headers = lower(req.headers); const ip = clientIp(req);
      if (act === 'events') {
        if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
        const raw = req.rawBody;
        if (!Buffer.isBuffer(raw)) return res.status(400).json({ error: 'Body missing' });
        if (raw.length > C.BODY_LIMIT) return res.status(413).json({ error: 'Body too large' });
        return res.json(await S.receiveEvent({ headers, raw, ip }));
      }
      if (act === 'status') {
        if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
        return res.json(await S.receiveStatus({ headers, raw: Buffer.alloc(0), ip }));
      }
      return res.status(404).json({ error: 'Not found' });
    }

    // ---- connection management
    const act = String(q.conn || ''); const m = req.method; const b = req.body || {};
    if (app === 'rojmel' && act === 'claim' && m === 'POST') return res.json(await S.claim({ ip: clientIp(req), body: b }));
    if (app === 'rojmel' && act === 'claim-status' && m === 'GET') return res.json(await S.claimStatus(String(q.claim_token || '')));

    const o = await ownerOf(app, req, res); if (!o) return;                           // owner only, checked here on the server for everything below
    if (act === 'status' && m === 'GET') {
      const st = await S.status(o.biz); const own = 'https://' + hostOf(req);
      return res.json({ ...st, me: { name: o.name }, suggest_url: app === 'pump' ? own + '/rojmel' : null });
    }
    if (act === 'log' && m === 'GET') return res.json({ rows: await S.log(o.biz) });
    if (m !== 'POST') return res.status(404).json({ error: 'Not found' });
    if (app === 'rojmel' && act === 'link-code') return res.json(await S.createLinkCode(o.biz, o.actor));
    if (app === 'rojmel' && act === 'confirm') return res.json(await S.decideClaim(o.biz, o.actor, true));
    if (app === 'rojmel' && act === 'reject') return res.json(await S.decideClaim(o.biz, o.actor, false));
    if (app === 'pump' && act === 'link') return res.json(await S.link(o.biz, o.actor, { code: b.code, remoteUrl: b.rojmel_url, myUrl: 'https://' + hostOf(req), myName: o.name, myId: o.id }));
    if (act === 'send-test') return res.json(await S.sendTest(o.biz, o.actor));
    if (act === 'rotate') return res.json(await S.rotate(o.biz, o.actor));
    if (act === 'disconnect') return res.json(await S.disconnect(o.biz, o.actor));
    if (act === 'retry') return res.json(await S.retryNow(o.biz, o.actor));
    return res.status(404).json({ error: 'Not found' });
  } catch (e) { return fail(res, e); }
}

export const tickAll = () => Promise.all([sides.pump.tick(), sides.rojmel.tick()]);
