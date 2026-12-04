import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { fetchLatestRelease } from '../../lib/admin';
import Icon from '../Icon';
import ActivityChart, { type DayRow, type Series } from './ActivityChart';

/* «Огляд» адмінки (2026-12, за схемою дашборду TailAdmin у стилі Q-Hub): чотири показники зі зміною за тиждень, дії гравців
   по днях, що чекає рішення, стан програми, бота й правил, останні дії гравців. Лише наявні таблиці й функції бази — без
   нових міграцій. Кожен блок вантажиться сам: не прочиталось одне — решта працює (specs/039 FR-024) */
export interface AdminCounts {
  unknown: number; limits: number; pending: number; drafts: number; wiki: number; news: number;
  /* false — лічильники черг програми не прочитались (немає прав чи функції) */
  queuesOk: boolean;
}
type App = { online_3m: number; online_24h: number; versions: { version: string | null; n: number }[] };
type Bot = { last_ok_at: string | null; last_error: string | null; prices_on: boolean; news_on: boolean };
type Ev = { category: Series; created_at: string; status: string };
type Recent = Ev & { id: number; profiles: { nick: string | null; name: string | null; avatar_url: string | null } | null };
type Run = { at: string; ok: boolean; error: string | null };
type People = { week: number; prev: number; total: number };

const DAY = 864e5;
const RANGES = [7, 30] as const;
const CAT: Record<Series, string> = { prices: 'Ціна скупника', marks: 'Мітка на мапі', guides: 'Гайд' };
const STATUS: Record<string, [string, string]> = {
  counted: ['зараховано', 'good'], pending: ['на розгляді', 'warn'], rejected: ['відхилено', 'bad'], removed: ['прибрано', 'muted'],
};
/* день за Києвом, «РРРР-ММ-ДД» — так збираються стовпчики графіка */
const kyivDay = (t: number | string) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });
const ago = (s: string | null) => {
  if (!s) return 'ще не було';
  const m = Math.floor((Date.now() - new Date(s).getTime()) / 60_000);
  return m < 1 ? 'щойно' : m < 60 ? `${m} хв тому` : m < 1440 ? `${Math.floor(m / 60)} год тому` : `${Math.floor(m / 1440)} дн тому`;
};
const n0 = (n: number) => n.toLocaleString('uk-UA');

