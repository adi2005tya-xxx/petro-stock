import { fmtL, fmtR } from './fmt.js';
import { FUELS, FUEL_CODE } from '../config.js';
import { useMeterNames } from '../meterNames.js';
import PhotoThumb from './PhotoView.jsx';

// The meters of one shift: Opening = the reading at the start, Closing = the reading at the end, Diff = Closing - Opening.
// A closing below the opening (without a marked reset) is shown in red: it is an error and the shift cannot be confirmed.
export default function MachinesTable({ meters, fuelTotals, big, shiftId }) {
  const names = useMeterNames();
  const groups = FUELS.map((f) => ({ f, rows: meters.filter((m) => m.fuel === f).sort((a, b) => a.nozzle_id - b.nozzle_id) })).filter((g) => g.rows.length);
  return (
    <table className={'histtbl' + (big ? ' big' : '')}>
      <thead><tr><th>Meter</th><th>Opening</th><th>Closing</th><th>Testing</th><th>Sold</th><th>Rate</th><th>Total</th>{shiftId && <th>Reading</th>}</tr></thead>
      {groups.map(({ f, rows }) => (
        <tbody key={f} className={'mt ' + f}>
          {rows.map((m, i) => (m.unused ? (
            <tr key={m.nozzle_id} className="unusedrow"><td className="hn"><span className={'fcode ' + f} title={m.label}>{(names[f] && names[f][i]) || m.label || f}</span></td><td colSpan={6} className="muted">Not in use</td></tr>
          ) : (
            <tr key={m.nozzle_id} className={m.opening != null && m.closing != null && m.closing < m.opening && !m.reset ? 'badrow' : ''}>
              <td className="hn"><span className={'fcode ' + f} title={m.label}>{(names[f] && names[f][i]) || m.label || f}</span></td>
              <td data-l="Opening">{fmtL(m.opening)}</td><td data-l="Closing">{fmtL(m.closing)}</td><td data-l="Testing">{m.test ? fmtL(m.test) : '—'}</td><td className="hd" data-l="Sold">{fmtL(m.litres)}{m.opening != null && m.closing != null && m.closing < m.opening && !m.reset && <small className="rowerr">Closing is lower than opening</small>}</td><td data-l="Rate">{fmtL(m.rate)}</td><td className="ht" data-l="Total">{fmtR(m.amount)}</td>
              {shiftId && <td className="hr"><span className="srctag" title={m.source === 'scan' ? 'Read from the camera' : 'Typed by hand'}>{m.source === 'scan' ? 'scanned' : 'typed'}</span>{m.reset && <span className="badge reset" title={m.reset}>reset</span>}<PhotoThumb shiftId={shiftId} nozzleId={m.nozzle_id} has={!!m.has_photo} label={m.label} /></td>}
            </tr>)))}
          {fuelTotals && fuelTotals[f] && <tr className="hsum"><td colSpan={3}>Total {f}</td><td>{rows.reduce((a, m) => a + (m.test || 0), 0) ? fmtL(rows.reduce((a, m) => a + (m.test || 0), 0)) : '—'}</td><td className="hd">{fmtL(fuelTotals[f].litres)}</td><td /><td className="ht">{fmtR(fuelTotals[f].amount)}</td>{shiftId && <td />}</tr>}
        </tbody>))}
    </table>
  );
}
