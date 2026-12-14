// Spreadsheet look: column letters, row numbers, bordered cells, arrow / Enter to move between cells.
function move(e) {
  const t = e.target;
  if (!(t instanceof HTMLInputElement || t instanceof HTMLSelectElement)) return;
  const k = e.key;
  if (k !== 'Enter' && k !== 'ArrowDown' && k !== 'ArrowUp') return;
  if (t.tagName === 'SELECT' && k !== 'Enter') return;
  const td = t.closest('td'), tr = td && td.parentElement; if (!tr) return;
  const idx = [...tr.children].indexOf(td), up = k === 'ArrowUp';
  let r = up ? tr.previousElementSibling : tr.nextElementSibling;
  while (r) {
    const c = r.children[idx], inp = c && c.querySelector('input:not([type=color]):not([type=file]),select');
    if (inp) { e.preventDefault(); inp.focus(); if (inp.select) inp.select(); return; }
    r = up ? r.previousElementSibling : r.nextElementSibling;
  }
}

export function Grid({ heads, children, title, tools, narrow }) {
  const letters = heads.map((_, i) => String.fromCharCode(65 + i));
  return (
    <section className={'xlblock' + (narrow ? ' narrow' : '')}>
      {(title || tools) && <div className="xltitle"><b>{title}</b>{tools}</div>}
      <div className="xlwrap" onKeyDown={move}>
        <table className="xl">
          <thead>
            <tr className="letters"><th className="rn" />{letters.map((l) => <th key={l}>{l}</th>)}</tr>
            <tr className="labels"><th className="rn" />{heads.map((h, i) => <th key={i}>{h}</th>)}</tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  );
}
// A normal row (gets the next row number); `sec` rows are section headings without a number.
export const Row = ({ children, cls = '', onDoubleClick }) => <tr className={cls} onDoubleClick={onDoubleClick}><td className="rn" />{children}</tr>;
export const Sec = ({ cols, children }) => <tr className="sec"><td className="rn" /><td colSpan={cols}>{children}</td></tr>;
