import { useCallback, useEffect, useMemo, useState } from 'react';
import { rj, NetError } from './rapi.js';
import { t, typeLabel, getLang } from './i18n.js';
import { inr, addDays, niceDate, engineCtx, timeOf } from './fmt.js';
import { qAll, qDel, qPut, flush } from './queue.js';
import NewEntry from './NewEntry.jsx';
import Detail from './Detail.jsx';
import Recent, { itemLabel } from './Recent.jsx';
import Icon from './Icon.jsx';
import { useWide, usePhone } from './useMedia.js';
import { postEntry, lineView, toPaise, fromPaise, TYPES } from '../../shared/rojmelEngine.js';

const cacheKey = (biz, d) => `rojmel-day-${biz}-${d}`;
const readCache = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

// A queued (not yet confirmed) entry, shown in the day with the same shape as a server line
function previewLine(item, accounts, who) {
  try {
    const out = postEntry(item, engineCtx(accounts)); const by = Object.fromEntries(accounts.map((a) => [a.id, a]));
    const lv = lineView(out.entries, by); const o = lv.others.find((x) => !x.key);
    const bankAcc = out.entries.map((e) => by[e.account_id]).find((a) => a.kind === 'bank');
    return { id: item.id, local: true, sync: item.status === 'failed' ? 'failed' : 'pending', error: item.error, type: item.type, kind: out.voucher.kind, mode: out.voucher.mode, note: item.note, side: lv.side, amount: fromPaise(lv.amount), cash: fromPaise(lv.cash), bank: fromPaise(lv.bank), party_id: o?.id || null, party: o?.name || bankAcc?.name || null, by: who, created_at: new Date(item.queued_at).toISOString() };
  } catch { return null; }
}

const tag = (l) => (l.mode === 'upi' ? t('upi') : l.mode === 'cheque' ? t('cheque') : l.mode === 'bank' ? t('bank') : t('cash'));
const isCash = (l) => toPaise(l.cash) !== 0;
const live = (l) => !l.reversed_by && !l.reversal_of;

const letter = (l) => (l.mode === 'upi' ? 'U' : l.mode === 'bank' || l.mode === 'cheque' ? 'B' : 'C');
// a line reads: amount, type (C cash / U upi / B bank), description
function Row({ l, onClick }) {
  const cash = isCash(l);
  return (
    <button className={'rj-row' + (l.reversed_by ? ' void' : '') + (cash ? '' : ' bankline')} onClick={(e) => { e.stopPropagation(); onClick(); }} data-id={l.id} title={tag(l) + (l.note ? ' · ' + l.note : '')}>
      <span className={'rj-row-right ' + (l.side === 'out' ? 'out' : l.side === 'in' ? 'in' : 'cr')}><span className={'rj-amt-' + (l.side === 'out' ? 'out' : l.side === 'in' ? 'in' : 'cr')}>{inr(l.amount, { symbol: false })}</span></span>
      <span className={'rj-mode ' + letter(l)} aria-label={tag(l)}>{letter(l)}</span>
      <span className="rj-row-main"><b>{l.party || typeLabel(l.type)}</b>
        {l.local && l.sync === 'failed' && <small className="rj-rowerr">{t('not_saved')}: {l.error || t('sync_failed')}</small>}
        {l.local && l.sync !== 'failed' && <small className="rj-rowerr pend">{t('sync_pending')}</small>}</span>
    </button>
  );
}

