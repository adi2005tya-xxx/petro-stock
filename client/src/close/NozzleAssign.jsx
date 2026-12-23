import { useMemo, useRef, useState } from 'react';
import { NOZZLES } from '../../shared/pump.js';
import { tr } from '../i18n.js';
import { toast } from '../ui.jsx';
import { Person } from '../machine/MachineView.jsx';

// "Who's on which nozzle": one card per machine (Side A | machine | Side B), a person on every nozzle, summary and an optional bottom button.
// The same component is used when starting a shift, inside Close shift (to correct who was where) and, later, for a mid-shift handover;
// only the bottom button changes (primary={{ label, onClick, disabled }}).
// data: the shift ({ meters: [{ nozzle_id, worker_id, worker }], prev_crew }), act: saves one nozzle's person, staff: people who can be chosen.
const PALETTE = ['#0E7490', '#B45309', '#7C3AED', '#15803D', '#BE185D', '#1D4ED8', '#B91C1C', '#0F766E'];
const colourOf = (id) => PALETTE[Math.abs(Number(id) || 0) % PALETTE.length];
const first = (n) => String(n || '').trim().split(/\s+/)[0];
const code = (n, list) => {                                                   // P1, D2 … (the pump's own short code if it has one)
  if (n.code) return n.code;
  const same = list.filter((x) => x.fuel === n.fuel);
  return (n.fuel === 'Petrol' ? 'P' : n.fuel === 'Diesel' ? 'D' : String(n.fuel || '?')[0].toUpperCase()) + (same.findIndex((x) => x.id === n.id) + 1);
};