/* події за 30 днів сторінками по 1000 (обмеження відповіді бази) */
async function loadEvents(): Promise<Ev[]> {
  const from = new Date(Date.now() - 30 * DAY).toISOString(), out: Ev[] = [];
  for (let page = 0; page < 40; page++) {
    const { data, error } = await supabase!.from('activity_events').select('category,created_at,status')
      .gte('created_at', from).order('created_at', { ascending: true }).range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    out.push(...((data ?? []) as Ev[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export default function AdminOverview({ counts, tick = 0 }: { counts: AdminCounts | null; tick?: number }) {
  const [app, setApp] = useState<App | null | undefined>(undefined);
  const [latest, setLatest] = useState<string | null>(null);
  const [bot, setBot] = useState<Bot | null | undefined>(undefined);
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [eventsErr, setEventsErr] = useState('');
  const [recent, setRecent] = useState<Recent[] | null>(null);
  const [people, setPeople] = useState<People | null>(null);
  const [run, setRun] = useState<Run | null | undefined>(undefined);
  const [range, setRange] = useState<(typeof RANGES)[number]>(30);

  useEffect(() => {
    const db = supabase!;
    db.rpc('admin_app_stats').then(({ data, error }) => setApp(error ? null : (data as App) ?? null));
    fetchLatestRelease().then(setLatest);
    db.from('discord_bot').select('last_ok_at,last_error,prices_on,news_on').maybeSingle().then(({ data }) => setBot((data as Bot) ?? null));
    setEventsErr('');
    loadEvents().then(setEvents, e => { setEvents([]); setEventsErr(e?.message || 'не прочиталось'); });
    db.from('activity_events').select('id,category,created_at,status,profiles(nick,name,avatar_url)').order('created_at', { ascending: false }).limit(8)
      .then(({ data, error }) => setRecent(error ? [] : ((data ?? []) as unknown as Recent[])));
    const d7 = new Date(Date.now() - 7 * DAY).toISOString(), d14 = new Date(Date.now() - 14 * DAY).toISOString();
    Promise.all([
      db.from('profiles').select('id', { count: 'exact', head: true }).gte('created_at', d7),
      db.from('profiles').select('id', { count: 'exact', head: true }).gte('created_at', d14).lt('created_at', d7),
      db.from('profiles').select('id', { count: 'exact', head: true }),
    ]).then(([a, b, c]) => setPeople(a.error ? null : { week: a.count ?? 0, prev: b.count ?? 0, total: c.count ?? 0 }));
    db.from('rules_sync_runs').select('at,ok,error').order('at', { ascending: false }).limit(1).maybeSingle()
      .then(({ data, error }) => setRun(error ? null : (data as Run) ?? null));
  }, [tick]);

  /* стовпчики: останні N днів, порожні дні — нулі */
  const days = (n: number): DayRow[] => {
    const by = new Map<string, DayRow>();
    for (let i = n - 1; i >= 0; i--) { const d = kyivDay(Date.now() - i * DAY); by.set(d, { day: d, prices: 0, marks: 0, guides: 0 }); }
    for (const e of events ?? []) { const r = by.get(kyivDay(e.created_at)); if (r && e.category in r) r[e.category]++; }
    return [...by.values()];
  };
  const week = (from: number, to: number) => (events ?? []).filter(e => { const t = Date.now() - new Date(e.created_at).getTime(); return t >= from * DAY && t < to * DAY; });
  const thisWeek = week(0, 7), prevWeek = week(7, 14);
  const by = (list: Ev[], k: Series) => list.filter(e => e.category === k).length;

  const c = counts;
  const queues = c ? c.unknown + c.limits + c.pending + c.drafts : 0;
  const waiting = c ? queues + c.wiki + c.news : 0;
  const onLatest = latest && app ? app.versions.filter(v => v.version === latest).reduce((a, v) => a + v.n, 0) : null;
  const users = app ? app.versions.reduce((a, v) => a + v.n, 0) : 0;
  const botBad = bot ? Boolean(bot.last_error) : false;

  /* «Потребує уваги»: лише ненульове, у порядку важливості; рядок веде туди, де це розбирають */
  const todo: { n: number; text: string; to: string }[] = c ? [
    { n: c.wiki, text: 'Пропозиції довідника від гравців', to: '?tab=review' },
    { n: c.unknown, text: 'Невідомі товари з вікна скупника', to: '?tab=queues' },
    { n: c.limits, text: 'Ціни поза межами скупника', to: '?tab=queues' },
    { n: c.pending, text: 'Ціни без другого підтвердження', to: '?tab=queues' },
    { n: c.drafts, text: 'Чернетки міток від помічників', to: '/mapa?tools=drafts' },
    { n: c.news, text: 'Чернетки новин для Discord', to: '?tab=news' },
  ].filter(t => t.n > 0) : [];
  const biggest = [...todo].sort((a, b) => b.n - a.n)[0];

  return (
    <div className="ax-dash">
      <div className="ax-kpis">
        <Kpi icon="layers" label="Чекає рішення" to={biggest?.to} value={c ? n0(waiting) : '…'}
          foot={!c ? '' : waiting ? `найбільше: ${biggest!.text.toLowerCase()}` : 'усе розібрано'} />
        <Kpi icon="chart" label="Дії гравців за 7 днів" to="?tab=stats" value={events ? n0(thisWeek.length) : '…'}
          delta={events && !eventsErr ? <Delta now={thisWeek.length} prev={prevWeek.length} /> : undefined}
          foot={events && !eventsErr ? `ціни ${by(thisWeek, 'prices')}, мітки ${by(thisWeek, 'marks')}, гайди ${by(thisWeek, 'guides')}` : eventsErr ? 'не прочиталось' : ''} />
        <Kpi icon="user" label="Нових гравців за 7 днів" to="?tab=accounts" value={people ? n0(people.week) : '…'}
          delta={people ? <Delta now={people.week} prev={people.prev} /> : undefined}
          foot={people ? `усього на сайті: ${n0(people.total)}` : ''} />
        <Kpi icon="download" label="У програмі зараз" to="?tab=app" value={app === undefined ? '…' : app ? n0(app.online_3m) : '—'}
          foot={app ? `за добу: ${n0(app.online_24h)}` : app === null ? 'не прочиталось' : ''} />
      </div>

      <Card className="ax-span-8" title="Дії гравців" hint="Ціни скупників, нові мітки на мапі й гайди — по днях, за Києвом."
        actions={(
          <div className="seg ax-seg" role="group" aria-label="Період">
            {RANGES.map(r => <button key={r} type="button" className={range === r ? 'on' : ''} aria-pressed={range === r} onClick={() => setRange(r)}>{r} днів</button>)}
          </div>)}>
        {!events ? <Skeleton rows={4} /> : eventsErr ? <p className="err">Дії не прочитались: {eventsErr}</p> : <ActivityChart rows={days(range)} />}
      </Card>

      <Card className="ax-span-4" title="Потребує уваги" hint="Усе, що чекає твого рішення.">
        {!c ? <Skeleton rows={3} /> : (todo.length === 0 && !botBad ? <p className="adm-empty">Усе спокійно — нічого не чекає.</p> : (
          <ul className="ax-todo">
            {botBad && <li className="bad"><Link to="?tab=discord"><b className="ax-todo-n">!</b><span>Discord-бот повідомив про помилку<small className="muted">{bot?.last_error}</small></span><Icon name="chev" size={16} /></Link></li>}
            {todo.map(t => <li key={t.text}><Link to={t.to}><b className="ax-todo-n">{t.n}</b><span>{t.text}</span><Icon name="chev" size={16} /></Link></li>)}
          </ul>))}
        {c && !c.queuesOk && <p className="err">Черги програми не прочитались — відкрий «Черги програми», там буде причина.</p>}
      </Card>

      <Card className="ax-span-8" title="Останні дії гравців" actions={<Link className="btn ghost sm" to="?tab=stats">Уся статистика</Link>}>
        {!recent ? <Skeleton rows={5} /> : recent.length === 0 ? <p className="adm-empty">Дій ще не було.</p> : (
          <div className="ax-tscroll">
            <table className="ax-table">
              <thead><tr><th scope="col">Гравець</th><th scope="col">Що зробив</th><th scope="col">Статус</th><th scope="col" className="num">Коли</th></tr></thead>
              <tbody>
                {recent.map(r => {
                  const who = r.profiles?.nick || r.profiles?.name || 'без ніку';
                  const [st, tone] = STATUS[r.status] ?? [r.status, 'muted'];
                  return (
                    <tr key={r.id}>
                      <td><span className="ax-who">{r.profiles?.avatar_url ? <img src={r.profiles.avatar_url} alt="" width={28} height={28} loading="lazy" /> : <span className="ax-ava" aria-hidden="true">{who[0].toUpperCase()}</span>}<b>{who}</b></span></td>
                      <td><span className="ax-cat"><i className={'ax-key s-' + r.category} aria-hidden="true" />{CAT[r.category] ?? r.category}</span></td>
                      <td><span className={'ax-badge ' + tone}>{st}</span></td>
                      <td className="num muted"><time dateTime={r.created_at} title={new Date(r.created_at).toLocaleString('uk-UA')}>{ago(r.created_at)}</time></td>
                    </tr>);
                })}
              </tbody>
            </table>
          </div>)}
      </Card>

      <Card className="ax-span-4" title="Стан систем">
        <ul className="ax-sys">
          <li>
            <Dot tone={app === undefined ? 'muted' : app ? 'good' : 'bad'} />
            <span><b>Програма</b><small className="muted">{app === undefined ? '…' : app ? `${n0(app.online_3m)} зараз, ${n0(app.online_24h)} за добу` : 'стан не прочитався'}</small>
              {onLatest !== null && users > 0 && (
                <span className="ax-adopt">
                  <span className="ax-meter" aria-hidden="true"><i style={{ width: Math.round((onLatest / users) * 100) + '%' }} /></span>
                  <small className="muted">на {latest}: {onLatest} з {users} за тиждень</small>
                </span>)}
            </span>
            <Link to="?tab=app" aria-label="Програма — відкрити"><Icon name="chev" size={16} /></Link>
          </li>
          <li>
            <Dot tone={bot === undefined ? 'muted' : bot === null ? 'muted' : botBad ? 'bad' : 'good'} />
            <span><b>Discord-бот</b><small className="muted">{bot === undefined ? '…' : bot === null ? 'не налаштовано' : botBad ? 'помилка — відкрий розділ' : `працює, остання дія ${ago(bot.last_ok_at)}`}</small></span>
            <Link to="?tab=discord" aria-label="Discord-бот — відкрити"><Icon name="chev" size={16} /></Link>
          </li>
          <li>
            <Dot tone={run === undefined ? 'muted' : !run ? 'muted' : run.ok ? 'good' : 'bad'} />
            <span><b>Правила сервера</b><small className="muted">{run === undefined ? '…' : !run ? 'ще не оновлювались' : run.ok ? `оновлено ${ago(run.at)}` : `не оновились ${ago(run.at)}`}</small></span>
            <Link to="?tab=rules" aria-label="Правила сервера — відкрити"><Icon name="chev" size={16} /></Link>
          </li>
          <li>
            <Dot tone={!c ? 'muted' : !c.queuesOk ? 'bad' : queues ? 'warn' : 'good'} />
            <span><b>Черги програми</b><small className="muted">{!c ? '…' : !c.queuesOk ? 'не прочитались' : queues ? `${queues} чекають розбору` : 'порожні'}</small></span>
            <Link to="?tab=queues" aria-label="Черги програми — відкрити"><Icon name="chev" size={16} /></Link>
          </li>
        </ul>
      </Card>
    </div>
  );
}

function Card({ title, hint, actions, className = '', children }: { title: string; hint?: string; actions?: ReactNode; className?: string; children: ReactNode }) {
  const id = 'ax-c-' + title.replace(/\s+/g, '-');
  return (
    <section className={'ax-card ' + className} aria-labelledby={id}>
      <header className="ax-card-h">
        <div><h2 id={id}>{title}</h2>{hint && <p className="muted">{hint}</p>}</div>
        {actions}
      </header>
      {children}
    </section>
  );
}

function Kpi({ icon, label, value, delta, foot, to }: { icon: string; label: string; value: string; delta?: ReactNode; foot?: string; to?: string }) {
  const body = (
    <>
      <span className="ax-kpi-l"><Icon name={icon} size={18} />{label}</span>
      <b className="ax-kpi-v">{value}</b>
      <span className="ax-kpi-f">{delta}{foot && <small className="muted">{foot}</small>}</span>
    </>);
  return to ? <Link className="ax-card ax-kpi" to={to}>{body}</Link> : <div className="ax-card ax-kpi">{body}</div>;
}

/* зміна до попереднього тижня: від 5 і більше — у відсотках, менше — різницею; колір і стрілка з текстом, не лише колір */
function Delta({ now, prev }: { now: number; prev: number }) {
  if (now === prev) return <span className="ax-delta">як тижнем раніше</span>;
  const up = now > prev;
  const by = prev >= 5 ? Math.round((Math.abs(now - prev) / prev) * 100) + '%' : String(Math.abs(now - prev));
  return (
    <span className={'ax-delta ' + (up ? 'up' : 'down')}>
      <Icon name={up ? 'up' : 'down'} size={14} />{up ? '+' : '−'}{by}<span className="vh">{up ? ' більше' : ' менше'}, ніж тижнем раніше</span>
    </span>);
}

function Dot({ tone }: { tone: string }) { return <i className={'ax-dot ' + tone} aria-hidden="true" />; }

function Skeleton({ rows }: { rows: number }) {
  return <div className="sk" role="status" aria-label="Завантажую">{Array.from({ length: rows }, (_, i) => <span key={i} className="sk-row"><i /><span><i /><i /></span><i /></span>)}</div>;
}