export default function Day({ ctx }) {
  const { session, today, accounts, role, me } = ctx;
  const wide = useWide(), phone = usePhone();
  const [date, setDate] = useState(ctx.openDate || today);
  const [d, setD] = useState(null); const [offline, setOffline] = useState(false); const [err, setErr] = useState('');
  const [queue, setQueue] = useState([]); const [sheet, setSheet] = useState(null); const [inline, setInline] = useState(null); const [detail, setDetail] = useState(null); const [local, setLocal] = useState(null);
  const [undo, setUndo] = useState(null); const [tick, setTick] = useState(0); const [items, setItems] = useState([]); const [tab, setTab] = useState('in'); const [reopen, setReopen] = useState(null);
  const lang = getLang();

  const load = useCallback(async () => {
    try { const x = await rj('day', { date }); setD(x); setOffline(false); setErr(''); try { localStorage.setItem(cacheKey(session.biz, date), JSON.stringify(x)); } catch { /* full */ } }
    catch (e) { if (e instanceof NetError) { setOffline(true); const c = readCache(cacheKey(session.biz, date)); if (c) setD(c); } else setErr(e.message); }
  }, [date, session.biz]);
  const loadItems = useCallback(() => rj('suggest').then((x) => setItems(x.items)).catch(() => {}), []);
  const loadQ = useCallback(async () => setQueue(await qAll()), []);
  useEffect(() => { setD(null); load(); }, [load]);
  useEffect(() => { loadItems(); }, [loadItems]);
  useEffect(() => { loadQ(); const f = async () => { await loadQ(); load(); loadItems(); }; window.addEventListener('rojmel-queue', f); return () => window.removeEventListener('rojmel-queue', f); }, [loadQ, load, loadItems]);
  useEffect(() => { if (!undo) return undefined; const i = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(i); }, [undo]);
  useEffect(() => { if (undo && Date.now() > undo.until) setUndo(null); }, [tick, undo]);

  const status = d?.status || 'open';
  const canAdd = !!d && (status === 'open' || (status === 'counted' && role === 'owner')) && role !== 'ca';

  const startAdd = useCallback((side, preset = {}) => {
    if (!canAdd) return;
    const base = { type: 'generic', direction: side, date, ...preset };
    if (wide) setInline({ side, preset: base, n: Date.now() }); else setSheet(base);
  }, [canAdd, wide, date]);
  const pick = (i) => {
    const dir = i.type === 'generic' ? i.direction : TYPES[i.type]?.dir;
    const p = { type: i.type, direction: i.direction || undefined, party_id: i.party_id || undefined, mode: i.mode, date };
    if (wide && (dir === 'in' || dir === 'out') && !TYPES[i.type].cashOnly && i.type !== 'bank_deposit' && i.type !== 'bank_withdraw') setInline({ side: dir, preset: p, n: Date.now() }); else if (canAdd) setSheet(p);
  };

  // J = new Jama, N = new Naam, / = search a party
  useEffect(() => {
    const f = (e) => {
      if (sheet || detail || reopen || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'j') { e.preventDefault(); startAdd('in'); }
      else if (k === 'n') { e.preventDefault(); startAdd('out'); }
      else if (e.key === '/') { e.preventDefault(); if (inline) document.querySelector('[data-testid="picker-search"]')?.focus(); else { const q = document.querySelector('[data-testid="quick-search"]'); if (q) q.focus(); else { startAdd('in'); setTimeout(() => document.querySelector('[data-testid="picker-search"]')?.focus(), 80); } } }
    };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, [sheet, detail, reopen, inline, startAdd]);

  const mine = useMemo(() => queue.filter((x) => x.date === date).map((x) => previewLine(x, accounts, me.user.name)).filter(Boolean), [queue, date, accounts, me.user.name]);
  if (!d) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">{t('loading')}</p>}</div>;

  const lines = [...d.lines, ...mine.filter((m) => !d.lines.some((l) => l.id === m.id))];
  const ins = lines.filter((l) => l.side === 'in'), outs = lines.filter((l) => l.side === 'out'), cr = lines.filter((l) => l.side === 'credit');
  const cashSum = (a) => a.filter((l) => live(l) && isCash(l)).reduce((s, l) => s + Math.abs(toPaise(l.cash)), 0);
  const opening = toPaise(d.opening), jamaCash = cashSum(ins), naamCash = cashSum(outs);
  const closed = status === 'locked';
  const counted = d.close?.counted_cash ? toPaise(d.close.counted_cash) : null;
  const jamaTotal = opening + jamaCash;
  const naamTotal = naamCash + (closed && counted !== null ? counted : 0);
  const short = naamCash > jamaTotal;                                                  // more cash paid out than was ever in the till today
  const real = lines.filter((l) => live(l) && l.side !== 'credit' || (live(l) && l.side === 'credit'));
  const names = [...new Set(real.map((l) => l.by).filter(Boolean))];
  const saved = (info) => { setSheet(null); setInline(null); setUndo({ ...info, until: Date.now() + 4000 }); if (info.date !== date) setDate(info.date); load(); loadQ(); loadItems(); };
  const unsynced = queue.length;
  const pinItem = async (i) => { try { await rj('pin_toggle', {}, { type: i.type, party_id: i.party_id, mode: i.mode, direction: i.direction }); loadItems(); } catch (e) { setErr(e.message); } };
  const shown = (a) => a.filter((l) => !l.reversal_of);
  const open = (l) => (l.local ? setLocal(l) : setDetail(l));

  // a plain function, not a component: a component defined here would be re-created on every tick and wipe a half-typed entry
  const renderCol = (side) => {
    const rows = shown(side === 'in' ? ins : outs); const isIn = side === 'in';
    const total = isIn ? jamaTotal : naamTotal;
    return (
      <section key={side} className={'rj-pcol ' + (isIn ? 'jama' : 'naam') + (phone && tab !== side ? ' hidden' : '')} data-testid={isIn ? 'col-jama' : 'col-naam'}>
        {!phone && <div className="rj-pcol-h"><span>{(isIn ? t('jama_head') : t('naam_head')).replace('·', '·').toUpperCase()}</span><span className="sub">{inr(fromPaise(total), { symbol: false })}</span></div>}
        <div className="rj-pcol-body" data-testid={isIn ? 'body-jama' : 'body-naam'} onClick={(e) => { if (e.target === e.currentTarget) startAdd(side); }}>
          {isIn && (
            <div className="rj-open" data-testid="pichli">
              <span className="rj-open-l"><Icon n="lock" size={12} /><span><b>{t('pichli')}</b>{!d.prev_locked && <small className="rj-warnline">{t('prev_not_closed')}</small>}</span></span>
              <span className="rj-open-amt">{inr(d.opening, { symbol: false })}</span>
            </div>)}
          {rows.map((l) => <Row key={l.id} l={l} onClick={() => open(l)} />)}
          {!isIn && closed && counted !== null && <div className="rj-open aaj" data-testid="aaj"><span className="rj-open-l"><Icon n="lock" size={12} /><b>{t('aaj')}</b></span><span className="rj-open-amt">{inr(fromPaise(counted), { symbol: false })}</span></div>}
          {inline && inline.side === side && <NewEntry key={inline.n} inline ctx={{ ...ctx, lines: d.lines }} preset={inline.preset} onClose={() => setInline(null)} onSaved={saved} onExpand={(p) => { setInline(null); setSheet(p); }} onSide={(sd) => setInline((x) => (x ? { ...x, side: sd } : x))} />}
          {canAdd && !inline && !rows.length && <p className="rj-muted rj-empty">{t(isIn ? 'nothing_in' : 'nothing_out')}</p>}
          {canAdd && !inline && wide && <button type="button" className="rj-addrow" data-testid={isIn ? 'add-jama' : 'add-naam'} onClick={(e) => { e.stopPropagation(); startAdd(side); }}><Icon n="plus" /> {isIn ? t('add_jama') : t('add_naam')} <kbd>{isIn ? 'J' : 'N'}</kbd></button>}
        </div>
        <div className="rj-pcol-total" data-testid={isIn ? 'total-jama' : 'total-naam'}><span>{t('total')}</span><b>{inr(fromPaise(total))}</b></div>
      </section>
    );
  };

  return (
    <div className={'rj-day ' + status}>
      <div className="rj-printhead"><b>{me.business.name}</b><span>{niceDate(date, lang)} · {t('status_' + status)}</span></div>
      <div className="rj-dayhead">
        <div className="rj-datebar">
          {role !== 'staff' && <button className="rj-btn ghost icon" aria-label="‹" data-testid="prev-day" onClick={() => setDate(addDays(date, -1))}><Icon n="prev" /></button>}
          <label className="rj-datepick"><b>{niceDate(date, lang)}</b>{date === today && <small>{t('today')}</small>}{role !== 'staff' && <><Icon n="cal" /><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label={t('date')} data-testid="date-pick" /></>}</label>
          {role !== 'staff' && <button className="rj-btn ghost icon" aria-label="›" data-testid="next-day" onClick={() => setDate(addDays(date, 1))}><Icon n="next" /></button>}
        </div>
        <div className={'rj-status ' + status} data-testid="status">{status === 'locked' ? <Icon n="lock" size={12} /> : <i />}{t('status_' + status)}</div>
          {(offline || unsynced > 0) && <span className={'rj-syncline noprint' + (offline ? ' off' : '')}>{offline ? t('offline') : ''} {unsynced > 0 && <b>{t('unsynced', { n: unsynced })}</b>} {unsynced > 0 && !offline && <> · <button className="rj-link" onClick={() => flush()}>{t('retry')}</button></>}</span>}
        <div className="rj-headr">
          {status === 'locked' && role === 'owner' && <button className="rj-btn" data-testid="reopen-day" onClick={() => setReopen('')}>{t('reopen_day')}</button>}
          <button className="rj-btn ghost icon noprint" onClick={() => window.print()} aria-label="print" title="A4"><Icon n="print" /></button>
          {(role === 'owner' || role === 'manager') && <button className="rj-btn pri noprint" data-testid="din-band" onClick={() => ctx.goClose(date)}>{t('close_day')}</button>}
        </div>
      </div>

      {undo && <div className="rj-undo" role="status"><b>{t('saved')} · {undo.text}</b>{queue.some((x) => x.id === undo.id) && <small>{t('sync_pending')}</small>}</div>}
      {status === 'counted' && <div className="rj-banner counted">{role === 'owner' ? t('counted_owner') : t('counted_only_owner')}</div>}
      {d.pending > 0 && <div className="rj-banner">{t('pending_block', { n: d.pending })}</div>}
      {short && !closed && <div className="rj-banner off" data-testid="cash-warn" role="alert"><Icon n="warn" />{t('galla_warn')}</div>}
      {!wide && items.length > 0 && canAdd && <div className="rj-recentbar noprint">{items.slice(0, 10).map((i) => <button key={i.key} className="rj-chip" onClick={() => pick(i)}>{itemLabel(i)}</button>)}</div>}

      <div className="rj-daygrid">
        {wide && <Recent items={items} onPick={pick} onOther={() => canAdd && setSheet({ type: 'generic', direction: 'in', date })} canPin={role === 'owner'} onPin={pinItem} disabled={!canAdd} />}
        <div className="rj-paperwrap">
          {phone && <div className="rj-ptabs" role="tablist"><button role="tab" className={'jama' + (tab === 'in' ? ' on' : '')} data-testid="tab-jama" onClick={() => setTab('in')}>JAMA <b>{inr(fromPaise(jamaTotal), { decimals: false })}</b></button><button role="tab" className={'naam' + (tab === 'out' ? ' on' : '')} data-testid="tab-naam" onClick={() => setTab('out')}>NAAM <b>{inr(fromPaise(naamTotal), { decimals: false })}</b></button></div>}
          <div className="rj-paper">{renderCol('in')}{renderCol('out')}</div>
          {Math.abs(toPaise(d.bank_closing) - toPaise(d.bank_opening)) > 0 && <p className="rj-muted rj-bankline">{t('bank_now')}: {inr(d.bank_opening)} to {inr(d.bank_closing)}</p>}
        </div>
      </div>

      {cr.length > 0 && <div className="rj-card rj-credit"><div className="rj-colh"><b>{t('credit_head')}</b></div>{cr.map((l) => <Row key={l.id} l={l} onClick={() => open(l)} />)}</div>}
      <p className="rj-footline" data-testid="footline">{real.length} {t(real.length === 1 ? 'entry' : 'entries')}{names.length ? ' · ' + names.join(', ') : ''}</p>
      <div className="rj-sign"><span>{t('signature')}: ________________________</span></div>
      {err && <p className="rj-err" role="alert">{err}</p>}

      {phone && canAdd && <button className="rj-fab noprint" data-testid="fab" aria-label={t('new_entry')} onClick={() => startAdd(tab)}>{<Icon n="plus" size={24} />}</button>}
      {sheet && <NewEntry ctx={{ ...ctx, lines: d.lines }} preset={sheet} items={items} onClose={() => setSheet(null)} onSaved={saved} />}
      {detail && <Detail id={detail.id} line={detail} role={role} hasPin={me.business.has_delete_pin} reloadMe={ctx.reloadMe} onClose={() => setDetail(null)} onChanged={() => { load(); loadItems(); }} />}
      {reopen !== null && (
        <div className="rj-modal" onMouseDown={(e) => e.target === e.currentTarget && setReopen(null)}><div className="rj-sheet">
          <div className="rj-sheet-h"><b>{t('reopen_day')}</b><button className="rj-x" onClick={() => setReopen(null)}>×</button></div>
          <input autoFocus data-testid="reopen-reason" placeholder={t('reopen_reason')} value={reopen} onChange={(e) => setReopen(e.target.value)} />
          <div className="rj-actions"><button className="rj-btn danger" data-testid="reopen-go" disabled={!reopen.trim()} onClick={async () => { try { await rj('day_reopen', {}, { date, reason: reopen }); setReopen(null); load(); } catch (e) { setErr(e.message); setReopen(null); } }}>{t('reopen_day')}</button></div>
        </div></div>)}
      {local && (
        <div className="rj-modal" onMouseDown={(e) => e.target === e.currentTarget && setLocal(null)}><div className="rj-sheet">
          <div className="rj-sheet-h"><b>{typeLabel(local.type)}</b><button className="rj-x" onClick={() => setLocal(null)}>×</button></div>
          <div className={'rj-detail-amt ' + local.side}>{inr(local.amount)}</div>
          <p className={local.sync === 'failed' ? 'rj-err' : 'rj-muted'}>{local.sync === 'failed' ? (local.error || t('sync_failed')) : t('sync_pending')}</p>
          <div className="rj-actions"><button className="rj-btn danger" onClick={async () => { await qDel(local.id); setLocal(null); }}>{t('discard')}</button><button className="rj-btn pri" onClick={async () => { const it = (await qAll()).find((x) => x.id === local.id); if (it) await qPut({ ...it, status: 'pending', error: undefined }); setLocal(null); flush(); }}>{t('retry')}</button></div>
        </div></div>)}
    </div>
  );
}
