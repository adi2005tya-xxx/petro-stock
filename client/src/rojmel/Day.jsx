import { useCallback, useEffect, useMemo, useState } from 'react';
import { rj, NetError } from './rapi.js';
import { t, typeLabel, getLang } from './i18n.js';
import { inr, addDays, niceDate, engineCtx, timeOf } from './fmt.js';
import { qAll, qDel, flush } from './queue.js';
import NewEntry from './NewEntry.jsx';
import Detail from './Detail.jsx';
import { postEntry, lineView, toPaise, fromPaise } from '../../shared/rojmelEngine.js';
import { rj as api } from './rapi.js';

const cacheKey = (biz, d) => `rojmel-day-${biz}-${d}`;
const readCache = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

// A queued (not yet confirmed) entry, shown in the day with the same shape as a server line
function previewLine(item, accounts) {
  try {
    const out = postEntry(item, engineCtx(accounts)); const by = Object.fromEntries(accounts.map((a) => [a.id, a]));
    const lv = lineView(out.entries, by); const o = lv.others.find((x) => !x.key);
    const bankAcc = out.entries.map((e) => by[e.account_id]).find((a) => a.kind === 'bank');
    return { id: item.id, local: true, sync: item.status === 'failed' ? 'failed' : 'pending', error: item.error, type: item.type, kind: out.voucher.kind, mode: out.voucher.mode, note: item.note, side: lv.side, amount: fromPaise(lv.amount), cash: fromPaise(lv.cash), bank: fromPaise(lv.bank), party_id: o?.id || null, party: o?.name || bankAcc?.name || null, created_at: new Date(item.queued_at).toISOString() };
  } catch { return null; }
}

function Row({ l, onClick }) {
  const label = l.party || typeLabel(l.type);
  return (
    <button className={'rj-row' + (l.reversed_by ? ' void' : '') + (l.reversal_of ? ' rev' : '')} onClick={onClick} data-id={l.id}>
      <span className="rj-row-main"><b>{label}</b>
        <small>{[l.party ? typeLabel(l.type) : null, l.mode && l.mode !== 'cash' && t(l.mode), !l.reversal_of && l.note, l.approval === 'pending' && '⏳ ' + t('pending_approval'), l.reversal_of && t('reversal'), l.reversed_by && t('reversed'), l.by, l.created_at && timeOf(l.created_at)].filter(Boolean).join(' · ')}</small></span>
      <span className="rj-row-right"><span className={'rj-amt-' + (l.side === 'out' ? 'out' : l.side === 'in' ? 'in' : 'cr')}>{inr(l.amount, { symbol: false })}</span>
        {l.local && <small className={'rj-sync ' + l.sync}>{l.sync === 'failed' ? '⚠ ' + t('sync_failed') : '⏳ ' + t('sync_pending')}</small>}</span>
    </button>
  );
}

