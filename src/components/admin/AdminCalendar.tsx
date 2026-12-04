import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { supabase } from '../../lib/supabase';
import { adminError } from '../../lib/admin';
import { EVENTS } from '../../lib/events';
import { kyivDay, phase, range, type Promo, type SeasonEvent } from '../../lib/seasons';
import EventForm from '../EventForm';
import { PromoForm } from '../EventsBlock';
import Icon from '../Icon';

/* Календар івентів (2026-12, як «Calendar» у TailAdmin, вибір власника): місяць з івентами, батл пасами й промокодами
   смугами через дні; клік по дню — новий івент з цією датою, по смузі — змінити. Під календарем — усе за місяць списком
   (на телефоні смуги вузькі) і щоденний розклад за Києвом. Дані й форми ті самі, що на WIKI «Івенти» (season_events,
   promo_codes, EventForm, PromoForm); зберігати можуть admin, редактори й модератори — перевіряє база */

type Kind = 'event' | 'battlepass' | 'promo';
type Item = { key: string; kind: Kind; title: string; from: string; to: string | null; open: () => void };
type Placed = { it: Item; col: number; span: number; lane: number; cutL: boolean; cutR: boolean };
const KIND: Record<Kind, string> = { event: 'Івент', battlepass: 'Батл пас', promo: 'Промокод' };
const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const LANES = 3;
const END = '9999-12-31';
const pad = (n: number) => String(n).padStart(2, '0');
const addDays = (d: string, n: number) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)).toISOString().slice(0, 10);
const monthName = (ym: string) => new Date(ym + '-15T12:00:00Z').toLocaleDateString('uk-UA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(' р.', '');
const dayName = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const shiftMonth = (ym: string, n: number) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };

/* тижні місяця з понеділка; шостий — лише якщо в ньому ще є дні цього місяця */
function weeks(ym: string): string[][] {
  const first = ym + '-01';
  const back = (new Date(first + 'T12:00:00Z').getUTCDay() + 6) % 7;
  const start = addDays(first, -back);
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)))
    .filter((wk, i) => i < 5 || wk[0].slice(0, 7) === ym);
}
/* смуги тижня по доріжках (як у FullCalendar): раніші й довші — вище; доріжка вільна, якщо попередня смуга вже скінчилась */
function place(week: string[], items: Item[]): Placed[] {
  const a = week[0], z = week[6], ends: string[] = [], out: Placed[] = [];
  const inWeek = items.filter(it => it.from <= z && (it.to ?? END) >= a)
    .sort((p, q) => p.from.localeCompare(q.from) || (q.to ?? END).localeCompare(p.to ?? END));
  for (const it of inWeek) {
    const s = it.from < a ? a : it.from, e = (it.to ?? END) > z ? z : (it.to ?? END);
    let lane = ends.findIndex(x => x < s);
    if (lane < 0) { lane = ends.length; ends.push(e); } else ends[lane] = e;
    out.push({ it, col: week.indexOf(s), span: week.indexOf(e) - week.indexOf(s) + 1, lane, cutL: it.from < a, cutR: (it.to ?? END) > z });
  }
  return out;
}

