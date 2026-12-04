import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { ROLES, ROLE_NAMES, adminError, day } from '../../lib/admin';
import AdminSection from './AdminSection';
import DataTable, { type Col } from './DataTable';

/* Гравці й ролі (specs/039 US2; таблиця з фільтрами — 2026-12, за TailAdmin, вибір власника): усі акаунти сайту
   вантажаться порціями по 100 (0047 admin_accounts, більше функція не дає) і далі шукаються, фільтруються й сортуються
   на місці. Рядок відкриває профіль гравця (AdminPlayer): там роль, команда на головній, внески й сповіщення.
   Персонажі — лише ім'я й статік. Свою роль admin і роль останнього admin база зняти не дасть (0046 admin_set_role) */
export type Account = { id: string; nick: string | null; name: string; avatar_url: string | null; role: string; created_at: string;
  last_seen: string | null; version: string | null; characters: { name: string; static_id: number | null }[]; total?: number };
const PAGE = 100, MAX_PAGES = 50;
const DAY = 864e5;
const RANK: Record<string, number> = { admin: 3, moderator: 2, editor: 1, user: 0 };
/* команда на головній (0064): хто в ній, підпис і порядок; null — таблиці ще немає (міграцію не застосовано) */
export type Team = Record<string, { title: string; sort: number }>;
export const roleTone = (r: string) => (r === 'admin' ? 'warn' : r === 'user' ? '' : 'good');
export const ago = (s: string | null) => {
  if (!s) return '';
  const m = Math.floor((Date.now() - new Date(s).getTime()) / 60_000);
  return m < 1 ? 'щойно' : m < 60 ? `${m} хв тому` : m < 1440 ? `${Math.floor(m / 60)} год тому` : m < 60 * 24 * 30 ? `${Math.floor(m / 1440)} дн тому` : day(s);
};

export default function AdminAccounts() {
  const { session } = useAuth();
  const [params] = useSearchParams();
  const [rows, setRows] = useState<Account[] | null>(null);
  const [partial, setPartial] = useState(false);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const [role, setRole] = useState('all');
  const [inApp, setInApp] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      setErr('');
      const all: Account[] = [];
      for (let p = 0; p < MAX_PAGES; p++) {
        const { data, error } = await supabase!.rpc('admin_accounts', { q: '', p_offset: p * PAGE, p_limit: PAGE });
        if (!live) return;
        if (error) { setErr(adminError(error)); return; }
        const got = (data || []) as Account[];
        all.push(...got);
        const total = Number(got[0]?.total ?? all.length);
        if (got.length < PAGE || all.length >= total) { setPartial(false); break; }
        if (p === MAX_PAGES - 1) setPartial(true);
      }
      setRows(all);
    })();
    return () => { live = false; };
  }, [tick]);

  const shown = useMemo(() => (rows ?? []).filter(a => (role === 'all' || a.role === role)
    && (!inApp || (!!a.last_seen && Date.now() - new Date(a.last_seen).getTime() < 7 * DAY))), [rows, role, inApp]);
  const me = session?.user.id;
  const cols: Col<Account>[] = [
    { key: 'who', label: 'Гравець', sort: (a, b) => (a.nick || a.name).localeCompare(b.nick || b.name, 'uk'), render: a => (
      <Link className="ax-who" to={'?tab=player&id=' + a.id}>
        {a.avatar_url ? <img src={a.avatar_url} alt="" width={32} height={32} loading="lazy" /> : <span className="ax-ava" aria-hidden="true">{((a.nick || a.name)[0] || '?').toUpperCase()}</span>}
        <span><b>{a.nick || a.name || 'без ніку'}{a.id === me && <span className="muted"> (ти)</span>}</b><small className="muted">{a.nick ? 'Discord: ' + (a.name || '—') : 'ніку в Q-Hub ще немає'}</small></span>
      </Link>) },
    { key: 'role', label: 'Роль', sort: (a, b) => (RANK[a.role] ?? 0) - (RANK[b.role] ?? 0), render: a => <span className={'ax-badge ' + roleTone(a.role)}>{ROLE_NAMES[a.role] || a.role}</span> },
    { key: 'chars', label: 'Персонажі', num: true, hide: 'phone', sort: (a, b) => a.characters.length - b.characters.length,
      render: a => a.characters.length ? <span title={a.characters.map(c => c.name).join(', ')}>{a.characters.length}</span> : <span className="muted">—</span> },
    { key: 'app', label: 'У програмі', hide: 'phone', sort: (a, b) => (a.last_seen ? Date.parse(a.last_seen) : 0) - (b.last_seen ? Date.parse(b.last_seen) : 0),
      render: a => a.last_seen ? <span>{ago(a.last_seen)}<small className="muted"> {a.version ? 'v' + a.version : 'стара версія'}</small></span> : <span className="muted">ще не був</span> },
    { key: 'since', label: 'На сайті з', num: true, hide: 'phone', sort: (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at), render: a => day(a.created_at) },
  ];
  const n = (r: string) => (rows ?? []).filter(a => a.role === r).length;

  return (
    <AdminSection title="Гравці й ролі" error={err} onRetry={() => setTick(t => t + 1)} loading={!rows && !err}
      actions={rows && <span className="pill">Усього акаунтів: {rows.length}{partial ? '+' : ''}</span>}
      hint="Усі, хто входив на сайт через Discord. Натисни рядок — відкриється профіль гравця з роллю, внесками й сповіщенням.">
      {rows && (
        <DataTable label="Гравці" rows={shown} cols={cols} rowKey={a => a.id} rowLink={a => '?tab=player&id=' + a.id}
          text={a => [a.nick, a.name, ...a.characters.map(c => c.name + ' ' + (c.static_id ?? ''))].join(' ')}
          placeholder="Нік, Discord, персонаж чи статік" initialQuery={params.get('q') ?? ''} sort={{ key: 'since', dir: 'desc' }}
          empty={role !== 'all' || inApp ? 'За цими фільтрами нікого.' : 'Акаунтів ще немає.'}
          filters={<>
            <label className="ax-dt-f">Роль
              <select value={role} onChange={e => setRole(e.target.value)}>
                <option value="all">усі ({rows.length})</option>
                {ROLES.map(r => <option key={r} value={r}>{ROLE_NAMES[r]} ({n(r)})</option>)}
              </select>
            </label>
            <label className="mcheck ax-dt-c"><input type="checkbox" checked={inApp} onChange={e => setInApp(e.target.checked)} /> У програмі за 7 днів</label>
          </>} />)}
      {partial && <p className="muted">Показано перші {PAGE * MAX_PAGES} акаунтів — решту знайдеш пошуком у профілі через «Перейти…».</p>}
    </AdminSection>
  );
}

