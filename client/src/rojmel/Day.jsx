import { useCallback, useEffect, useMemo, useState } from 'react';
import { rj, NetError } from './rapi.js';
import { t, typeLabel, getLang } from './i18n.js';
import { inr, addDays, niceDate, engineCtx, pageHead, pageNo } from './fmt.js';
import { qAll, qDel, qPut, flush } from './queue.js';
import NewEntry from './NewEntry.jsx';
import Detail from './Detail.jsx';
import Recent, { itemLabel } from './Recent.jsx';
import Icon from './Icon.jsx';
import { useWide, usePhone, useXWide } from './useMedia.js';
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

const letter = (l) => (l.side === 'credit' ? 'Cr' : l.mode === 'upi' ? 'U' : l.mode === 'bank' || l.mode === 'cheque' ? 'B' : 'C');
const split = (v) => { const [r, p] = inr(v, { symbol: false }).split('.'); return [r, p ?? '00']; };
const cashSum = (a) => a.filter((l) => live(l) && isCash(l)).reduce((s, l) => s + Math.abs(toPaise(l.cash)), 0);

// A line of the sheet reads: amount (rupees | paise), type (C cash / U upi / B bank), description, Khata page of the party
function Row({ l, onClick, pg, onParty }) {
  const cash = isCash(l); const [r, p] = split(l.amount); const sd = l.side === 'out' ? 'out' : l.side === 'in' ? 'in' : 'cr';
  return (
    <button className={'rj-ln' + (l.reversed_by ? ' void' : '') + (cash ? '' : ' nc')} onClick={(e) => { e.stopPropagation(); onClick(); }} data-id={l.id} title={tag(l) + (l.note ? ' · ' + l.note : '')}>
      <span className={'rs num ' + sd}>{r}</span><span className={'ps num ' + sd}>.{p}</span><span className="ty" aria-label={tag(l)}>{letter(l)}</span>
      <span className="ds">{pg && onParty ? <span className="plink" role="link" tabIndex={0} title={t('khata')} onClick={(e) => { e.stopPropagation(); onParty(l.party_id); }}>{l.party}</span> : (l.party || typeLabel(l.type))}
        {l.local && l.sync === 'failed' && <small className="rj-rowerr">{t('not_saved')}: {l.error || t('sync_failed')}</small>}
        {l.local && l.sync !== 'failed' && <small className="rj-rowerr pend">{t('sync_pending')}</small>}</span>
      <span className="pgc">{pg || ''}</span>
    </button>
  );
}
const Blank = ({ onClick }) => <div className="rj-ln blank" onClick={onClick}><span /><span /><span /><span /><span /></div>;

// totals of one day (the same sums the sheet and the header show)
function derive(dx, extra = []) {
  const ls = [...dx.lines, ...extra.filter((m) => !dx.lines.some((l) => l.id === m.id))];
  const ins = ls.filter((l) => l.side === 'in'), outs = ls.filter((l) => l.side === 'out'), cr = ls.filter((l) => l.side === 'credit');
  const op = toPaise(dx.opening), nc = cashSum(outs), st = dx.status || 'open', cl = st === 'locked';
  const cnt = dx.close?.counted_cash ? toPaise(dx.close.counted_cash) : null;
  const jt = op + cashSum(ins); const inHand = cl && cnt !== null ? cnt : jt - nc;
  return { ls, ins, outs, cr, op, nc, st, cl, cnt, jt, inHand, nt: nc + (cl && cnt !== null ? cnt : 0), short: nc > jt };
}