export default function AdminCalendar() {
  const today = kyivDay(Date.now());
  const [ym, setYm] = useState(today.slice(0, 7));
  const [events, setEvents] = useState<SeasonEvent[] | null>(null);
  const [promos, setPromos] = useState<Promo[] | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const [edit, setEdit] = useState<{ kind: 'event'; row: Partial<SeasonEvent> } | { kind: 'promo'; row: Partial<Promo> } | null>(null);
  useEffect(() => {
    setErr('');
    Promise.all([
      supabase!.from('season_events').select('*').order('starts_on'),
      supabase!.from('promo_codes').select('*').order('starts_on'),
    ]).then(([e, p]) => {
      if (e.error) setErr(adminError(e.error));
      setEvents((e.data ?? []) as SeasonEvent[]); setPromos(p.error ? [] : (p.data ?? []) as Promo[]);
    });
  }, [tick]);

  const items = useMemo<Item[]>(() => [
    ...(events ?? []).map(e => ({ key: 'e' + e.id, kind: (e.kind === 'battlepass' ? 'battlepass' : 'event') as Kind, title: e.title, from: e.starts_on, to: e.ends_on,
      open: () => setEdit({ kind: 'event', row: e }) })),
    ...(promos ?? []).map(p => ({ key: 'p' + p.id, kind: 'promo' as Kind, title: p.code, from: p.starts_on, to: p.ends_on, open: () => setEdit({ kind: 'promo', row: p }) })),
  ], [events, promos]);
  const grid = weeks(ym);
  const month = items.filter(it => it.from <= ym + '-31' && (it.to ?? END) >= ym + '-01').sort((a, b) => a.from.localeCompare(b.from));
  const saved = () => { setEdit(null); setTick(t => t + 1); };

  return (
    <div className="ax-view">
      <section className="ax-card" aria-labelledby="cal-h">
        <header className="ax-card-h ax-cal-bar">
          <div className="ax-cal-nav">
            <button type="button" className="ax-ib" onClick={() => setYm(m => shiftMonth(m, -1))} aria-label="Попередній місяць"><Icon name="chev" size={16} className="ax-left" /></button>
            <button type="button" className="ax-ib" onClick={() => setYm(m => shiftMonth(m, 1))} aria-label="Наступний місяць"><Icon name="chev" size={16} className="ax-right" /></button>
            <h2 id="cal-h" aria-live="polite">{monthName(ym)}</h2>
            {ym !== today.slice(0, 7) && <button type="button" className="btn ghost sm" onClick={() => setYm(today.slice(0, 7))}>Сьогодні</button>}
          </div>
          <div className="ax-cal-act">
            <button type="button" className="btn ghost sm" onClick={() => setEdit({ kind: 'promo', row: { starts_on: today, ends_on: today } })}><Icon name="plus" size={16} />Промокод</button>
            <button type="button" className="btn acc sm" onClick={() => setEdit({ kind: 'event', row: { starts_on: today, ends_on: today } })}><Icon name="plus" size={16} />Новий івент</button>
          </div>
        </header>
        <ul className="ax-legend-l" aria-label="Позначення">
          {(Object.keys(KIND) as Kind[]).map(k => <li key={k}><i className={'ax-key k-' + k} aria-hidden="true" />{KIND[k]}</li>)}
        </ul>
        {err && <p className="err">{err}</p>}
        {!events ? <div className="sk" role="status" aria-label="Завантажую">{[0, 1, 2].map(i => <span key={i} className="sk-row"><i /><span><i /><i /></span><i /></span>)}</div> : (
          <div className="ax-cal" role="group" aria-label={'Календар: ' + monthName(ym)}>
            <div className="ax-cal-head" aria-hidden="true">{WEEK.map((d, i) => <span key={d} className={i > 4 ? 'we' : undefined}>{d}</span>)}</div>
            {grid.map(week => <Week key={week[0]} week={week} items={items} ym={ym} today={today} onDay={d => setEdit({ kind: 'event', row: { starts_on: d, ends_on: d } })} />)}
          </div>)}
      </section>

      <div className="ax-dash">
        <section className="ax-card ax-span-8" aria-labelledby="cal-list">
          <header className="ax-card-h"><div><h2 id="cal-list">Цього місяця</h2><p className="muted">Усе, що триває хоч один день місяця. Натисни, щоб змінити.</p></div></header>
          {!events ? null : month.length === 0 ? <p className="adm-empty">Цього місяця нічого немає — додай івент чи промокод.</p> : (
            <ul className="ax-agenda">
              {month.map(it => {
                const ph = phase(it.from, it.to, today);
                return (
                  <li key={it.key}>
                    <button type="button" onClick={it.open}>
                      <i className={'ax-key k-' + it.kind} aria-hidden="true" />
                      <span><b>{it.title}</b><small className="muted">{KIND[it.kind]}, {range(it.from, it.to, today)}</small></span>
                      <span className={'ax-badge ' + (ph.kind === 'now' ? 'good' : ph.kind === 'soon' ? 'warn' : '')}>{ph.kind === 'now' ? 'триває' : ph.kind === 'soon' ? 'скоро' : 'минув'}</span>
                    </button>
                  </li>);
              })}
            </ul>)}
        </section>
        <section className="ax-card ax-span-4" aria-labelledby="cal-daily">
          <header className="ax-card-h"><div><h2 id="cal-daily">Щодня за Києвом</h2><p className="muted">Розклад сервера — однаковий щодня, тому не в календарі.</p></div></header>
          <ul className="ax-mini">{EVENTS.map(e => <li key={e.id}><span>{e.name}</span><b className="muted">{e.sched}</b></li>)}</ul>
        </section>
      </div>

      {edit?.kind === 'event' && <EventForm row={edit.row} onClose={() => setEdit(null)} onSaved={saved} />}
      {edit?.kind === 'promo' && <PromoDialog row={edit.row} onClose={() => setEdit(null)} onDone={saved} />}
    </div>
  );
}

