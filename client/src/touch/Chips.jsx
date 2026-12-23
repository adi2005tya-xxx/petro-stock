// Short choices as big chips instead of a dropdown (fuel, shift, payment mode, repeat…). options: strings or { value, label }.
export default function Chips({ options, value, onChange, multi = false, label, scroll = false, className = '' }) {
  const opts = options.map((o) => (typeof o === 'object' ? o : { value: o, label: String(o) }));
  const on = (v) => (multi ? (value || []).includes(v) : value === v);
  const pick = (v) => onChange(multi ? (on(v) ? value.filter((x) => x !== v) : [...(value || []), v]) : v);
  return (
    <div className={'tchips' + (scroll ? ' scroll' : '') + ' ' + className} role={multi ? 'group' : 'radiogroup'} aria-label={label}>
      {opts.map((o) => <button key={o.value} type="button" role={multi ? undefined : 'radio'} aria-checked={multi ? undefined : on(o.value)} aria-pressed={multi ? on(o.value) : undefined} disabled={o.disabled} className={'tchip' + (on(o.value) ? ' on' : '')} onClick={() => pick(o.value)}>{o.icon && <span aria-hidden="true">{o.icon}</span>}{o.label}</button>)}
    </div>
  );
}
