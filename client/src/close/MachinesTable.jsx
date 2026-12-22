import { fmtL, fmtR } from './fmt.js';
import { FUELS, FUEL_CODE } from '../config.js';
import { useMeterNames } from '../meterNames.js';
import PhotoThumb from './PhotoView.jsx';

// The machines of one shift in one small table: MS (petrol) rows in orange shades, HSD (diesel) rows in blue shades; nothing is spelled out twice.
// Open = the present reading, Close = the previous one (as in the report).
export default function MachinesTable({ meters, fuelTotals, big, shiftId }) {
  const names = useMeterNames();
  const groups = FUELS.map((f) => ({ f, rows: meters.filter((m) => m.fuel === f).sort((a, b) => a.nozzle_id - b.nozzle_id) })).filter((g) => g.rows.length);
  return (
    <table className={'histtbl' + (big ? ' big' : '')}>
      <thead><tr><th>Fuel</th><th>Open</th><th>Close</th><th>Diff</th><th>Rate</th><th>Total</th>{shiftId && <th>Reading</th>}</tr></thead>
      {groups.map(({ f, rows }) => (
        <tbody key={f} className={'mt ' + f}>
          {rows.map((m, i) => (
            <tr key={m.nozzle_id}>
              <td className="hn"><span className={'fcode ' + f} title={m.label}>{(names[f] && names[f][i]) || m.label || f}</span></td>
              <td>{fmtL(m.closing)}</td><td>{fmtL(m.opening)}</td><td className="hd">{fmtL(m.litres)}</td><td>{fmtL(m.rate)}</td><td className="ht">{fmtR(m.amount)}</td>
              {shiftId && <td className="hr"><span className="srctag" title={m.source === 'scan' ? 'Read from the camera' : 'Typed by hand'}>{m.source === 'scan' ? 'scanned' : 'typed'}</span>{m.reset && <span className="badge reset" title={m.reset}>reset</span>}<PhotoThumb shiftId={shiftId} nozzleId={m.nozzle_id} has={!!m.has_photo} label={m.label} /></td>}
            </tr>))}
          {fuelTotals && fuelTotals[f] && <tr className="hsum"><td colSpan={3}>Net {f}</td><td className="hd">{fmtL(fuelTotals[f].litres)}</td><td /><td className="ht">{fmtR(fuelTotals[f].amount)}</td>{shiftId && <td />}</tr>}
        </tbody>))}
    </table>
  );
}