function Week({ week, items, ym, today, onDay }: { week: string[]; items: Item[]; ym: string; today: string; onDay: (d: string) => void }) {
  const placed = place(week, items);
  const used = Math.min(LANES, Math.max(1, ...placed.map(p => p.lane + 1)));
  /* що не влізло в LANES доріжок — «ще N» під днем */
  const more = week.map((_, i) => placed.filter(p => p.lane >= LANES && p.col <= i && i < p.col + p.span).length);
  return (
    <div className="ax-week" style={{ '--lanes': used } as CSSProperties}>
      {week.map((d, i) => (
        <button key={d} type="button" className={'ax-day' + (d.slice(0, 7) !== ym ? ' out' : '') + (i > 4 ? ' we' : '') + (d === today ? ' now' : '')}
          style={{ gridColumn: i + 1 }} aria-current={d === today ? 'date' : undefined} aria-label={`${dayName(d)} — додати івент`} onClick={() => onDay(d)}>
          <span className="ax-day-n">{+d.slice(8, 10)}</span>
        </button>))}
      {placed.filter(p => p.lane < LANES).map(p => (
        <button key={p.it.key + week[0]} type="button" className={'ax-bar k-' + p.it.kind + (p.cutL ? ' cut-l' : '') + (p.cutR ? ' cut-r' : '')}
          style={{ gridColumn: `${p.col + 1} / span ${p.span}`, gridRow: p.lane + 2 }}
          title={`${KIND[p.it.kind]}: ${p.it.title}`} aria-label={`${KIND[p.it.kind]} «${p.it.title}» — змінити`} onClick={p.it.open}>
          {p.it.title}
        </button>))}
      {more.map((n, i) => n > 0 && <span key={'m' + i} className="ax-more" style={{ gridColumn: i + 1, gridRow: used + 2 }}>ще {n}</span>)}
    </div>
  );
}

/* промокод у вікні: форма та сама, що на WIKI «Івенти» */
function PromoDialog({ row, onClose, onDone }: { row: Partial<Promo>; onClose: () => void; onDone: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => { dlg.current?.showModal(); }, []);
  return (
    <dialog ref={dlg} className="modal" aria-labelledby="promo-h" onClose={onClose}>
      <div className="modal-box">
        <div className="row between"><h2 id="promo-h">{row.id ? 'Змінити промокод' : 'Новий промокод'}</h2>
          <button type="button" className="btn sm ghost" onClick={onClose} aria-label="Закрити форму"><Icon name="x" size={18} /></button></div>
        <PromoForm row={row} done={onDone} />
      </div>
    </dialog>
  );
}
