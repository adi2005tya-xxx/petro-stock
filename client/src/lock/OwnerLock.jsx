import { useEffect, useState } from 'react';
import PinPad from '../touch/PinPad.jsx';
import { tr, lang } from '../i18n.js';
import { holName } from '../holidays.js';

// The lock screen. Owner on a laptop: two columns, no scrolling. Left: pump, date and shift, the next 7 days, tank levels, what needs the owner, reminders.
// Right: the PIN. Clicking a job, a reminder or the tank card selects it: after the right PIN that page opens directly.
const LOC = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
const IST = { timeZone: 'Asia/Kolkata' };
const inr2 = (n) => (n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }));
const timeOf = (d, l) => d.toLocaleTimeString(LOC[l] || 'en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hour12: true });
const STEP_ACT = 'lock.act.close';
const JOB = { approve: { tab: 'tally', act: 'lock.act.approve' }, shortage: { tab: 'tally', act: 'lock.act.shortage' }, bank: { tab: 'rem', act: 'lock.act.bank' } };

export default function OwnerLock({ auth, info, offline, err, busy, wide = true, onPin, onUsePassword, onSwitch }) {
  const l = lang();
  const owner = auth.role === 'owner', manager = auth.role === 'ledger' || auth.role === 'stock';
  const [forgot, setForgot] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 10000); return () => clearInterval(t); }, []);
  const [sel, setSel] = useState(null);                                          // { key, tab, act }
  useEffect(() => {                                                              // the screen behind the lock cannot be typed into or tabbed to; nothing in it is unmounted, so unsaved work stays
    document.body.classList.add('is-locked'); try { document.activeElement && document.activeElement.blur && document.activeElement.blur(); } catch { /* ignore */ }
    const behind = [...document.querySelectorAll('main, header.appbar, nav.tabbar')]; behind.forEach((e) => e.setAttribute('inert', ''));
    return () => { document.body.classList.remove('is-locked'); behind.forEach((e) => e.removeAttribute('inert')); };
  }, []);
  const day = now.toLocaleDateString(LOC[l] || 'en-IN', { ...IST, weekday: 'long' });
  const full = now.toLocaleDateString(LOC[l] || 'en-IN', { ...IST, day: 'numeric', month: 'long', year: 'numeric' });
  const shift = info ? info.shift : (() => { const h = Number(now.toLocaleTimeString('en-GB', { ...IST, hour: '2-digit', hour12: false }).slice(0, 2)); return h >= 6 && h < 18 ? 'day' : 'night'; })();
  const pump = (info && info.pump && info.pump.name) || (auth.pump && auth.pump.name) || 'Petrol Pump';
  const logo = info && info.pump && info.pump.logo;
  const jobs = (info && info.jobs) || [], rems = (info && info.reminders) || [], priv = (info && info.private) || 0;
  const remRows = [...rems.map((r) => ({ key: 'r' + r.id, text: r.title, when: r.date === (info && info.today) ? tr('lock.today') : tr('lock.tomorrow'), time: r.time })), ...(priv ? [{ key: 'priv', text: tr(priv === 1 ? 'lock.private1' : 'lock.privateN', { n: priv }), priv: true }] : [])];
  const jobText = (j) => (j.kind === 'approve' ? tr(j.n === 1 ? 'lock.job.approve1' : 'lock.job.approveN', { n: j.n }) : j.kind === 'shortage' ? tr('lock.job.shortage') : tr('lock.job.bank', { day: new Date(j.date + 'T00:00:00Z').toLocaleDateString(LOC[l] || 'en-IN', { timeZone: 'UTC', weekday: 'long' }) }));
  const pick = (key, tab, act) => setSel((s) => (s && s.key === key ? null : { key, tab, act }));
  const more = (n) => (n > 2 ? <button type="button" className="ol-more" onClick={() => setSel(null)}>{tr('lock.more', { n: n - 2 })}</button> : null);
  const hm = (iso) => new Date(iso).toLocaleTimeString(LOC[l] || 'en-IN', { ...IST, hour: 'numeric', minute: '2-digit', hour12: true });
  if (!owner) {                                                                   // manager and worker: logo and pump name in the middle, the day on the left and the date on the right, then the PIN
    return (
      <div className="olock staff" role="dialog" aria-modal="true" data-testid="pin-lock" data-layout={manager ? 'manager' : 'worker'} data-wide={wide ? '1' : '0'}>
        <div className="ol-staffbox">
          <header className="ol-brand center"><span className="hb-logo">{logo ? <img src={logo} alt="" /> : <b>{Array.from(pump.split(/s+/).filter(Boolean)).slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase()}</b>}</span><b className="hb-name" title={pump}>{pump}</b></header>
          <div className="ol-dayrow" data-testid="lock-date"><b className="l">{day}</b><span className="r">{full}</span></div>
          <div className="ol-pin">
            <PinPad title={tr('pin.hello', { name: auth.name })} sub={tr('pin.enter')} error={err} busy={busy} onDone={(p) => onPin(p, null)} />
            <button type="button" className="ghost" data-testid="forgot-pin" onClick={() => setForgot(!forgot)}>{tr('lock.forgot')}</button>{forgot && <small className="ol-none" role="status">{tr('lock.askOwner')}</small>}
            <button type="button" className="ghost" onClick={onSwitch}>{tr('lock.switch')}</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={'olock' + (wide ? '' : ' narrow')} role="dialog" aria-modal="true" data-testid="pin-lock" data-layout={owner ? 'owner' : manager ? 'manager' : 'worker'} data-wide={wide ? '1' : '0'}>
      <div className="ol-left">
        <header className="ol-brand"><span className="hb-logo">{logo ? <img src={logo} alt="" /> : <b>{Array.from(pump.split(/\s+/).filter(Boolean)).slice(0, 2).map((w) => Array.from(w)[0]).join('').toUpperCase()}</b>}</span><span className="hb-text"><b className="hb-name" title={pump}>{pump}</b>{info && info.pump && info.pump.place ? <small className="hb-place" title={info.pump.place}>{info.pump.place}</small> : null}</span></header>
        <section className="ol-card ol-date" data-testid="lock-date">
          <div className="ol-day">{day}</div>
          <div className="ol-full">{full}</div>
          <div className="ol-time" data-testid="lock-time">{timeOf(now, l)}</div>
          <div className="ol-meta"><span className={'ol-shift ' + shift}>{tr(shift === 'day' ? 'lock.day' : 'lock.night')}</span>
            {offline ? <span className="ol-offline" data-testid="lock-offline">{tr('lock.offline')}</span> : info && info.prices && <span className="ol-prices" data-testid="lock-prices">{tr('lock.petrol')} <b>{inr2(info.prices.Petrol)}</b> · {tr('lock.diesel')} <b>{inr2(info.prices.Diesel)}</b></span>}</div>
        </section>
        {!offline && info && owner && !wide && (
          <section className="ol-card ol-needs" data-testid="lock-jobs">
            {!jobs.length ? <p className="ol-none">{tr('lock.allDone')}</p> : <button type="button" className={'ol-row' + (sel && sel.key === 'j' + jobs[0].kind ? ' sel' : '')} onClick={() => pick('j' + jobs[0].kind, JOB[jobs[0].kind].tab, JOB[jobs[0].kind].act)}><i className="ol-dot" />{jobText(jobs[0])}</button>}
            {jobs.length > 1 && <small className="ol-none">{tr('lock.more', { n: jobs.length - 1 })}</small>}
          </section>)}
        {!offline && info && manager && (
          <section className="ol-card ol-needs" data-testid="lock-next">
            <h4>{tr('lock.next')}</h4>
            {!info.next ? <p className="ol-none">{tr('lock.nonext')}</p> : <button type="button" className={'ol-row' + (sel && sel.key === 'next' ? ' sel' : '')} onClick={() => pick('next', 'close', STEP_ACT)}><i className="ol-dot" />{tr('lock.next.' + info.next.step)}</button>}
          </section>)}
        {!offline && info && owner && wide && (<>
          <section className="ol-card ol-week" aria-label={tr('lock.next7')}>
            {info.week.map((d) => (
              <div key={d.date} className={'ol-d' + (d.today ? ' today' : '') + (d.bank ? ' bank' : '') + (d.holiday ? ' hol' : '')} title={(d.holiday ? holName(d.holiday) : d.festival ? holName(d.festival) : d.bank ? tr('lock.bankClosed') : '')}>
                <small>{new Date(d.date + 'T00:00:00Z').toLocaleDateString(LOC[l] || 'en-IN', { timeZone: 'UTC', weekday: 'short' })}</small><b>{Number(d.date.slice(8))}</b>
                <i>{d.festival ? '◆' : ''}</i>
              </div>))}
            <span className="ol-legend"><i className="b">1</i> {tr('lock.bankClosed')} <i className="h">◆</i> {tr('hol.lg.fest')}</span>
          </section>
          <section className={'ol-card ol-tanks tap' + (sel && sel.key === 'tank' ? ' sel' : '')} data-testid="lock-tanks" role="button" tabIndex={0} onClick={() => pick('tank', 'home', 'lock.act.tank')} onKeyDown={(e) => { if (e.key === 'Enter') pick('tank', 'home', 'lock.act.tank'); }}>
            <h4>{tr('lock.tanks')}</h4>
            {info.tanks.map((t) => (
              <div key={t.id} className={'ol-tank ' + t.state}>
                <span className="n">{t.name}</span>
                {t.state === 'needed' ? <b className="needed">{tr('lock.needed')}</b> : (<><span className="bar" role="img" aria-label={t.pct + '%'}><i style={{ width: t.pct + '%' }} /></span><b>{tr(t.state === 'low' ? 'lock.low' : 'lock.good')}</b><small>{tr('lock.readingAt', { t: hm(t.at) })}</small></>)}
              </div>))}
          </section>
          <section className="ol-card ol-needs" data-testid="lock-jobs">
            <h4>{tr('lock.needs')}</h4>
            {!jobs.length ? <p className="ol-none">{tr('lock.allDone')}</p> : jobs.slice(0, 2).map((j) => <button key={j.kind} type="button" className={'ol-row' + (sel && sel.key === 'j' + j.kind ? ' sel' : '')} onClick={() => pick('j' + j.kind, JOB[j.kind].tab, JOB[j.kind].act)}><i className="ol-dot" />{jobText(j)}</button>)}
            {more(jobs.length)}
          </section>
          <section className="ol-card ol-rem" data-testid="lock-reminders">
            <h4>{tr('lock.reminders')}</h4>
            {!remRows.length ? <p className="ol-none">{tr('lock.noRem')}</p> : remRows.slice(0, 2).map((r) => <button key={r.key} type="button" className={'ol-row' + (r.priv ? ' priv' : '') + (sel && sel.key === r.key ? ' sel' : '')} onClick={() => pick(r.key, 'rem', 'lock.act.rem')}><i className="ol-dot" />{r.text}{r.when ? <small>{r.when}{r.time ? ' ' + r.time : ''}</small> : null}</button>)}
            {more(remRows.length)}
          </section>
        </>)}
      </div>
      <div className="ol-right">
        <div className="ol-pin">
          <PinPad title={tr('pin.hello', { name: auth.name })} sub={sel ? tr('lock.enterFor', { a: tr(sel.act) }) : tr('pin.enter')} error={err} busy={busy} onDone={(p) => onPin(p, sel && sel.tab)} />
          {owner ? null
            : <><button type="button" className="ghost" data-testid="forgot-pin" onClick={() => setForgot(!forgot)}>{tr('lock.forgot')}</button>{forgot && <small className="ol-none" role="status">{tr('lock.askOwner')}</small>}</>}
          <button type="button" className="ghost" onClick={onSwitch}>{tr('lock.switch')}</button>
        </div>
      </div>
    </div>
  );
}