function Avatar({ p, size = 28 }) {
  return p.photo ? <img className="na-av" src={p.photo} alt="" style={{ width: size, height: size }} />
    : <span className="na-av" style={{ width: size, height: size, fontSize: size * 0.4, background: colourOf(p.id) }}>{String(p.name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'}</span>;
}

export default function NozzleAssign({ data, act, staff, subtitle, primary, goStaff }) {
  const people = useMemo(() => staff.filter((w) => w.active !== false && w.role !== 'other'), [staff]);
  const byId = useMemo(() => new Map(people.map((w) => [String(w.id), w])), [people]);
  const who = (nid) => { const m = data.meters.find((x) => x.nozzle_id === nid); return m && m.worker_id ? byId.get(String(m.worker_id)) || { id: m.worker_id, name: m.worker || '?' } : null; };
  const machines = useMemo(() => [...new Set(NOZZLES.map((n) => n.machine))].map((no, i) => {
    const list = NOZZLES.filter((n) => n.machine === no).sort((a, b) => String(a.side || 'A').localeCompare(String(b.side || 'A')) || (a.slot ?? 0) - (b.slot ?? 0));
    return { no, index: i, name: (list[0] && list[0].machine_name) || tr('na.machine', { n: no }), list, A: list.filter((n) => (n.side || 'A') === 'A'), B: list.filter((n) => n.side === 'B') };
  }), []);                                                                      // eslint-disable-line react-hooks/exhaustive-deps
  const [sheet, setSheet] = useState(null);          // { title, ids: [nozzle ids] }  — who to give these nozzles to
  const [menu, setMenu] = useState(null);            // the machine whose menu is open
  const [dragId, setDragId] = useState(null);
  const press = useRef(null);

  const unusedNow = (nid) => !!(data.meters.find((x) => x.nozzle_id === nid) || {}).not_in_use;        // marked "Not in use this shift"
  const active = NOZZLES.filter((n) => !unusedNow(n.id));
  const assigned = active.filter((n) => who(n.id)).length;
  const freeIds = active.filter((n) => !who(n.id));

  // Give these nozzles to a person (or nobody) in one go, with one Undo that puts every one of them back
  async function give(ids, person) {
    const before = ids.map((id) => [id, (data.meters.find((x) => x.nozzle_id === id) || {}).worker_id || null]);
    const changing = ids.filter((id) => String((before.find((b) => b[0] === id) || [])[1] || '') !== String(person ? person.id : ''));
    if (!changing.length) return;
    for (const id of changing) await act({ action: 'meter', nozzle_id: id, worker_id: person ? person.id : null });
    const label = changing.length === 1 ? (NOZZLES.find((n) => n.id === changing[0]) || {}).label : '';
    toast(person ? (changing.length === 1 ? tr('na.changed', { nozzle: label, from: (before.find((b) => b[0] === changing[0])[1] && byId.get(String(before.find((b) => b[0] === changing[0])[1]))?.name) || '–', to: person.name }) : tr('na.done', { n: changing.length, who: first(person.name) })) : tr('na.cleared', { n: changing.length }), 'ok',
      { ms: 5000, action: { label: tr('na.undo'), run: async () => { for (const [id, w] of before) if (changing.includes(id)) await act({ action: 'meter', nozzle_id: id, worker_id: w }); } } });
  }
  async function sameAsLast() {
    const prev = data.prev_crew || {};
    const plan = NOZZLES.filter((n) => prev[n.id] && byId.has(String(prev[n.id])));             // only people who are still on the staff list; the rest stay empty
    if (!plan.length) { toast(tr('na.sameNone'), 'warn'); return; }
    const before = NOZZLES.map((n) => [n.id, (data.meters.find((x) => x.nozzle_id === n.id) || {}).worker_id || null]);
    for (const n of NOZZLES) { const w = prev[n.id] && byId.has(String(prev[n.id])) ? prev[n.id] : null; await act({ action: 'meter', nozzle_id: n.id, worker_id: w }); }
    toast(tr('na.same') + ' ✓', 'ok', { ms: 5000, action: { label: tr('na.undo'), run: async () => { for (const [id, w] of before) await act({ action: 'meter', nozzle_id: id, worker_id: w }); } } });
  }

  const startPress = (m) => { press.current = setTimeout(() => { press.current = null; setMenu(m); }, 550); };
  const endPress = () => { if (press.current) { clearTimeout(press.current); press.current = null; } };
  const onDrop = (e, ids) => { e.preventDefault(); const p = byId.get(String(dragId)); setDragId(null); if (p) give(ids, p); };
  const dnd = (ids) => ({ onDragOver: (e) => { if (dragId) e.preventDefault(); }, onDrop: (e) => onDrop(e, ids) });

  const Row = (n, m, side) => {
    const p = who(n.id), c = code(n, m.list), full = `${m.name}, ${tr('na.side' + side)}, ${n.label}`;
    const chip = <span className={'na-chip ' + (n.fuel === 'Petrol' ? 'p' : n.fuel === 'Diesel' ? 'd' : 'o')} aria-hidden>{c}</span>;
    const person = unusedNow(n.id) ? <span className="na-who na-unused">{tr('unused.tag')}</span> : p ? <span className="na-who"><Avatar p={p} /><span className="na-name">{first(p.name)}</span></span> : <span className="na-who na-empty"><span className="na-plus">+</span><span className="na-assign">{tr('na.assign')}</span></span>;
    return (
      <button key={n.id} type="button" className={'na-row ' + (side === 'A' ? 'a' : 'b')} aria-label={`${full}: ${p ? p.name : tr('na.assign')}`} onClick={() => setSheet({ title: `${m.name} · ${tr('na.side' + side)} · ${n.label}`, ids: [n.id], current: p })} {...dnd([n.id])}>
        {side === 'A' ? <>{person}{chip}</> : <>{chip}{person}</>}
      </button>
    );
  };
  const SideCol = (m, side) => {
    const list = m[side];
    return (
      <div className={'na-side ' + side.toLowerCase()}>
        {list.length ? <button type="button" className="na-sidelab" onClick={() => setSheet({ title: `${m.name} · ${tr('na.side' + side)}`, ids: list.map((n) => n.id), side: true })} {...dnd(list.map((n) => n.id))}>{tr('na.side' + side)}</button> : <span className="na-sidelab off">{tr('na.side' + side)}</span>}
        {list.length ? list.map((n) => Row(n, m, side)) : <small className="na-wall">{tr('na.wall')}</small>}
      </div>
    );
  };

  // the summary: one row per person
  const summary = people.map((p) => ({ p, ns: NOZZLES.filter((n) => who(n.id) && String(who(n.id).id) === String(p.id)) })).filter((x) => x.ns.length);
  const farApart = (ns) => { const ms = [...new Set(ns.map((n) => machines.findIndex((m) => m.no === n.machine)))].sort((a, b) => a - b); return ms.length > 1 && ms[ms.length - 1] - ms[0] >= 3; };
  const where = (n) => { const m = machines.find((x) => x.no === n.machine); return `M${(m ? m.index : 0) + 1} · ${n.side || 'A'} · ${n.fuel}`; };

  if (!people.length) return <div className="card"><h3>{tr('na.title')}</h3><p className="muted">{tr('na.noStaff')}</p>{goStaff && <button className="big" onClick={goStaff}>{tr('na.addStaff')}</button>}</div>;

  return (
    <div className="na">
      <div className="na-top">
        <span className="muted na-prog">{tr('na.progress', { a: assigned, t: active.length })}</span>
        <button type="button" className="na-pill" onClick={sameAsLast}>{tr('na.same')}</button>
      </div>
      {subtitle && <small className="muted na-sub">{subtitle}</small>}
      <div className="na-cards">
        {machines.map((m) => {
          const empty = m.list.some((n) => !who(n.id));
          return (
            <section key={m.no} className={'na-card' + (empty ? ' warn' : '')}>
              <div className="na-chead">
                <button type="button" className="na-mname" onPointerDown={() => startPress(m)} onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress} onContextMenu={(e) => { e.preventDefault(); setMenu(m); }} onClick={() => setMenu(m)} aria-label={`${m.name} · ${tr('na.machineMenu')}`}>{m.name}</button>
                <small className="muted">{[...new Set(m.list.map((n) => n.fuel))].join(' + ')}{m.A.length && m.B.length ? ' · ' + tr('na.sideA') + ' + ' + tr('na.sideB') : ''}</small>
              </div>
              <div className="na-grid">
                {SideCol(m, 'A')}
                <div className="na-body" aria-hidden="true" />
                {SideCol(m, 'B')}
              </div>
            </section>
          );
        })}
      </div>
      <p className="na-hint">{tr('na.hint')}</p>

      {summary.length > 0 && (
        <details className="card na-sum" open>
          <summary>{tr('na.summary')}</summary>
          {summary.map(({ p, ns }) => (
            <div key={p.id} className={'na-sumrow' + (farApart(ns) ? ' warn' : '')}>
              <span draggable onDragStart={() => setDragId(p.id)} onDragEnd={() => setDragId(null)} title={tr('na.drag')}><Avatar p={p} size={34} /></span>
              <span className="na-sumtxt"><b>{p.name}</b><span className="na-sumchips">{ns.map((n) => <i key={n.id} className="na-sumchip">{where(n)}</i>)}</span>{farApart(ns) && <small className="na-far">⚠ {tr('na.far')}</small>}</span>
              <b className="na-count">{ns.length}</b>
            </div>))}
        </details>)}

      {primary && (
        <div className="na-foot">
          {freeIds.length > 0 && <small className="na-freenote">{freeIds.length === 1 ? tr('na.free', { n: 1 }) : tr('na.frees', { n: freeIds.length })}</small>}
          <button type="button" className="primary big" disabled={primary.disabled} onClick={primary.onClick}>{primary.label}{freeIds.length ? ` · ${freeIds.length === 1 ? tr('na.free', { n: 1 }) : tr('na.frees', { n: freeIds.length })}` : ''}</button>
        </div>)}

      {sheet && <PersonSheet title={sheet.title} people={people} current={sheet.current} whole={sheet.side} onPick={(p) => { give(sheet.ids, p); setSheet(null); }} onClose={() => setSheet(null)} />}
      {menu && (
        <Overlay title={menu.name} onClose={() => setMenu(null)}>
          <button type="button" className="na-menubtn" onClick={() => { const ids = menu.list.map((n) => n.id), t = menu.name; setMenu(null); setSheet({ title: `${t} · ${tr('na.wholeMachine')}`, ids, side: true }); }}>{tr('na.assignMachine')}</button>
          <button type="button" className="na-menubtn" onClick={() => { const ids = menu.list.map((n) => n.id); setMenu(null); give(ids, null); }}>{tr('na.clearMachine')}</button>
        </Overlay>)}
    </div>
  );
}

// bottom sheet on a phone, side panel on a laptop
function Overlay({ title, onClose, children }) {
  return (
    <div className="na-ov" onClick={onClose}>
      <div className="na-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="na-shead"><b>{title}</b><button type="button" className="na-x" aria-label="Close" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}
function PersonSheet({ title, people, current, whole, onPick, onClose }) {
  const refs = useRef([]);
  const move = (e, i) => {
    const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!k) return;
    e.preventDefault(); const n = refs.current.filter(Boolean); n[(i + k + n.length) % n.length]?.focus();
  };
  return (
    <Overlay title={title} onClose={onClose}>
      <div className="na-people" role="listbox" aria-label={tr('na.pick')}>
        {people.map((p, i) => (
          <button key={p.id} ref={(el) => (refs.current[i] = el)} autoFocus={i === 0} type="button" role="option" aria-selected={current && String(current.id) === String(p.id)} className={'na-person' + (current && String(current.id) === String(p.id) ? ' on' : '')} onKeyDown={(e) => move(e, i)} onClick={() => onPick(p)}>
            <Avatar p={p} size={48} /><span className="na-pname">{first(p.name)}</span>{p.role === 'manager' && <small>{tr('na.manager')}</small>}
          </button>))}
      </div>
      {(current || whole) && <button type="button" className="na-menubtn danger" onClick={() => onPick(null)}>{tr('na.remove')}</button>}
    </Overlay>
  );
}
