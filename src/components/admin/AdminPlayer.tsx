import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { ROLE_NAMES, adminError, day } from '../../lib/admin';
import { NotifyDialog, type NotifyDraft } from './AdminNotifications';
import { RoleForm, TeamForm, ago, roleTone, type Account } from './AdminAccounts';
import Icon from '../Icon';

/* Профіль гравця в адмінці (2026-12, як «User Profile» у TailAdmin, вибір власника): хто це, персонажі, внески за період,
   довідник (пропозиції й заборона), роль, команда на головній і сповіщення — в одному місці. Відкривається з таблиці
   «Гравці й ролі» (?tab=player&id=…). Дані — наявні функції й таблиці (admin_accounts, activity_user_events, wiki_proposals,
   wiki_bans, team_members); кожне читання й дію перевіряє база, лише admin */

type Ev = { event_id: number; category: string; title: string | null; link: string | null; created_at: string; status: string; counted: boolean; reason: string | null };
type Base = Pick<Account, 'id' | 'nick' | 'name' | 'avatar_url' | 'role' | 'created_at'> & Partial<Pick<Account, 'last_seen' | 'version' | 'characters'>>;
const DAY = 864e5;
const CAT: Record<string, string> = { prices: 'Ціна скупника', marks: 'Мітка на мапі', guides: 'Гайд' };
const STATUS: Record<string, [string, string]> = {
  counted: ['зараховано', 'good'], pending: ['на розгляді', 'warn'], rejected: ['відхилено', 'bad'], removed: ['прибрано', ''],
};
const PROPOSAL: [string, string][] = [['pending', 'на розгляді'], ['conflict', 'конфлікт'], ['accepted', 'прийнято'], ['accepted_edited', 'прийнято з правками'], ['rejected', 'відхилено'], ['withdrawn', 'відкликано']];
const PERIODS: [number, string][] = [[30, '30 днів'], [90, '90 днів'], [365, 'рік']];
const iso = (t: number) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' });

