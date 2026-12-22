import { tr } from '../i18n.js';

// The top-view drawing of one machine, always built from its saved setup (sides, nozzles in slot order, fuels). Used by the admin "Add machine" screen
// and (next) by the salesperson assignment. A nozzle is a circle with its short name; under it the person on that nozzle (or a dashed "Assign" slot).
//  nozzles: [{ key, side:'A'|'B', slot, short?, fuel (base type), product?, master?: 'A1' | null, own?: bool }]
//  staff:   { [nozzle key]: { name, photo } }   (omit to draw the machine only)
//  onNozzle(n) / onSide(side) / onName(): make the nozzle, the side label or the machine name tappable
//  size: 'compact' (one machine per card on a phone) | 'large' (laptop)
const FUEL_CLASS = { Petrol: 'p', Diesel: 'd' };
export const shortName = (n, list) => {
  if (n.short) return n.short;
  const prod = n.product && !['Petrol', 'Diesel'].includes(n.product) ? n.product.replace(/\s+/g, '') : null;
  if (prod) return prod.slice(0, 6);
  const same = list.filter((x) => x.fuel === n.fuel && !(x.product && !['Petrol', 'Diesel'].includes(x.product)));
  return (n.fuel === 'Petrol' ? 'P' : n.fuel === 'Diesel' ? 'D' : (n.fuel || '?').slice(0, 1).toUpperCase()) + (same.findIndex((x) => x.key === n.key) + 1);
};
const first = (name) => String(name || '').trim().split(/\s+/)[0];
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
export const Person = ({ p, size = 28 }) => (p.photo ? <img className="mv-av" src={p.photo} alt="" style={{ width: size, height: size }} /> : <span className="mv-av" style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">{initials(p.name)}</span>);

export default function MachineView({ name, brand, nozzles, staff, onNozzle, onSide, onName, selected, size = 'compact', empty }) {
  const sides = ['A', 'B'].filter((s) => nozzles.some((n) => n.side === s));
  const assign = !!staff;
  const Slot = (n) => {
    const p = staff && staff[n.key], f = FUEL_CLASS[n.fuel] || 'o', sel = selected === n.key, nm = shortName(n, nozzles);
    const inner = (
      <>
        <span className={'mv-circle ' + f}>{nm}{n.master && <i className="mv-link" title={tr('mv.linked', { m: n.master })} aria-label={tr('mv.linked', { m: n.master })}>⛓</i>}</span>
        <small className="mv-fuel">{n.product || n.fuel}</small>
        {assign && (p ? <span className="mv-who"><Person p={p} size={size === 'large' ? 34 : 28} /><small>{first(p.name)}</small></span> : <span className="mv-who empty"><small>{tr('mv.assign')}</small></span>)}
      </>);
    const cls = 'mv-noz' + (p ? ' on' : assign ? ' off' : '') + (sel ? ' sel' : '');
    return onNozzle ? <button key={n.key} type="button" className={cls} aria-pressed={sel} aria-label={`${nm} ${n.product || n.fuel}${p ? ' · ' + p.name : ''}`} onClick={() => onNozzle(n)}>{inner}</button> : <div key={n.key} className={cls}>{inner}</div>;
  };
  return (
    <div className={'mv ' + size} data-testid="machine-view">
      <div className="mv-head">{onName ? <button type="button" className="mv-name" onClick={onName}>{name}</button> : <b className="mv-name">{name}</b>}{brand && <small className="mv-brand">{brand}</small>}</div>
      {empty && !nozzles.length ? <p className="mv-empty">{tr('mv.empty')}</p> : (
        <div className="mv-frame">
          {sides.map((s, i) => (
            <div key={s} className="mv-sidewrap">
              {i === 1 && <div className="mv-body" aria-hidden="true"><span /></div>}
              <div className="mv-side">
                {sides.length > 1 || onSide ? (onSide ? <button type="button" className="mv-sidelab" onClick={() => onSide(s)}>{tr('mv.side', { s })}</button> : <span className="mv-sidelab">{tr('mv.side', { s })}</span>) : null}
                <div className="mv-row">{nozzles.filter((n) => n.side === s).sort((a, b) => a.slot - b.slot).map(Slot)}</div>
              </div>
            </div>))}
          {sides.length === 1 && <div className="mv-body" aria-hidden="true"><span /></div>}
        </div>)}
    </div>
  );
}
