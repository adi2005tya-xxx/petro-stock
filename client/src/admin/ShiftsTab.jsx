import { useEffect, useState } from 'react';
import { adminGet, adminPost, say } from './adminApi.js';
import { HoldButton } from '../touch/Motion.jsx';

// Admin only: delete a whole shift (for example one entered on the wrong day). It removes the readings, dips, receipts, extras, tally and
// collections of that shift; the ledger entries it confirmed become unconfirmed again. A typed confirmation is required.
const nice = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const rs = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

export default function ShiftsTab() {
  const [list, setList] = useState(null); const [pick, setPick] = useState(null); const [facts, setFacts] = useState(null); const [typed, setTyped] = useState(''); const [reason, setReason] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const load = () => adminGet('?shifts=1').then((r) => setList(r.shifts)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const choose = async (s) => { setMv(nextOf(s)); setPick(s); setFacts(null); setTyped(''); setReason(''); setErr(''); try { setFacts((await adminPost({ action: 'shift_preview', date: s.date, no: s.no })).facts); } catch (e) { setErr(e.message); } };
  const key = pick ? `${pick.date} #${pick.no}` : '';
  const perDay = Math.max(2, ...(list || []).map((x) => x.no));
  const nextOf = (x) => { if (x.no < perDay) return { date: x.date, no: x.no + 1 }; const d = new Date(x.date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return { date: d.toISOString().slice(0, 10), no: 1 }; };
  const [mv, setMv] = useState(null);
  async function move() { setBusy(true); setErr(''); try { await adminPost({ action: 'move_shift', date: pick.date, no: pick.no, to_date: mv.date, to_no: mv.no }); say(`Moved to ${nice(mv.date)} shift ${mv.no}`); setPick(null); setFacts(null); setMv(null); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } }
  async function del() {
    setBusy(true); setErr('');
    try { await adminPost({ action: 'delete_shift', date: pick.date, no: pick.no, confirm: typed, reason }); say(`Deleted ${nice(pick.date)} shift ${pick.no}`); setPick(null); setFacts(null); await load(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  const [allTyped, setAllTyped] = useState('');
  async function clearAll() { setBusy(true); setErr(''); try { const r = await adminPost({ action: 'clear_all_shifts', confirm: allTyped }); say(`Cleared ${r.cleared} shift(s)`); setAllTyped(''); setPick(null); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } }
  if (!list) return <p className="muted">{err || 'Loading…'}</p>;
  return (
    <div className="card" data-testid="admin-shifts">
      <div className="card inner" data-testid="clear-all"><b>Clear all past shifts</b><p className="muted" style={{ margin: '2px 0' }}>Clears every shift (readings, dips, tally, collections) for a fresh start. Customers, their credit and the machine setup stay. It cannot be undone.</p>
        <input placeholder="Type CLEAR ALL SHIFTS" value={allTyped} onChange={(e) => setAllTyped(e.target.value)} /><HoldButton className="danger" disabled={busy || allTyped.trim() !== 'CLEAR ALL SHIFTS' || !list.length} data-testid="clear-all-btn" onConfirm={clearAll} confirmText="Clear ALL shifts? This cannot be undone.">Clear all {list.length} shifts</HoldButton></div>
      <h3>Delete a shift</h3>
      <p className="muted" style={{ margin: 0 }}>Removes the whole shift with its readings, dips, receipts, extras, tally and collections. It cannot be undone.</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {list.map((s) => (
          <button key={s.date + s.no} type="button" data-testid={`shift-${s.date}-${s.no}`} onClick={() => choose(s)} style={{ textAlign: 'left', borderColor: pick && pick.date === s.date && pick.no === s.no ? 'var(--brand)' : undefined }}>
            <b>{nice(s.date)}</b> · Shift {s.no} <span className="muted">· {s.status === 'locked' ? (s.tallied ? 'closed and counted' : 'closed') : 'open'}</span>
          </button>))}
        {!list.length && <p className="muted">No shifts yet.</p>}
      </div>
      {pick && (
        <div className="card inner" data-testid="shift-delete-box">
          <b>{nice(pick.date)} · Shift {pick.no}</b>
          {!facts ? <p className="muted">{err || 'Checking…'}</p> : (
            <>
              <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                <li>{facts.readings} meter readings, {facts.dips} dip readings, {facts.receipts} receipts and {facts.extras} extra items</li>
                <li>{facts.collections} collection{facts.collections === 1 ? '' : 's'} ({rs(facts.collected)}) and the tally</li>
                <li>{facts.entries} ledger entr{facts.entries === 1 ? 'y' : 'ies'} become unconfirmed again</li>
                {facts.later > 0 && <li className="err">{facts.later} later shift{facts.later === 1 ? '' : 's'} exist. They keep their own readings, but the meter chain will have a gap.</li>}
              </ul>
              {mv && <div className="card inner" data-testid="shift-move"><b>Move this shift</b><small className="muted">For a shift that was started under the wrong date or number. Its readings and entries move with it.</small><div className="row"><input type="date" value={mv.date} onChange={(e) => setMv({ ...mv, date: e.target.value })} /><select value={mv.no} onChange={(e) => setMv({ ...mv, no: Number(e.target.value) })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>Shift {n}</option>)}</select></div><button type="button" className="primary" data-testid="shift-move-go" disabled={busy || (mv.date === pick.date && mv.no === pick.no)} onClick={move}>{busy ? 'Moving…' : `Move to ${nice(mv.date)} · Shift ${mv.no}`}</button></div>}
              <input placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <input data-testid="shift-confirm" placeholder={`Type ${key} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} />
              <div className="row"><button className="primary" data-testid="shift-delete" disabled={busy || typed.trim() !== key} onClick={del}>{busy ? 'Deleting…' : 'Delete this shift'}</button><button type="button" onClick={() => { setPick(null); setFacts(null); }}>Cancel</button></div>
            </>)}
          {err && facts && <p className="err" role="alert">{err}</p>}
        </div>)}
    </div>
  );
}
