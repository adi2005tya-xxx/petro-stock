import { api } from './api.js';

// Close-shift entries (a meter reading, a dip, testing litres, who is on a nozzle) that could not reach the server are kept on the phone and sent later, oldest first.
// A newer entry for the same thing replaces the older one, and each one is only ever removed after the server has accepted it.
const K = 'close-queue-v1';
const read = () => { try { return JSON.parse(localStorage.getItem(K)) || []; } catch { return []; } };
const write = (v) => { try { localStorage.setItem(K, JSON.stringify(v)); } catch { /* ignore */ } };
export const QUEUEABLE = new Set(['meter', 'dip', 'testing', 'next_crew']);
const keyOf = (b) => (b.action === 'meter' ? `meter:${b.nozzle_id}:${'worker_id' in b && !('closing' in b) ? 'w' : 'c'}` : b.action === 'dip' ? `dip:${b.tank}:${'opening_litres' in b ? 'o' : 'd'}` : b.action);
export const cqCount = () => read().length;
export function cqAdd(shiftId, body) { const k = keyOf(body); write([...read().filter((e) => e.k !== k || e.shiftId !== shiftId), { k, shiftId, body, t: Date.now() }]); }
export async function cqFlush() {
  let sent = 0, dropped = 0; const left = [];
  const all = read(); let offline = false;
  for (const e of all) {
    if (offline) { left.push(e); continue; }
    try { await api('shifts', { method: 'POST', body: { id: e.shiftId, ...e.body, lean: true } }); sent++; }
    catch (err) { if (err.status && err.status < 500) dropped++; else { left.push(e); offline = true; } }
  }
  write(left.concat(read().filter((x) => !all.some((a) => a.t === x.t && a.k === x.k))));         // anything added while sending is kept
  if (sent) { try { window.dispatchEvent(new Event('cq-flushed')); } catch { /* ignore */ } }
  return { sent, dropped, left: left.length, failed: dropped };
}
