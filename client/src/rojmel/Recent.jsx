import { t, typeLabel } from './i18n.js';
import { inr } from './fmt.js';
import { iconFor } from './icons.js';

// "Sharma · Udhar received", "Today's sales (Cash)": the action and the party together
export function itemLabel(i) {
  const base = i.type === 'generic' ? (i.direction === 'out' ? t('gaya') : t('aaya')) : typeLabel(i.type);
  const mode = i.mode && i.mode !== 'cash' && i.type !== 'bank_deposit' && i.type !== 'bank_withdraw' ? ' (' + t(i.mode) + ')' : (!i.party && i.type === 'sale' ? ' (' + t('cash') + ')' : '');
  return i.party ? i.party + ' · ' + base : base + mode;
}

// the vertical list on the left of the desktop screen (owner can pin items to the top)
export default function Recent({ items, onPick, onOther, canPin, onPin, disabled }) {
  return (
    <aside className="rj-recent" aria-label={t('quick')}>
      <h3>{t('quick')}</h3>
      {items.map((i, n) => (
        <div key={i.key} className={'rj-ritem' + (i.pinned ? ' pinned' : '')}>
          <button type="button" className="rj-ritem-main" data-testid={'recent-' + n} data-key={i.key} disabled={disabled} onClick={() => onPick(i)}>
            <span className="rj-ico sm" aria-hidden="true">{iconFor(i.type, i.direction)}</span><span className="rj-rlabel">{itemLabel(i)}</span>{i.last_amount && <small>{inr(i.last_amount, { decimals: false })}</small>}
          </button>
          {canPin && <button type="button" className="rj-pin" aria-label="pin" data-testid={'pin-' + n} onClick={() => onPin(i)}>{i.pinned ? '📌' : '📍'}</button>}
        </div>))}
      <button type="button" className="rj-ritem-main other" data-testid="recent-other" disabled={disabled} onClick={onOther}><span className="rj-ico sm" aria-hidden="true">＋</span><span className="rj-rlabel">{t('other_entry')}</span></button>
    </aside>
  );
}
