import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { adminError } from '../../lib/admin';
import { money } from '../../lib/format';
import { STALE } from '../../lib/pricestats';
import { isFixed, type BuyerFlags } from '../../lib/fixedPrices';
import AdminSection from './AdminSection';
import DataTable, { type Col } from './DataTable';
import { ago } from './AdminAccounts';

/* Ціни скупників однією таблицею (2026-12, «таблиці з фільтрами» за TailAdmin, вибір власника): кожен товар кожного
   скупника — ціна, де вона між мінімумом і максимумом, коли оновлена й чи не застаріла. Фільтри: скупник і стан; пошук —
   за назвою товару. Рядок відкриває скупника на сторінці «Ціни». Ті самі таблиці, що читає сайт (buyers, buyer_items) */

type Buyer = BuyerFlags & { id: string; name: string; sort: number };
type Row = {
  buyer_id: string; item_id: number; min_price: number | null; max_price: number | null; price: number | null; price_at: string | null;
  items: { id: number; name: string; unit: string | null; image_url: string | null } | null;
};
type Line = Row & { buyer: Buyer | undefined; pos: number | null; state: 'fresh' | 'stale' | 'none' | 'fixed' };
/* для сортування «Оновлено»: без ціни — найстаріші, фіксовані — найновіші (їх не оновлюють за задумом) */
const age = (l: Line) => (l.state === 'fixed' ? Number.MAX_SAFE_INTEGER : l.price_at ? Date.parse(l.price_at) : 0);
const STATE: Record<Line['state'], [string, string]> = { fresh: ['свіжа', 'good'], stale: ['застаріла', 'warn'], none: ['ціни немає', 'bad'], fixed: ['фіксована', ''] };

export default function AdminPrices() {
  const [buyers, setBuyers] = useState<Buyer[] | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const [buyer, setBuyer] = useState('all');
  const [state, setState] = useState('all');
  useEffect(() => {
    setErr('');
    Promise.all([
      supabase!.from('buyers').select('*').order('sort'),
      supabase!.from('buyer_items').select('buyer_id,item_id,min_price,max_price,price,price_at,items(id,name,unit,image_url)'),
    ]).then(([b, i]) => {
      if (b.error || i.error) { setErr(adminError(b.error || i.error)); return; }
      setBuyers(b.data as Buyer[]); setRows(i.data as unknown as Row[]);
    });
  }, [tick]);

  const lines = useMemo<Line[]>(() => {
    const by = new Map((buyers ?? []).map(b => [b.id, b]));
    return (rows ?? []).map(r => {
      const b = by.get(r.buyer_id);
      const pos = r.price != null && r.min_price != null && r.max_price != null && r.max_price > r.min_price
        ? Math.max(0, Math.min(100, Math.round(((r.price - r.min_price) / (r.max_price - r.min_price)) * 100))) : null;
      const state: Line['state'] = isFixed(b) ? 'fixed' : r.price == null || !r.price_at ? 'none' : Date.now() - new Date(r.price_at).getTime() > STALE ? 'stale' : 'fresh';
      return { ...r, buyer: b, pos, state };
    });
  }, [buyers, rows]);
  const shown = useMemo(() => lines.filter(l => (buyer === 'all' || l.buyer_id === buyer) && (state === 'all' || l.state === state)), [lines, buyer, state]);
  const count = (s: string) => lines.filter(l => l.state === s).length;

  const cols: Col<Line>[] = [
    { key: 'item', label: 'Товар', sort: (a, b) => (a.items?.name ?? '').localeCompare(b.items?.name ?? '', 'uk'), render: l => (
      <Link className="ax-who" to={'/tsiny#' + encodeURIComponent(l.buyer_id)}>
        {l.items?.image_url ? <img src={l.items.image_url} alt="" width={32} height={32} loading="lazy" className="sq" /> : <span className="ax-ava sq" aria-hidden="true">{(l.items?.name ?? '?')[0]}</span>}
        <span><b>{l.items?.name ?? 'товар #' + l.item_id}</b><small className="muted">{l.buyer?.name ?? l.buyer_id}</small></span>
      </Link>) },
    { key: 'price', label: 'Ціна', num: true, sort: (a, b) => (a.price ?? -1) - (b.price ?? -1),
      render: l => l.price != null ? <span>{money(l.price)}{l.items?.unit && <small className="muted"> / {l.items.unit}</small>}</span> : <span className="muted">—</span> },
    { key: 'pos', label: 'Від мін. до макс.', sort: (a, b) => (a.pos ?? -1) - (b.pos ?? -1), hide: 'phone', render: l => l.pos == null ? <span className="muted">меж немає</span> : (
      <span className="ax-pos" title={`${money(l.min_price!)} – ${money(l.max_price!)}`}><span className="ax-meter" aria-hidden="true"><i style={{ width: l.pos + '%' }} /></span>{l.pos}%</span>) },
    { key: 'at', label: 'Оновлено', num: true, hide: 'phone', sort: (a, b) => age(a) - age(b),
      render: l => l.price_at ? <time dateTime={l.price_at} title={new Date(l.price_at).toLocaleString('uk-UA')}>{ago(l.price_at)}</time> : <span className="muted">ніколи</span> },
    { key: 'state', label: 'Стан', sort: (a, b) => a.state.localeCompare(b.state), render: l => <span className={'ax-badge ' + STATE[l.state][1]}>{STATE[l.state][0]}</span> },
  ];

  return (
    <AdminSection title="Ціни скупників" error={err} onRetry={() => setTick(t => t + 1)} loading={(!buyers || !rows) && !err}
      actions={rows && <button type="button" className="btn ghost sm" onClick={() => setTick(t => t + 1)}>Оновити</button>}
      hint={`Кожен товар кожного скупника. «Застаріла» — ціні понад ${STALE / 36e5} год. Натисни рядок — відкриється скупник на сторінці «Ціни».`}>
      {buyers && rows && (
        <DataTable label="Ціни скупників" rows={shown} cols={cols} rowKey={l => l.buyer_id + ':' + l.item_id} rowLink={l => '/tsiny#' + encodeURIComponent(l.buyer_id)}
          text={l => (l.items?.name ?? '') + ' ' + (l.buyer?.name ?? '')} placeholder="Товар чи скупник" sort={{ key: 'at', dir: 'asc' }}
          empty="За цими фільтрами товарів немає."
          filters={<>
            <label className="ax-dt-f">Скупник
              <select value={buyer} onChange={e => setBuyer(e.target.value)}>
                <option value="all">усі ({buyers.length})</option>
                {buyers.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="ax-dt-f">Стан
              <select value={state} onChange={e => setState(e.target.value)}>
                <option value="all">усі ({lines.length})</option>
                {(['stale', 'none', 'fresh', 'fixed'] as const).map(s => <option key={s} value={s}>{STATE[s][0]} ({count(s)})</option>)}
              </select>
            </label>
          </>} />)}
    </AdminSection>
  );
}