export default function AdminPlayer({ id }: { id: string }) {
  const { session } = useAuth();
  const [p, setP] = useState<Base | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [team, setTeam] = useState<{ title: string; sort: number } | null | undefined>(undefined);
  const [teamOk, setTeamOk] = useState(true);
  const [ban, setBan] = useState<{ reason: string; at: string } | null | undefined>(undefined);
  const [props, setProps] = useState<Record<string, number> | null>(null);
  const [period, setPeriod] = useState(30);
  const [evs, setEvs] = useState<Ev[] | null>(null);
  const [evErr, setEvErr] = useState('');
  const [notify, setNotify] = useState<NotifyDraft | null>(null);

  useEffect(() => {
    const db = supabase!;
    setP(undefined); setErr('');
    (async () => {
      const { data, error } = await db.from('profiles').select('id,nick,name,avatar_url,role,created_at').eq('id', id).maybeSingle();
      if (error) { setErr(adminError(error)); setP(null); return; }
      if (!data) { setP(null); return; }
      const base = data as Base;
      setP(base);
      /* останній вхід у програму й персонажі — лише через функцію адміна; шукаємо за ніком і беремо саме цей акаунт */
      const q = base.nick || base.name;
      if (q) {
        const r = await db.rpc('admin_accounts', { q, p_offset: 0, p_limit: 100 });
        const full = ((r.data || []) as Account[]).find(a => a.id === id);
        if (full) setP({ ...base, last_seen: full.last_seen, version: full.version, characters: full.characters });
      }
    })();
    db.from('team_members').select('title,sort').eq('user_id', id).maybeSingle()
      .then(({ data, error }) => { setTeamOk(!error); setTeam(error ? null : (data as { title: string; sort: number } | null)); });
    db.from('wiki_bans').select('reason,at').eq('user_id', id).maybeSingle().then(({ data, error }) => setBan(error ? null : (data as { reason: string; at: string } | null)));
    db.from('wiki_proposals').select('status').eq('author', id).limit(2000).then(({ data, error }) => {
      if (error) { setProps(null); return; }
      const by: Record<string, number> = {};
      for (const r of (data || []) as { status: string }[]) by[r.status] = (by[r.status] || 0) + 1;
      setProps(by);
    });
  }, [id]);

  useEffect(() => {
    setEvs(null); setEvErr('');
    supabase!.rpc('activity_user_events', { p_user: id, p_from: iso(Date.now() - (period - 1) * DAY), p_to: iso(Date.now()) })
      .then(({ data, error }) => { if (error) { setEvErr(adminError(error)); setEvs([]); } else setEvs((data || []) as Ev[]); });
  }, [id, period]);

  if (p === undefined) return <section className="ax-card"><div className="sk" role="status" aria-label="Завантажую"><span className="sk-row"><i /><span><i /><i /></span><i /></span></div></section>;
  if (p === null) return (
    <section className="ax-card">
      <p className={err ? 'err' : 'adm-empty'}>{err || 'Такого гравця немає — можливо, акаунт видалили.'}</p>
      <Link className="btn ghost sm" to="?tab=accounts">До всіх гравців</Link>
    </section>);

  const who = p.nick || p.name || 'без ніку';
  const me = session?.user.id === p.id;
  const sum = (k: string) => (evs ?? []).filter(e => e.category === k).length;
  const counted = (evs ?? []).filter(e => e.counted).length;
  const propTotal = props ? Object.values(props).reduce((a, n) => a + n, 0) : 0;

  return (
    <div className="ax-prof">
      <section className="ax-card ax-prof-h" aria-label={'Гравець ' + who}>
        {p.avatar_url ? <img src={p.avatar_url} alt="" width={72} height={72} /> : <span className="ax-ava ax-ava-l" aria-hidden="true">{who[0].toUpperCase()}</span>}
        <div className="ax-prof-id">
          <h2>{who}{me && <span className="muted"> (ти)</span>} <span className={'ax-badge ' + roleTone(p.role)}>{ROLE_NAMES[p.role] || p.role}</span></h2>
          <p className="muted">
            <span>Discord: {p.name || '—'}</span>
            <span>на сайті з {day(p.created_at)}</span>
            <span>{p.last_seen ? `у програмі ${ago(p.last_seen)}${p.version ? ', v' + p.version : ''}` : p.characters ? 'у програмі ще не був' : ''}</span>
          </p>
        </div>
        <div className="ax-prof-act">
          <button type="button" className="btn sm" onClick={() => setNotify({ recipient: { id: p.id, nick: p.nick } })}><Icon name="bell" size={16} />Надіслати сповіщення</button>
          <Link className="btn ghost sm" to="?tab=accounts">Усі гравці</Link>
        </div>
      </section>

      <div className="ax-dash">
        <section className="ax-card ax-span-8" aria-labelledby="pl-act">
          <header className="ax-card-h">
            <div><h2 id="pl-act">Внески</h2><p className="muted">Ціни, мітки й гайди за період — так само рахує «Статистика активності».</p></div>
            <div className="seg ax-seg" role="group" aria-label="Період">
              {PERIODS.map(([d, l]) => <button key={d} type="button" className={period === d ? 'on' : ''} aria-pressed={period === d} onClick={() => setPeriod(d)}>{l}</button>)}
            </div>
          </header>
          {evs === null ? <div className="sk" role="status" aria-label="Завантажую">{[0, 1, 2].map(i => <span key={i} className="sk-row"><i /><span><i /><i /></span><i /></span>)}</div>
            : evErr ? <p className="err">{evErr}</p> : (
              <>
                <ul className="ax-mini">
                  <li><span className="ax-cat"><i className="ax-key s-prices" aria-hidden="true" />Ціни</span><b>{sum('prices')}</b></li>
                  <li><span className="ax-cat"><i className="ax-key s-marks" aria-hidden="true" />Мітки</span><b>{sum('marks')}</b></li>
                  <li><span className="ax-cat"><i className="ax-key s-guides" aria-hidden="true" />Гайди</span><b>{sum('guides')}</b></li>
                  <li><span>Зараховано в конкурс</span><b>{counted}</b></li>
                </ul>
                {evs.length === 0 ? <p className="adm-empty">За цей час внесків не було.</p> : (
                  <div className="ax-tscroll">
                    <table className="ax-table">
                      <thead><tr><th scope="col">Що</th><th scope="col">Статус</th><th scope="col" className="num">Коли</th></tr></thead>
                      <tbody>
                        {evs.slice(0, 12).map(e => {
                          /* «зараховано» з боку джерела, але не в конкурс (понад ліміт за добу, виключення) — окремо */
                          const [st, tone] = e.status === 'counted' && !e.counted ? ['не в конкурсі', 'warn'] : STATUS[e.status] ?? [e.status, ''];
                          const what = e.title || CAT[e.category] || e.category;
                          return (
                            <tr key={e.event_id}>
                              <td><span className="ax-cat"><i className={'ax-key s-' + e.category} aria-hidden="true" />
                                {!e.link ? what : e.link.startsWith('/') ? <Link to={e.link}>{what}</Link> : <a href={e.link}>{what}</a>}</span></td>
                              <td><span className={'ax-badge ' + tone}>{st}</span></td>
                              <td className="num muted"><time dateTime={e.created_at}>{ago(e.created_at)}</time></td>
                            </tr>);
                        })}
                      </tbody>
                    </table>
                  </div>)}
                {evs.length > 12 && <Link className="btn ghost sm" to="?tab=stats">Усі {evs.length} — у «Статистиці активності»</Link>}
              </>)}
        </section>

        <div className="ax-span-4 ax-col">
          <section className="ax-card" aria-labelledby="pl-role">
            <header className="ax-card-h"><div><h2 id="pl-role">Роль</h2><p className="muted">Що гравець може робити на сайті.</p></div></header>
            <RoleForm a={p} onRole={role => setP(x => (x ? { ...x, role } : x))} />
          </section>
          <section className="ax-card" aria-labelledby="pl-team">
            <header className="ax-card-h"><div><h2 id="pl-team">Команда на головній</h2></div></header>
            {team === undefined ? <p className="muted">…</p> : !teamOk ? <p className="muted">Блоку команди ще немає в базі.</p>
              : <TeamForm id={p.id} nick={p.nick} cur={team} onSaved={setTeam} />}
          </section>
          <section className="ax-card" aria-labelledby="pl-wiki">
            <header className="ax-card-h"><div><h2 id="pl-wiki">Довідник</h2></div></header>
            {ban && <p className="ax-ban"><b>Заборонено пропонувати правки</b><small className="muted">з {day(ban.at)}: {ban.reason}</small><Link to="?tab=hidden">Заборони</Link></p>}
            {props === null ? <p className="muted">Пропозиції не прочитались.</p> : propTotal === 0 ? <p className="adm-empty">Пропозицій ще не було.</p> : (
              <ul className="ax-mini">{PROPOSAL.filter(([k]) => props[k]).map(([k, l]) => <li key={k}><span>{l}</span><b>{props[k]}</b></li>)}</ul>)}
          </section>
          <section className="ax-card" aria-labelledby="pl-chars">
            <header className="ax-card-h"><div><h2 id="pl-chars">Персонажі</h2></div></header>
            {!p.characters ? <p className="muted">Не прочитались.</p> : p.characters.length === 0 ? <p className="adm-empty">Персонажів ще немає.</p> : (
              <ul className="ax-mini">{p.characters.map(c => <li key={c.name}><span>{c.name}</span><b className="muted">{c.static_id ? '#' + c.static_id : 'без статіку'}</b></li>)}</ul>)}
          </section>
        </div>
      </div>
      <NotifyDialog draft={notify} onClose={() => setNotify(null)} />
    </div>
  );
}
