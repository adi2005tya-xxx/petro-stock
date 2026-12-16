// Offline-first entry queue in IndexedDB. An entry is stored here (with its client-made id) BEFORE it is sent, and removed only when the server confirms it.
// The server ignores an id it has already posted, so a retry can never create a duplicate.
import { rj, NetError } from './rapi.js';

const DB = 'rojmel-queue-v1', STORE = 'entries';
let mem = []; let idb;                                              // fallback when IndexedDB is unavailable (private window)
const open = () => (idb ||= new Promise((res, rej) => {
  try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); }
}).catch(() => null));
const tx = async (mode, fn) => { const db = await open(); if (!db) return null; return new Promise((res, rej) => { const t = db.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => res(out?.result ?? null); t.onerror = () => rej(t.error); }); };
const changed = () => { try { window.dispatchEvent(new Event('rojmel-queue')); } catch { /* ignore */ } };

export async function qAll() { const r = await tx('readonly', (s) => s.getAll()); return (r || mem).slice().sort((a, b) => a.queued_at - b.queued_at); }
export async function qPut(item) { const row = { ...item, queued_at: item.queued_at || Date.now(), status: item.status || 'pending' }; if (!(await open())) { mem = [...mem.filter((x) => x.id !== row.id), row]; } else await tx('readwrite', (s) => s.put(row)); changed(); return row; }
export async function qDel(id) { if (!(await open())) mem = mem.filter((x) => x.id !== id); else await tx('readwrite', (s) => s.delete(id)); changed(); }

let busy = null;
// Send everything that is waiting. Returns how many were posted.
export function flush() {
  if (busy) return busy;
  busy = (async () => {
    let sent = 0;
    try {
      const items = (await qAll()).filter((x) => x.status !== 'failed');
      if (!items.length) return 0;
      const r = await rj('sync', {}, { items: items.map(({ queued_at, status, error, preview, ...input }) => input) });
      for (const x of r.results) {
        const it = items.find((i) => i.id === (x.client_id || x.id)); if (!it) continue;
        if (x.status === 'ok' || x.status === 'dup') { await qDel(it.id); sent++; }
        else await qPut({ ...it, status: 'failed', error: x.error, code: x.code });   // refused (locked day, bad data): kept for the user to see
      }
    } catch (e) { if (!(e instanceof NetError)) { /* server trouble: keep them and try again later */ } }
    finally { busy = null; changed(); }
    return sent;
  })();
  return busy;
}
export function startAutoSync() {
  const go = () => flush();
  window.addEventListener('online', go); const t = setInterval(go, 20000); go();
  return () => { window.removeEventListener('online', go); clearInterval(t); };
}