export default function Day({ ctx }) {
  const { session, today, accounts, role, me } = ctx;
  const wide = useWide(), phone = usePhone(), xwide = useXWide();
  const [date, setDate] = useState(ctx.openDate || today);
  const [d, setD] = useState(null); const [prevD, setPrevD] = useState(null); const [offline, setOffline] = useState(false); const [err, setErr] = useState('');
  const [queue, setQueue] = useState([]); const [sheet, setSheet] = useState(null); const [inline, setInline] = useState(null); const [detail, setDetail] = useState(null); const [local, setLocal] = useState(null);
  const [undo, setUndo] = useState(null); const [tick, setTick] = useState(0); const [items, setItems] = useState([]); const [tab, setTab] = useState('in'); const [reopen, setReopen] = useState(null);
  const [spreadOn, setSpreadOn] = useState(() => { try { return localStorage.getItem('rojmel-spread') === '1'; } catch { return false; } });
  const spread = spreadOn && xwide;
  const lang = getLang();

  const load = useCallback(async () => {
    try { const x = await rj('day', { date }); setD(x); setOffline(false); setErr(''); try { localStorage.setItem(cacheKey(session.biz, date), JSON.stringify(x)); } catch { /* full */ } }
    catch (e) { if (e instanceof NetError) { setOffline(true); const c = readCache(cacheKey(session.biz, date)); if (c) setD(c); } else setErr(e.message); }
    if (spread) { try { setPrevD(await rj('day', { date: addDays(date, -1) })); } catch { setPrevD(null); } }
  }, [date, session.biz, spread]);
  const loadItems = useCallback(() => rj('suggest').then((x) => setItems(x.items)).catch(() => {}), []);
  const loadQ = useCallback(async () => setQueue(await qAll()), []);
  useEffect(() => { setD(null); load(); }, [load]);
  useEffect(() => { loadItems(); }, [loadItems]);
  useEffect(() => { loadQ(); const f = async () => { await loadQ(); load(); loadItems(); }; window.addEventListener('rojmel-queue', f); return () => window.removeEventListener('rojmel-queue', f); }, [loadQ, load, loadItems]);
  useEffect(() => { if (!undo) return undefined; const i = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(i); }, [undo]);
  useEffect(() => { if (undo && Date.now() > undo.until) setUndo(null); }, [tick, undo]);
  const toggleSpread = () => setSpreadOn((v) => { const n = !v; try { localStorage.setItem('rojmel-spread', n ? '1' : '0'); } catch { /* ignore */ } return n; });

  // the Khata page of a party = its place among the parties, so it never changes once given
  const folio = useMemo(() => { const m = new Map(); accounts.filter((a) => ['customer', 'supplier', 'staff', 'loan'].includes(a.kind)).sort((a, b) => a.id - b.id).forEach((a, i) => m.set(a.id, i + 1)); return m; }, [accounts]);

  const status = d?.status || 'open';
  const canAdd = !!d && (status === 'open' || (status === 'counted' && role === 'owner')) && role !== 'ca';

  const fresh = (side, preset = {}) => setInline({ side, preset: { type: 'generic', direction: side, ...preset }, n: Date.now() });
  const startAdd = useCallback((side, preset = {}) => {
    if (!canAdd) return;
    if (wide) fresh(side, preset); else setSheet({ type: 'generic', direction: side, date, ...preset });
  }, [canAdd, wide, date]);
  const pick = (i) => {
    const dir = i.type === 'generic' ? i.direction : TYPES[i.type]?.dir;
    const p = { type: i.type, direction: i.direction || undefined, party_id: i.party_id || undefined, mode: i.mode };
    if (wide && (dir === 'in' || dir === 'out') && !TYPES[i.type].cashOnly && i.type !== 'bank_deposit' && i.type !== 'bank_withdraw') fresh(dir, p); else if (canAdd) setSheet({ ...p, date });
  };

  // J = new Jama, N = new Naam, / = search
  useEffect(() => {
    const f = (e) => {
      if (sheet || detail || reopen || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'j') { e.preventDefault(); startAdd('in'); }
      else if (k === 'n') { e.preventDefault(); startAdd('out'); }
      else if (e.key === '/') { e.preventDefault(); const q = document.querySelector('[data-testid="quick-search"]'); if (q) q.focus(); else { startAdd('in'); setTimeout(() => document.querySelector('[data-testid="picker-search"]')?.focus(), 80); } }
    };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, [sheet, detail, reopen, startAdd]);

  const mine = useMemo(() => queue.filter((x) => x.date === date).map((x) => previewLine(x, accounts, me.user.name)).filter(Boolean), [queue, date, accounts, me.user.name]);
  if (!d) return <div className="rj-card">{err ? <p className="rj-err">{err}</p> : <p className="rj-muted">{t('loading')}</p>}</div>;

  const g = derive(d, mine);
  const real = g.ls.filter(live);
  const names = [...new Set(real.map((l) => l.by).filter(Boolean))];
  const saved = (info) => { setSheet(null); setInline(null); setUndo({ ...info, until: Date.now() + 4000 }); if (info.date !== date) setDate(info.date); load(); loadQ(); loadItems(); };
  const unsynced = queue.length;
  const pinItem = async (i) => { try { await rj('pin_toggle', {}, { type: i.type, party_id: i.party_id, mode: i.mode, direction: i.direction }); loadItems(); } catch (e) { setErr(e.message); } };
  const shown = (a) => a.filter((l) => !l.reversal_of && !l.reversed_by);
  const open = (l) => (l.local ? setLocal(l) : setDetail(l));
  const first = ctx.booksStart || me.business.financial_year_start;

  // plain functions, not components: a component defined here would be re-created on every tick and wipe a half-typed entry
  const renderCol = (dx, x, side, live_) => {
    const isIn = side === 'in'; const rows = shown(isIn ? x.ins : x.outs); const total = isIn ? x.jt : x.nt;
    const blanks = Math.max(2, 12 - rows.length - 1);
    const [cr_, cp] = split(fromPaise(isIn ? x.op : x.inHand));
    return (
      <div key={side} className={'rj-sc ' + side + (phone && tab !== side ? ' hidden' : '')} data-testid={live_ ? (isIn ? 'col-jama' : 'col-naam') : undefined}>
        <div className="rj-ch"><span>{t('rupees')}</span><span>{t('paise_h')}</span><span>{t('cub')}</span><span>{isIn ? t('jama_head') : t('naam_head')}</span><span className="pgc" title={t('khata_pg')}>{t('pg_short')}</span></div>
        {isIn && (
          <div className="rj-ln op" data-testid={live_ ? 'pichli' : undefined}><span className="rs num">{cr_}</span><span className="ps num">.{cp}</span><span className="ty" /><span className="ds"><Icon n="lock" size={12} /> {t('pichli_short')}{!dx.prev_locked && <small className="rj-warnline">{t('prev_not_closed')}</small>}</span><span className="pgc" /></div>)}
        {rows.map((l) => <Row key={l.id} l={l} pg={folio.get(l.party_id)} onParty={ctx.goParty} onClick={() => (live_ ? open(l) : null)} />)}
        {!isIn && x.cl && <div className="rj-ln op aaj" data-testid={live_ ? 'aaj' : undefined}><span className="rs num">{cr_}</span><span className="ps num">.{cp}</span><span className="ty" /><span className="ds"><Icon n="lock" size={12} /> {t('aaj_short')}</span><span className="pgc" /></div>}
        {live_ && inline && inline.side === side && <div className="rj-colform"><NewEntry key={inline.n + '-' + date} inline compact ctx={{ ...ctx, lines: d.lines }} preset={{ ...inline.preset, date }} onClose={() => setInline(null)} onSaved={saved} onExpand={(p) => { setInline(null); setSheet({ ...p, date }); }} onSide={(sd) => setInline((x) => ({ ...x, side: sd }))} /></div>}
        {Array.from({ length: inline && live_ && inline.side === side ? Math.max(0, blanks - 4) : blanks }, (_, i) => <Blank key={i} onClick={() => live_ && canAdd && startAdd(side)} />)}
        {live_ && canAdd && wide && !(inline && inline.side === side) && <button type="button" className="rj-addrow" data-testid={isIn ? 'add-jama' : 'add-naam'} onClick={() => startAdd(side)}><Icon n="plus" /> {isIn ? t('add_jama') : t('add_naam')} <kbd>{isIn ? 'J' : 'N'}</kbd></button>}
        <div className="rj-tot" data-testid={live_ ? (isIn ? 'total-jama' : 'total-naam') : undefined}><b className="num">{inr(fromPaise(total))}</b><span>{t('total')}</span></div>
      </div>
    );
  };
  const renderPage = (dx, x, dt, live_) => {
    const h = pageHead(dt, lang); const pg = pageNo(dt, first, ctx.startPage);
    return (
      <section key={dt} className={'rj-page ' + x.st + (live_ ? '' : ' old')} data-testid={live_ ? 'page' : 'page-prev'}>
        <header className="rj-phead"><span className="pg" title={t('page')} data-testid={live_ ? 'page-no' : undefined}>{pg}</span>
          <b data-testid={live_ ? 'page-head' : undefined}>{h.day} <span>{h.text}</span> {h.num}</b>
          {live_ ? <span className={'rj-status ' + x.st} data-testid="status">{x.cl ? <Icon n="lock" size={12} /> : <i />}{t('status_' + x.st)}</span>
            : <button className="rj-link" onClick={() => setDate(dt)}>{t('status_' + x.st)}</button>}</header>
        <div className="rj-sheet2">{renderCol(dx, x, 'in', live_)}{renderCol(dx, x, 'out', live_)}</div>
      </section>
    );
  };
  const prevDt = addDays(date, -1);
  const gp = spread && prevD ? derive(prevD) : null;

  return (
    <div className={'rj-day ' + status}>
      <div className="rj-printhead"><b>{me.business.name}</b><span>{niceDate(date, lang)} · {t('status_' + status)}</span></div>
      <div className="rj-dayhead">
        <div className="rj-datebar">
          {role !== 'staff' && <button className="rj-btn ghost icon" aria-label="‹" data-testid="prev-day" onClick={() => setDate(addDays(date, -1))}><Icon n="prev" /></button>}
          <label className="rj-datepick">{date === today ? <small>{t('today')}</small> : null}{role !== 'staff' && <><Icon n="cal" size={18} /><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label={t('date')} data-testid="date-pick" /></>}</label>
          {role !== 'staff' && <button className="rj-btn ghost icon" aria-label="›" data-testid="next-day" onClick={() => setDate(addDays(date, 1))}><Icon n="next" /></button>}
        </div>
        {(offline || unsynced > 0) && <span className={'rj-syncline noprint' + (offline ? ' off' : '')}>{offline ? t('offline') : ''} {unsynced > 0 && <b>{t('unsynced', { n: unsynced })}</b>} {unsynced > 0 && !offline && <> · <button className="rj-link" onClick={() => flush()}>{t('retry')}</button></>}</span>}
        <div className="rj-headr">
          {xwide && <button className="rj-btn noprint" data-testid="spread" onClick={toggleSpread}><Icon n="book" />{spreadOn ? t('one_page') : t('two_pages')}</button>}
          {status === 'locked' && role === 'owner' && <button className="rj-btn" data-testid="reopen-day" onClick={() => setReopen('')}>{t('reopen_day')}</button>}
          <button className="rj-btn ghost icon noprint" onClick={() => window.print()} aria-label="print" title="A4"><Icon n="print" /></button>
          {(role === 'owner' || role === 'manager') && <button className="rj-btn pri noprint" data-testid="din-band" onClick={() => ctx.goClose(date)}>{t('close_day')}</button>}
        </div>
      </div>

      {undo && <div className="rj-undo" role="status"><b>{t('saved')} · {undo.text}</b>{queue.some((x) => x.id === undo.id) && <small>{t('sync_pending')}</small>}</div>}
      {status === 'counted' && <div className="rj-banner counted">{role === 'owner' ? t('counted_owner') : t('counted_only_owner')}</div>}
      {d.pending > 0 && <div className="rj-banner">{t('pending_block', { n: d.pending })}</div>}
      {g.short && !g.cl && <div className="rj-banner off" data-testid="cash-warn" role="alert"><Icon n="warn" />{t('galla_warn')}</div>}
      {!wide && items.length > 0 && canAdd && <div className="rj-recentbar noprint">{items.slice(0, 10).map((i) => <button key={i.key} className="rj-chip" onClick={() => pick(i)}>{itemLabel(i)}</button>)}</div>}

      <div className={'rj-daygrid' + (spread ? ' spread' : '')}>
        {wide && !spread && <Recent items={items} onPick={pick} onOther={() => canAdd && setSheet({ type: 'generic', direction: 'in', date })} canPin={role === 'owner'} onPin={pinItem} disabled={!canAdd} />}
        <div className="rj-paperwrap">
          {phone && <div className="rj-ptabs" role="tablist"><button role="tab" className={'jama' + (tab === 'in' ? ' on' : '')} data-testid="tab-jama" onClick={() => setTab('in')}>JAMA <b>{inr(fromPaise(g.jt), { decimals: false })}</b></button><button role="tab" className={'naam' + (tab === 'out' ? ' on' : '')} data-testid="tab-naam" onClick={() => setTab('out')}>NAAM <b>{inr(fromPaise(g.nt), { decimals: false })}</b></button></div>}
          <div className={'rj-pages' + (spread ? ' two' : '')}>
            {spread && (gp ? renderPage(prevD, gp, prevDt, false) : <section className="rj-page old"><p className="rj-muted rj-empty">{t('loading')}</p></section>)}
            {renderPage(d, g, date, true)}
          </div>
          {(role === 'owner' || role === 'manager') && !g.cl && <div className="rj-closebar noprint"><button className="rj-btn pri" data-testid="din-band-bottom" onClick={() => ctx.goClose(date)}>{t('close_day')}</button></div>}
          {Math.abs(toPaise(d.bank_closing) - toPaise(d.bank_opening)) > 0 && <p className="rj-muted rj-bankline">{t('bank_now')}: {inr(d.bank_opening)} to {inr(d.bank_closing)}</p>}
        </div>
      </div>

      {g.cr.length > 0 && <div className="rj-card rj-credit"><div className="rj-colh"><b>{t('credit_head')}</b></div>{g.cr.filter((l) => !l.reversal_of && !l.reversed_by).map((l) => <Row key={l.id} l={l} pg={folio.get(l.party_id)} onParty={ctx.goParty} onClick={() => open(l)} />)}</div>}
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