/* роль гравця: вибір і підтвердження; база не дасть зняти свою admin і останнього admin */
export function RoleForm({ a, onRole }: { a: Pick<Account, 'id' | 'nick' | 'name' | 'role'>; onRole: (role: string) => void }) {
  const [role, setRole] = useState(a.role);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setRole(a.role); }, [a.role]);
  const who = a.nick || a.name;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (role === a.role) return;
    if (!window.confirm(`Видати ${who} роль «${ROLE_NAMES[role]}»?`)) return;
    setBusy(true); setMsg('');
    const { error } = await supabase!.rpc('admin_set_role', { p_user: a.id, p_role: role });
    setBusy(false);
    if (error) { setMsg(adminError(error)); setRole(a.role); return; }
    setMsg('Роль змінено.'); onRole(role);
  }
  return (
    <form className="adm-form-row" onSubmit={save}>
      <label className="fld">Роль
        <select value={role} onChange={e => setRole(e.target.value)} disabled={busy}>
          {ROLES.map(r => <option key={r} value={r}>{ROLE_NAMES[r]}</option>)}
        </select>
      </label>
      <button className="btn acc sm" disabled={busy || role === a.role}>Видати роль</button>
      {msg && <p className={msg === 'Роль змінено.' ? 'muted' : 'err'} role="status">{msg}</p>}
    </form>
  );
}

/* «Команда Q-Hub» на головній (0064): у команді чи ні, підпис ролі, порядок. Персонажів людина відкриває сама */
export function TeamForm({ id, nick, cur, onSaved }: { id: string; nick: string | null; cur: { title: string; sort: number } | null; onSaved: (t: { title: string; sort: number } | null) => void }) {
  const [on, setOn] = useState(!!cur);
  const [title, setTitle] = useState(cur?.title ?? '');
  const [sort, setSort] = useState(String(cur?.sort ?? 100));
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const n = Number(sort);
  const dirty = on !== !!cur || (on && (title.trim() !== (cur?.title ?? '') || n !== (cur?.sort ?? 100)));
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg('');
    if (on && !(Number.isInteger(n) && n >= 0 && n <= 1000)) { setMsg('Порядок — ціле число від 0 до 1000 (менше — вище).'); return; }
    setBusy(true);
    const t = { title: title.trim(), sort: n };
    const { error } = on ? await supabase!.from('team_members').upsert({ user_id: id, ...t }) : await supabase!.from('team_members').delete().eq('user_id', id);
    setBusy(false);
    if (error) { setMsg(adminError(error)); return; }
    onSaved(on ? t : null); setMsg('Збережено.');
  }
  return (
    <form className="adm-team" onSubmit={save}>
      <label className="mcheck"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} disabled={busy} /> У команді на головній</label>
      {on && <div className="adm-form-row">
        <label className="fld">Підпис<input value={title} onChange={e => setTitle(e.target.value)} maxLength={40} placeholder="Модератор мапи" disabled={busy} /></label>
        <label className="fld">Порядок<input value={sort} onChange={e => setSort(e.target.value)} inputMode="numeric" disabled={busy} /></label>
      </div>}
      {on && !nick && <p className="muted">Без ніку в Q-Hub людини в блоці не видно — нік ставиться в програмі чи в кабінеті.</p>}
      <button className="btn sm" disabled={busy || !dirty}>Зберегти команду</button>
      {msg && <p className={msg === 'Збережено.' ? 'muted' : 'err'} role="status">{msg}</p>}
    </form>
  );
}
