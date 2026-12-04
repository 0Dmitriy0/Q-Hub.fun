import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../Icon';

/* Таблиця адмінки з пошуком, фільтрами, сортуванням і сторінками (як «Data Tables» у TailAdmin, 2026-12, вибір власника).
   Усе — на вже завантажених рядках: пошук за текстом рядка, клік по заголовку — сортування (ще раз — навпаки), внизу —
   «Показано 1–25 з 312», розмір сторінки й номери сторінок. Рядок з посиланням відкривається кліком будь-де в ньому,
   а для клавіатури посилання стоїть у першій клітинці. Колонки з hide: 'phone' на телефоні ховаються */

export type Col<T> = {
  key: string; label: string; render: (r: T) => ReactNode;
  sort?: (a: T, b: T) => number; num?: boolean; hide?: 'phone';
};
type Dir = 'asc' | 'desc';

export default function DataTable<T>({ label, rows, cols, rowKey, text, placeholder = 'Пошук', initialQuery = '', filters, sort: initial, pageSizes = [10, 25, 50], rowLink, empty = 'Нічого немає.' }: {
  label: string; rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; text?: (r: T) => string; placeholder?: string; initialQuery?: string;
  filters?: ReactNode; sort?: { key: string; dir: Dir }; pageSizes?: number[]; rowLink?: (r: T) => string; empty?: string;
}) {
  const navigate = useNavigate();
  const [q, setQ] = useState(initialQuery);
  const [sort, setSort] = useState<{ key: string; dir: Dir } | null>(initial ?? null);
  const [size, setSize] = useState(pageSizes[1] ?? pageSizes[0]);
  const [page, setPage] = useState(0);

  const t = q.trim().toLowerCase();
  const found = useMemo(() => (t && text ? rows.filter(r => text(r).toLowerCase().includes(t)) : rows), [rows, t, text]);
  const sorted = useMemo(() => {
    const col = sort && cols.find(c => c.key === sort.key);
    if (!col?.sort) return found;
    const k = sort!.dir === 'asc' ? 1 : -1;
    return [...found].sort((a, b) => k * col.sort!(a, b));
  }, [found, sort, cols]);
  /* інший пошук, фільтр (інша кількість рядків) чи розмір — з першої сторінки. Не за самим масивом: батько може будувати
     його заново на кожен показ, і сторінка скидалась би щоразу */
  useEffect(() => { setPage(0); }, [t, rows.length, size]);
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const at = Math.min(page, pages - 1);
  const view = sorted.slice(at * size, at * size + size);

  const flip = (key: string) => setSort(s => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  /* клік по рядку — як по посиланню в ньому; кнопки й поля в рядку працюють самі; Ctrl/⌘ — нова вкладка */
  const open = (r: T) => (e: MouseEvent<HTMLTableRowElement>) => {
    if (!rowLink || (e.target as HTMLElement).closest('a, button, input, select, label, textarea')) return;
    if (e.ctrlKey || e.metaKey) { window.open(rowLink(r), '_blank'); return; }
    navigate(rowLink(r));
  };

  return (
    <div className="ax-dt">
      <div className="ax-dt-bar">
        {text && (
          <label className="ax-dt-q">
            <Icon name="search" size={18} />
            <span className="vh">Пошук: {label}</span>
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} />
          </label>)}
        {filters}
      </div>
      {sorted.length === 0 ? <p className="adm-empty">{t ? `Нічого не знайдено за «${q.trim()}».` : empty}</p> : (
        <div className="ax-tscroll">
          <table className="ax-table ax-dt-t">
            <caption className="vh">{label}</caption>
            <thead>
              <tr>{cols.map(c => {
                const on = sort?.key === c.key;
                return (
                  <th key={c.key} scope="col" className={(c.num ? 'num' : '') + (c.hide ? ' ax-dt-hide' : '')} aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {c.sort
                      ? <button type="button" className={'ax-dt-sort' + (on ? ' on' : '')} onClick={() => flip(c.key)}>{c.label}<Icon name={on && sort!.dir === 'desc' ? 'down' : 'up'} size={14} /></button>
                      : c.label}
                  </th>);
              })}</tr>
            </thead>
            <tbody>
              {view.map(r => (
                <tr key={rowKey(r)} className={rowLink ? 'go' : undefined} onClick={rowLink ? open(r) : undefined}>
                  {cols.map(c => <td key={c.key} className={(c.num ? 'num' : '') + (c.hide ? ' ax-dt-hide' : '')}>{c.render(r)}</td>)}
                </tr>))}
            </tbody>
          </table>
        </div>)}
      {sorted.length > 0 && (
        <div className="ax-dt-foot">
          <p className="muted" aria-live="polite">Показано {at * size + 1}–{Math.min(sorted.length, at * size + size)} з {sorted.length}</p>
          <label className="ax-dt-size">По
            <select value={size} onChange={e => setSize(Number(e.target.value))}>{pageSizes.map(n => <option key={n} value={n}>{n}</option>)}</select>
          </label>
          {pages > 1 && (
            <nav className="ax-pages" aria-label={'Сторінки: ' + label}>
              <button type="button" className="ax-ib" disabled={at === 0} onClick={() => setPage(at - 1)} aria-label="Попередня сторінка"><Icon name="chev" size={16} className="ax-left" /></button>
              {nums(at, pages).map((n, i) => n < 0
                ? <span key={'gap' + i} className="ax-gap" aria-hidden="true">…</span>
                : <button key={n} type="button" className={'ax-pg' + (n === at ? ' on' : '')} aria-current={n === at ? 'page' : undefined} onClick={() => setPage(n)}>{n + 1}</button>)}
              <button type="button" className="ax-ib" disabled={at === pages - 1} onClick={() => setPage(at + 1)} aria-label="Наступна сторінка"><Icon name="chev" size={16} className="ax-right" /></button>
            </nav>)}
        </div>)}
    </div>
  );
}

/* номери сторінок: перша, остання, поточна й сусіди; пропуски — «…» (-1) */
function nums(at: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  const set = new Set([0, pages - 1, at - 1, at, at + 1].filter(n => n >= 0 && n < pages));
  const out: number[] = [];
  [...set].sort((a, b) => a - b).forEach((n, i, a) => { if (i && n - a[i - 1] > 1) out.push(-1); out.push(n); });
  return out;
}