export default function Day({ ctx }) {
  const { session, today, quick, accounts, role } = ctx;
  const [date, setDate] = useState(today);
  const [d, setD] = useState(null); const [offline, setOffline] = useState(false); const [err, setErr] = useState('');
  const [queue, setQueue] = useState([]); const [sheet, setSheet] = useState(null); const [detail, setDetail] = useState(null); const [local, setLocal] = useState(null);
  const [undo, setUndo] = useState(null); const [tick, setTick] = useState(0);
  const lang = getLang();

  const load = useCallback(async () => {
    try { const x = await rj('day', { date }); setD(x); setOffline(false); setErr(''); try { localStorage.setItem(cacheKey(session.biz, date), JSON.stringify(x)); } catch { /* full */ } }
    catch (e) { if (e instanceof NetError) { setOffline(true); const c = readCache(cacheKey(session.biz, date)); if (c) setD(c); } else setErr(e.message); }
  }, [date, session.biz]);
  const loadQ = useCallback(async () => setQueue(await qAll()), []);
  useEffect(() => { setD(null); load(); }, [load]);
  useEffect(() => { loadQ(); const f = async () => { await loadQ(); load(); }; window.addEventListener('rojmel-queue', f); return () => window.removeEventListener('rojmel-queue', f); }, [loadQ, load]);
  useEffect(() => { if (!undo) return undefined; const i = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(i); }, [undo]);
  useEffect(() => { if (undo && Date.now() > undo.until) setUndo(null); }, [tick, undo]);

  // number keys open the quick buttons on a keyboard
  useEffect(() => {
    const f = (e) => { if (sheet || detail || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; const n = Number(e.key); if (e.key.length === 1 && n >= 1 && n <= quick.length) { e.preventDefault(); open(quick[n - 1]); } else if (e.key === '0' || e.key === 'n') { e.preventDefault(); open(null); } };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  });

  const mine = useMemo(() => queue.filter((x) => x.date === date).map((x) => previewLine(x, accounts)).filter(Boolean), [queue, date, accounts]);
  if (!d) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">{t('loading')}</p>}</div>;
  const lines = [...d.lines, ...mine.filter((m) => !d.lines.some((l) => l.id === m.id))];
  const ins = lines.filter((l) => l.side === 'in'), outs = lines.filter((l) => l.side === 'out'), cr = lines.filter((l) => l.side === 'credit');
  const sum = (a) => fromPaise(a.filter((l) => !l.reversed_by && !l.reversal_of).reduce((s, l) => s + Math.abs(toPaise(l.cash)), 0));
  const localNet = mine.filter((m) => !d.lines.some((l) => l.id === m.id)).reduce((s, l) => s + toPaise(l.cash), 0);
  const closing = fromPaise(toPaise(d.closing) + localNet);
  const open = (b) => {
    if (d.locked) { setErr(t('locked_msg')); return; }
    if (!b) return setSheet({ type: 'generic', direction: 'in', date });
    setSheet({ type: b.type, direction: b.direction, party_id: b.account_id || undefined, date });
  };
  const saved = (info) => { setSheet(null); setUndo({ ...info, until: Date.now() + 60000 }); if (info.date !== date) setDate(info.date); load(); loadQ(); };
  async function undoNow() {
    const u = undo; setUndo(null);
    try { const left = (await qAll()).find((x) => x.id === u.id); if (left) await qDel(u.id); else await api('reverse', {}, { id: u.id, reason: 'Undo' }); } catch (e) { setErr(e.message); }
    load(); loadQ();
  }
  const secs = undo ? Math.max(0, Math.ceil((undo.until - Date.now()) / 1000)) : 0;
  const unsynced = queue.length;

  return (
    <>
      {(offline || unsynced > 0) && <div className={'rj-banner' + (offline ? ' off' : '')}>{offline ? t('offline') : ''} {unsynced > 0 && <b>{t('unsynced', { n: unsynced })}</b>} {unsynced > 0 && !offline && <button className="rj-link" onClick={() => flush()}>{t('retry')}</button>}</div>}
      <div className="rj-card rj-datebar">
        {role !== 'staff' && <button className="rj-btn" aria-label="‹" onClick={() => setDate(addDays(date, -1))}>‹</button>}
        <label className="rj-datepick"><b>{niceDate(date, lang)}</b>{date === today && <small>{t('today')}</small>}{role !== 'staff' && <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label={t('date')} />}</label>
        {role !== 'staff' && <button className="rj-btn" aria-label="›" onClick={() => setDate(addDays(date, 1))}>›</button>}
        {d.locked && <span className="rj-lock" title={t('day_locked')} aria-label={t('day_locked')}>🔒</span>}
      </div>

      <div className="rj-bal">
        <div className="rj-card"><small>{t('opening_cash')}</small><b data-testid="opening">{inr(d.opening)}</b>{toPaise(d.bank_opening) !== 0 && <small className="rj-muted">{t('bank_now')} {inr(d.bank_opening)}</small>}</div>
        <div className="rj-card rj-close"><small>{t('closing_cash')}</small><b data-testid="closing">{inr(closing)}</b>{localNet !== 0 && <small className="rj-muted">{t('incl_unsynced')}</small>}</div>
      </div>
      {d.pending > 0 && <div className="rj-banner">⏳ {t('pending_block', { n: d.pending })}</div>}

      {!d.locked && (
        <div className="rj-quick" aria-label={t('quick')}>
          {quick.map((b, i) => <button key={b.id} className="rj-qbtn" data-testid={'quick-' + b.id} onClick={() => open(b)}><span className="rj-qi">{b.custom ? b.icon : ICON[b.type] || '＋'}</span><span>{b.custom ? b.name : typeLabel(b.type)}</span><kbd>{i + 1}</kbd></button>)}
          <button className="rj-qbtn other" data-testid="quick-other" onClick={() => open(null)}><span className="rj-qi">＋</span><span>{t('other_entry')}</span><kbd>0</kbd></button>
        </div>)}

      <div className="rj-cols">
        <div className="rj-card">
          <div className="rj-colh in"><b>{t('jama_head')}</b><span data-testid="sum-in">{inr(sum(ins))}</span></div>
          {!ins.length && <p className="rj-muted rj-empty">{t('nothing_in')}</p>}
          {ins.map((l) => <Row key={l.id} l={l} onClick={() => (l.local ? setLocal(l) : setDetail(l))} />)}
        </div>
        <div className="rj-card">
          <div className="rj-colh out"><b>{t('naam_head')}</b><span data-testid="sum-out">{inr(sum(outs))}</span></div>
          {!outs.length && <p className="rj-muted rj-empty">{t('nothing_out')}</p>}
          {outs.map((l) => <Row key={l.id} l={l} onClick={() => (l.local ? setLocal(l) : setDetail(l))} />)}
        </div>
      </div>
      {cr.length > 0 && <div className="rj-card"><div className="rj-colh"><b>{t('credit_head')}</b></div>{cr.map((l) => <Row key={l.id} l={l} onClick={() => (l.local ? setLocal(l) : setDetail(l))} />)}</div>}

      <div className="rj-card rj-sum">
        <div><span>{t('opening_cash')}</span><b>{inr(d.opening)}</b></div>
        <div><span>+ {t('cash_in')}</span><b className="g">{inr(d.totals.cash_in)}</b></div>
        <div><span>− {t('cash_out')}</span><b className="r">{inr(d.totals.cash_out)}</b></div>
        <div className="tot"><span>{t('closing_cash')}</span><b>{inr(closing)}</b></div>
      </div>
      {err && <p className="rj-err" role="alert">{err}</p>}

      {undo && <div className="rj-undo" role="status"><span><b>✓ {undo.text}</b>{queue.some((x) => x.id === undo.id) && <small> · {t('sync_pending')}</small>}</span><button className="rj-btn" onClick={undoNow}>{t('undo_in', { s: secs })}</button></div>}
      {sheet && <NewEntry ctx={{ ...ctx, lines: d.lines }} preset={sheet} onClose={() => setSheet(null)} onSaved={saved} />}
      {detail && <Detail id={detail.id} line={detail} role={role} onClose={() => setDetail(null)} onChanged={load} />}
      {local && (
        <div className="rj-modal" onMouseDown={(e) => e.target === e.currentTarget && setLocal(null)}><div className="rj-sheet">
          <div className="rj-sheet-h"><b>{typeLabel(local.type)}</b><button className="rj-x" onClick={() => setLocal(null)}>×</button></div>
          <div className={'rj-detail-amt ' + local.side}>{inr(local.amount)}</div>
          <p className={local.sync === 'failed' ? 'rj-err' : 'rj-muted'}>{local.sync === 'failed' ? '⚠ ' + (local.error || t('sync_failed')) : '⏳ ' + t('sync_pending')}</p>
          <div className="rj-actions"><button className="rj-btn danger" onClick={async () => { await qDel(local.id); setLocal(null); }}>{t('discard')}</button><button className="rj-btn pri" onClick={async () => { const it = (await qAll()).find((x) => x.id === local.id); if (it) { const { qPut } = await import('./queue.js'); await qPut({ ...it, status: 'pending', error: undefined }); } setLocal(null); flush(); }}>{t('retry')}</button></div>
        </div></div>)}
    </>
  );
}
const ICON = { sale: '🛒', credit_sale: '📒', collect: '💰', credit_purchase: '📦', supplier_pay: '🚚', expense: '🧾', bank_deposit: '🏦', bank_withdraw: '🏧', drawings: '👤', capital_in: '➕', staff_advance: '🧑‍🔧' };
