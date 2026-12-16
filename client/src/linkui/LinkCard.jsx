import { useCallback, useEffect, useRef, useState } from 'react';

// The owner's screen for the link between the pump app and Rojmel. It only talks to its OWN app's server (call), never to the other app.
// side 'pump': enter the code shown in Rojmel.  side 'rojmel': show a one-time code and confirm the pump that claims it.
const ago = (iso) => { if (!iso) return ''; const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return Math.round(s / 86400) + ' days ago'; };
const when = (iso) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const mmss = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');

export default function LinkCard({ side, call, ui, title, remoteLabel }) {
  const [st, setSt] = useState(null); const [err, setErr] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState('');
  const [code, setCode] = useState(''); const [url, setUrl] = useState(''); const [adv, setAdv] = useState(false);
  const [mine, setMine] = useState(null); const [left, setLeft] = useState(0); const [log, setLog] = useState(null); const [sure, setSure] = useState(false);
  const alive = useRef(true); useEffect(() => () => { alive.current = false; }, []);

  const load = useCallback(async () => { try { const s = await call('status'); if (alive.current) { setSt(s); setErr((e) => (e && /refused|reach|code/i.test(e) ? e : '')); } } catch (e) { if (alive.current) setErr(e.message); } }, [call]);
  useEffect(() => { load(); }, [load]);
  const state = st?.state;
  useEffect(() => { const ms = state === 'pending_confirm' || mine ? 3000 : 20000; const i = setInterval(load, ms); return () => clearInterval(i); }, [load, state, mine]);
  useEffect(() => { if (st?.suggest_url && !url) setUrl(st.suggest_url); }, [st, url]);
  useEffect(() => { if (!mine) return undefined; const tick = () => { const s = Math.max(0, Math.round((new Date(mine.expires_at) - Date.now()) / 1000)); setLeft(s); if (!s) setMine(null); }; tick(); const i = setInterval(tick, 1000); return () => clearInterval(i); }, [mine]);
  useEffect(() => { if (state && state !== 'not_connected') setMine(null); }, [state]);

  const act = async (name, path, body, ok) => { setBusy(name); setErr(''); setMsg(''); try { const r = await call(path, body); if (ok) setMsg(typeof ok === 'function' ? ok(r) : ok); await load(); if (log) setLog((await call('log')).rows); return r; } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const c = st?.connection; const Btn = ({ n, path, body, ok, children, cls, disabled }) => <button className={((ui.btn || '') + ' ' + (cls || '')).trim()} disabled={!!busy || disabled} data-testid={'link-' + n} onClick={() => act(n, path, body, ok)}>{busy === n ? '…' : children}</button>;

  if (!st) return <div className={ui.card}><h3>{title}</h3>{err ? <p className={ui.err}>{err}</p> : <p className={ui.muted}>Loading…</p>}</div>;
  return (
    <div className={ui.card} data-testid="link-card">
      <h3>{title}</h3>

      {(state === 'not_connected') && side === 'pump' && (
        <>
          <p className={ui.muted}>Open Rojmel, go to Settings, choose “Connect petrol pump app” and type the 8 letter code here.</p>
          <input data-testid="link-code" placeholder="CODE" maxLength={9} autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} style={{ letterSpacing: '.25em', textAlign: 'center', fontSize: 20 }} />
          <button type="button" className={ui.link} onClick={() => setAdv(!adv)}>{adv ? 'Hide' : 'Rojmel address'}</button>
          {adv && <input data-testid="link-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/rojmel" />}
          <Btn n="connect" path="link" body={{ code, rojmel_url: url || st.suggest_url }} cls={ui.pri} disabled={code.replace(/[\s-]/g, '').length < 8}>Connect</Btn>
          {c?.last_error && <p className={ui.muted}>Last time: {c.last_error}</p>}
        </>)}

      {(state === 'not_connected') && side === 'rojmel' && (
        mine ? (
          <>
            <p className={ui.muted}>Type this code in the pump app (Settings → Connect rojmel app). It works once.</p>
            <div data-testid="link-code-shown" style={{ fontSize: 34, fontWeight: 600, letterSpacing: '.3em', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{mine.code.slice(0, 4)} {mine.code.slice(4)}</div>
            <p className={ui.muted} style={{ textAlign: 'center' }}>Expires in <b data-testid="link-countdown">{mmss(left)}</b></p>
          </>
        ) : (
          <>
            <p className={ui.muted}>Connect the petrol pump app to this book. Only you (the owner) can do this.</p>
            <button className={((ui.btn || '') + ' ' + ui.pri).trim()} disabled={!!busy} data-testid="link-makecode" onClick={async () => { const r = await act('makecode', 'link-code'); if (r) setMine(r); }}>{busy === 'makecode' ? '…' : 'Connect petrol pump app'}</button>
          </>))}

      {state === 'pending_confirm' && side === 'pump' && <p data-testid="link-waiting">Waiting for the Rojmel owner to confirm the connection…</p>}
      {state === 'pending_confirm' && side === 'rojmel' && (
        <>
          <p data-testid="link-ask"><b>Connect “{c?.remote_name}” to “{st.me?.name}”?</b></p>
          <div className={ui.row}><Btn n="confirm" path="confirm" cls={ui.pri}>Confirm</Btn><Btn n="reject" path="reject" cls={ui.danger}>Reject</Btn></div>
        </>)}

      {['active', 'problem', 'suspended'].includes(state) && (
        <>
          <p data-testid="link-state" className={state === 'active' ? '' : ui.err}>
            {state === 'active' && <>Connected to <b>{c.remote_name}</b>{st.waiting > 0 ? <> · <b>{st.waiting} event{st.waiting === 1 ? '' : 's'} waiting</b></> : <> · last sync {c.last_ok_at ? ago(c.last_ok_at) : 'not yet'}</>}</>}
            {state === 'problem' && <>Connection problem — reconnect. <span className={ui.muted}>{c.last_error}</span></>}
            {state === 'suspended' && <>Connection suspended. {c.last_error}</>}
          </p>
          {state === 'active' && st.waiting > 0 && <div><Btn n="retry" path="retry" ok="Retrying now">Retry now</Btn></div>}
          {state === 'problem' && <div className={ui.row}><Btn n="retry" path="retry" ok="Retrying now">Retry now</Btn></div>}
          {state === 'active' && (
            <div className={ui.row}>
              <Btn n="test" path="send-test" ok={(r) => (r.ok ? `Reply received in ${r.rtt_ms} ms` : 'Test is queued. It will be sent when the other app is reachable.')}>Send test</Btn>
              <Btn n="rotate" path="rotate" ok={(r) => (r.ok ? 'Key changed. The old key works for 24 hours.' : 'Key change is queued.')}>Rotate key</Btn>
            </div>)}
          {!sure ? <div><button type="button" className={((ui.btn || '') + ' ' + ui.danger).trim()} data-testid="link-disconnect" onClick={() => setSure(true)}>Disconnect</button></div>
            : <div className={ui.row}><span>Disconnect {c?.remote_name}? Data already synced stays.</span><Btn n="disconnect" path="disconnect" cls={ui.danger} ok="Disconnected">Yes, disconnect</Btn><button type="button" className={ui.btn || ''} onClick={() => setSure(false)}>Cancel</button></div>}
          {c?.last_rtt_ms != null && state === 'active' && <small className={ui.muted}>Last round trip {c.last_rtt_ms} ms</small>}
        </>)}

      {msg && <p data-testid="link-msg" style={{ margin: 0 }}>{msg}</p>}
      {err && <p className={ui.err} role="alert">{err}</p>}

      <div><button type="button" className={ui.link} data-testid="link-log" onClick={async () => { if (log) setLog(null); else try { setLog((await call('log')).rows); } catch (e) { setErr(e.message); } }}>{log ? 'Hide activity' : 'Activity'}</button></div>
      {log && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr style={{ textAlign: 'left' }}><th>Time</th><th>Direction</th><th>Event</th><th>Outcome</th><th>Reason</th></tr></thead>
            <tbody>{log.length ? log.map((r, i) => <tr key={i}><td>{when(r.at)}</td><td>{r.direction === 'in' ? 'In' : r.direction === 'out' ? 'Out' : 'You'}</td><td>{r.event_type || ''}</td><td>{r.outcome}</td><td>{r.reason || ''}</td></tr>) : <tr><td colSpan="5">Nothing yet</td></tr>}</tbody>
          </table>
        </div>)}
    </div>
  );
}
