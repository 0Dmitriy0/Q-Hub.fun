import { useState, type CSSProperties } from 'react';

/* Дії гравців по днях — стовпчики зі стопкою за категоріями (огляд адмінки, 2026-12). Без бібліотек: HTML-стовпчики,
   бо підписи лишаються чіткими на будь-якій ширині. Правила графіків (скіл dataviz): кольори серій перевірені на
   розрізнення й дальтонізм в обох темах (src/pages/admin.css, --s-*), стовпчик ≤ 24 px з округленим верхом і 2 px проміжку
   між частинами, легенда з підсумками, підказка на кожен стовпчик (усі серії, спершу число), і вигляд «Таблицею» —
   ті самі числа без графіка */

export type Series = 'prices' | 'marks' | 'guides';
export type DayRow = { day: string } & Record<Series, number>;
export const SERIES: [Series, string][] = [['prices', 'Ціни'], ['marks', 'Мітки'], ['guides', 'Гайди']];

const dayName = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00').toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv', ...opts });
/* «гарна» верхня межа осі: 1, 2, 5 × 10ⁿ */
const nice = (n: number) => {
  if (n <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(n)), f = n / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};

export default function ActivityChart({ rows }: { rows: DayRow[] }) {
  const [table, setTable] = useState(false);
  const total = (r: DayRow) => r.prices + r.marks + r.guides;
  const sums = Object.fromEntries(SERIES.map(([k]) => [k, rows.reduce((a, r) => a + r[k], 0)])) as Record<Series, number>;
  const all = sums.prices + sums.marks + sums.guides;
  const top = nice(Math.max(0, ...rows.map(total)));
  /* підпис під віссю — не під кожним днем: на 30 днях кожен сьомий, від останнього назад */
  const every = rows.length > 14 ? 7 : rows.length > 7 ? 2 : 1;

  return (
    <div className="ax-chart-w">
      <div className="ax-legend">
        <ul aria-label="Категорії">
          {SERIES.map(([k, l]) => <li key={k}><i className={'ax-key s-' + k} aria-hidden="true" />{l}<b>{sums[k]}</b></li>)}
        </ul>
        <button type="button" className="btn ghost sm" aria-pressed={table} onClick={() => setTable(t => !t)}>{table ? 'Графіком' : 'Таблицею'}</button>
      </div>
      {all === 0 ? <p className="adm-empty">За цей час дій гравців не було.</p> : table ? (
        <div className="ax-tscroll">
          <table className="ax-table">
            <thead><tr><th scope="col">День</th>{SERIES.map(([k, l]) => <th key={k} scope="col" className="num">{l}</th>)}<th scope="col" className="num">Разом</th></tr></thead>
            <tbody>
              {[...rows].reverse().map(r => (
                <tr key={r.day}><th scope="row">{dayName(r.day, { weekday: 'short', day: 'numeric', month: 'long' })}</th>
                  {SERIES.map(([k]) => <td key={k} className="num">{r[k]}</td>)}<td className="num"><b>{total(r)}</b></td></tr>))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="ax-chart" aria-hidden="true">
          <div className="ax-grid">{[1, .5, 0].map(f => <span key={f} style={{ bottom: f * 100 + '%' }}><em>{Math.round(top * f)}</em></span>)}</div>
          <ol className="ax-bars" style={{ '--n': rows.length } as CSSProperties}>
            {rows.map((r, i) => {
              const t = total(r);
              const edge = i < 2 ? 'l' : i > rows.length - 3 ? 'r' : '';
              return (
                <li key={r.day} tabIndex={-1} className={edge || undefined} style={{ '--h': (t / top) * 100 + '%' } as CSSProperties}>
                  <span className="ax-stack">
                    {SERIES.map(([k]) => r[k] > 0 && <i key={k} className={'s-' + k} style={{ flexGrow: r[k] }} />)}
                  </span>
                  {(rows.length - 1 - i) % every === 0 && <span className="ax-x">{dayName(r.day, { day: 'numeric', month: 'short' }).replace('.', '')}</span>}
                  <span className="ax-tip">
                    <b className="ax-tip-h">{dayName(r.day, { weekday: 'long', day: 'numeric', month: 'long' })}</b>
                    {SERIES.map(([k, l]) => <span key={k}><i className={'ax-key s-' + k} /><b>{r[k]}</b>{l.toLowerCase()}</span>)}
                    <span className="ax-tip-t"><b>{t}</b>разом</span>
                  </span>
                </li>);
            })}
          </ol>
        </div>
      )}
      {/* для читачів екрана — короткий підсумок; повні числа — у «Таблицею» */}
      {!table && all > 0 && <p className="vh">За {rows.length} днів: {SERIES.map(([k, l]) => `${l.toLowerCase()} ${sums[k]}`).join(', ')}. Найбільше за день — {Math.max(...rows.map(total))}. Повні числа — кнопка «Таблицею».</p>}
    </div>
  );
}
