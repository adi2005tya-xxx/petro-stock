import { useEffect, useMemo, useRef, useState } from 'react';
import { tr } from '../i18n.js';
import Sheet from './Sheet.jsx';
import { haptic } from './gestures.jsx';

const p2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const today = () => ymd(new Date());

// A month calendar with 48px day buttons (dates = tap, never type)
export function Calendar({ value, onChange, min, max }) {
  const [m, setM] = useState(() => { const d = new Date((value || today()) + 'T00:00:00'); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const first = (m.getDay() + 6) % 7, days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), t = today();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const str = (d) => `${m.getFullYear()}-${p2(m.getMonth() + 1)}-${p2(d)}`;
  const off = (s) => (min && s < min) || (max && s > max);
  return (
    <div className="tcal">
      <div className="tcalhead"><button type="button" aria-label="Previous month" onClick={() => setM(new Date(m.getFullYear(), m.getMonth() - 1, 1))}>‹</button><b>{m.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</b><button type="button" aria-label="Next month" onClick={() => setM(new Date(m.getFullYear(), m.getMonth() + 1, 1))}>›</button></div>
      <div className="tcalgrid">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <small key={i}>{x}</small>)}
        {cells.map((d, i) => (d ? <button key={i} type="button" disabled={off(str(d))} className={(str(d) === value ? 'on ' : '') + (str(d) === t ? 'today' : '')} aria-pressed={str(d) === value} onClick={() => { haptic(6); onChange(str(d)); }}>{d}</button> : <span key={i} />))}</div>
    </div>
  );
}

// The date sheet that replaces the browser's date box
export function DateSheet({ value, min, max, onPick, onClose, title }) {
  const [v, setV] = useState(value || today());
  return (
    <Sheet title={title || tr('touch.pickDate')} onClose={onClose} footer={<button type="button" className="primary big" onClick={() => { onPick(v); onClose(); }}>{tr('touch.done')}</button>}>
      <div className="tquick"><button type="button" onClick={() => setV(today())}>{tr('rem.today')}</button><button type="button" onClick={() => { const d = new Date(); d.setDate(d.getDate() + 1); setV(ymd(d)); }}>{tr('rem.tomorrow')}</button></div>
      <Calendar value={v} onChange={setV} min={min} max={max} />
    </Sheet>
  );
}

// Hour / minute wheels: scroll or tap, never type
function Wheel({ items, value, onChange, label }) {
  const ref = useRef(null), timer = useRef(null);
  useEffect(() => { const i = Math.max(0, items.indexOf(value)); if (ref.current) ref.current.scrollTop = i * 48; }, []);        // eslint-disable-line react-hooks/exhaustive-deps
  const settle = () => { clearTimeout(timer.current); timer.current = setTimeout(() => { const el = ref.current; if (!el) return; const i = Math.min(items.length - 1, Math.max(0, Math.round(el.scrollTop / 48))); if (items[i] !== value) { haptic(5); onChange(items[i]); } }, 90); };
  return (
    <div className="twheel" role="listbox" aria-label={label} ref={ref} onScroll={settle} tabIndex={0}
      onKeyDown={(e) => { const i = items.indexOf(value); if (e.key === 'ArrowDown') { e.preventDefault(); onChange(items[Math.min(items.length - 1, i + 1)]); ref.current.scrollTop = Math.min(items.length - 1, i + 1) * 48; } else if (e.key === 'ArrowUp') { e.preventDefault(); onChange(items[Math.max(0, i - 1)]); ref.current.scrollTop = Math.max(0, i - 1) * 48; } }}>
      <i style={{ height: 96 }} />{items.map((x, i) => <button key={x} type="button" role="option" aria-selected={x === value} className={x === value ? 'on' : ''} onClick={() => { onChange(x); ref.current.scrollTo({ top: i * 48, behavior: 'smooth' }); }}>{x}</button>)}<i style={{ height: 96 }} />
    </div>
  );
}
const HOURS = Array.from({ length: 24 }, (_, i) => p2(i)), MINS = Array.from({ length: 12 }, (_, i) => p2(i * 5));
export function TimeSheet({ value, onPick, onClose, title, clearable }) {
  const [h, m] = (value || '09:00').split(':'); const [hh, setH] = useState(h || '09'); const [mm, setM] = useState(MINS.includes(m) ? m : p2(Math.round(Number(m || 0) / 5) * 5 % 60));
  return (
    <Sheet title={title || tr('touch.pickTime')} onClose={onClose} footer={<div className="row"><button type="button" onClick={() => { onPick(''); onClose(); }} hidden={!clearable}>{tr('rem.f.noTime')}</button><button type="button" className="primary big" onClick={() => { onPick(`${hh}:${mm}`); onClose(); }}>{tr('touch.done')}</button></div>}>
      <div className="twheels"><span className="twmark" aria-hidden="true" /><Wheel items={HOURS} value={hh} onChange={setH} label="Hour" /><b>:</b><Wheel items={MINS} value={mm} onChange={setM} label="Minute" /></div>
    </Sheet>
  );
}

// A long list (customers, staff) as a searchable sheet with avatars. items: { id, name, sub?, photo? }
export function PickerSheet({ title, items, onPick, onClose, empty, search = true }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => { const s = q.trim().toLowerCase(); return (s ? items.filter((x) => (x.name + ' ' + (x.sub || '')).toLowerCase().includes(s)) : items).slice(0, 60); }, [q, items]);
  return (
    <Sheet title={title} onClose={onClose}>
      {search && <input type="search" className="tsearch" autoFocus placeholder={tr('touch.search')} aria-label={tr('touch.search')} value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="tpicklist" role="listbox">{list.map((x) => (
        <button key={x.id} type="button" role="option" onClick={() => { onPick(x); onClose(); }}>
          {x.photo ? <img className="tav" src={x.photo} alt="" /> : <span className="tav">{String(x.name || '?').trim().slice(0, 1).toUpperCase()}</span>}
          <span><b>{x.name}</b>{x.sub && <small>{x.sub}</small>}</span></button>))}
        {!list.length && <p className="muted">{empty || tr('touch.none')}</p>}</div>
    </Sheet>
  );
}
