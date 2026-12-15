import { fmtL, fmtR } from './fmt.js';
import { FUELS, FUEL_CODE } from '../config.js';

// The machines of one shift in one small table: MS (petrol) rows in orange shades, HSD (diesel) rows in blue shades; nothing is spelled out twice.
// Open = the present reading, Close = the previous one (as in the report).
export default function MachinesTable({ meters, fuelTotals, big }) {
  const groups = FUELS.map((f) => ({ f, rows: meters.filter((m) => m.fuel === f).sort((a, b) => a.nozzle_id - b.nozzle_id) })).filter((g) => g.rows.length);
  return (
    <table className={'histtbl' + (big ? ' big' : '')}>
      <thead><tr><th>Fuel</th><th>Open</th><th>Close</th><th>Diff</th><th>Rate</th><th>Total</th></tr></thead>
      {groups.map(({ f, rows }) => (
        <tbody key={f} className={'mt ' + f}>
          {rows.map((m, i) => (
            <tr key={m.nozzle_id}>
              <td className="hn"><span className={'fcode ' + f} title={m.label}>{FUEL_CODE[f] || f}{rows.length > 1 ? ' ' + (i + 1) : ''}</span></td>
              <td>{fmtL(m.closing)}</td><td>{fmtL(m.opening)}</td><td className="hd">{fmtL(m.litres)}</td><td>{fmtL(m.rate)}</td><td className="ht">{fmtR(m.amount)}</td>
            </tr>))}
          {fuelTotals && fuelTotals[f] && <tr className="hsum"><td colSpan={3}>Net {FUEL_CODE[f] || f}</td><td className="hd">{fmtL(fuelTotals[f].litres)}</td><td /><td className="ht">{fmtR(fuelTotals[f].amount)}</td></tr>}
        </tbody>))}
    </table>
  );
}
