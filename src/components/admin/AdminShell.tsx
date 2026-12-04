import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../Icon';
import ThemeToggle from '../ThemeToggle';
import NotificationBell from '../NotificationBell';
import { useAuth } from '../../lib/auth';
import { AdminPage } from './adminPage';

/* Оболонка адмінки й модерації (2026-12, схема TailAdmin у стилі Q-Hub — рішення власника): бокове меню з групами
   (на ПК згортається до іконок, на телефоні — висувна шухляда), верхня панель з «Перейти…» (Ctrl+K або /), темою,
   сповіщеннями й меню профілю; над вмістом — шлях і назва розділу. Розділ — у ?tab=, тож посилання, нова вкладка й «Назад»
   працюють. Це лише показ: кожне читання й дію перевіряє база (конституція II). Стилі — src/pages/admin.css */

export type AdminNavItem = { key: string; label: string; icon: string; words?: string };
export type AdminNavGroup = { title: string; items: AdminNavItem[] };
type Entry = { label: string; where?: string; icon: string; to: string; words?: string };

const NARROW = 'qhub-adm-narrow';
const ROLE: Record<string, string> = { admin: 'Адміністратор', moderator: 'Модератор', editor: 'Редактор' };
const wide = () => matchMedia('(min-width: 1024px)').matches;
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export default function AdminShell({ base, area, groups, tab, sub, badge, hint, actions, children }: {
  base: '/admin' | '/panel'; area: string; groups: AdminNavGroup[]; tab: string; badge: (k: string) => number;
  /* сторінка без пункту в меню (профіль гравця): своя назва, а в меню й шляху — розділ, з якого вона відкрита */
  sub?: { label: string; of: string };
  hint?: string; actions?: ReactNode; children: ReactNode;
}) {
  const { role } = useAuth();
  const { pathname, search } = useLocation();
  const href = (k: string) => k === 'overview' ? base : `${base}?tab=${k}`;
  const active = sub?.of ?? tab;
  const group = groups.find(g => g.items.some(i => i.key === active));
  const item = group?.items.find(i => i.key === active);
  const title = sub?.label ?? item?.label ?? 'Огляд';

  /* ПК: меню широке чи лише іконки — запам'ятовується; телефон: шухляда відкрита чи ні */
  const [narrow, setNarrow] = useState(() => { try { return localStorage.getItem(NARROW) === '1'; } catch { return false; } });
  const toggleNarrow = () => setNarrow(n => { try { localStorage.setItem(NARROW, n ? '0' : '1'); } catch { /* приватний режим */ } return !n; });
  const [drawer, setDrawer] = useState(false);
  const [jump, setJump] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const side = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => { setDrawer(false); }, [pathname, search]);
  /* шухляда: фокус — у меню, Esc закриває, сторінка під нею не гортається; закрилась — фокус назад на кнопку */
  useEffect(() => {
    if (!drawer) {
      if (wasOpen.current) { wasOpen.current = false; menuBtn.current?.focus(); }
      return;
    }
    wasOpen.current = true;
    side.current?.querySelector<HTMLElement>('.ax-link.on, .ax-link')?.focus();
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false); };
    const html = document.documentElement, before = html.style.overflow;
    html.style.overflow = 'hidden';
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); html.style.overflow = before; };
  }, [drawer]);
  /* Ctrl+K (⌘K) чи «/» поза полем вводу — «Перейти…» */
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target))) {
        e.preventDefault(); setJump(true);
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  const entries = useMemo<Entry[]>(() => [
    ...groups.flatMap(g => g.items.map(i => ({ label: i.label, where: g.title || area, icon: i.icon, to: href(i.key), words: i.words }))),
    ...(role === 'admin' || role === 'moderator' ? [{ label: 'Чернетки міток на мапі', where: 'Мапа', icon: 'map', to: '/mapa?tools=drafts', words: 'мітки помічники' }] : []),
    ...(base === '/admin' ? [{ label: 'Як бачать модератори', where: 'Модерація', icon: 'eye', to: '/panel' }] : role === 'admin' ? [{ label: 'До адмінки', where: 'Адмінка', icon: 'shield', to: '/admin' }] : []),
    { label: 'Мій кабінет', where: 'Сайт', icon: 'user', to: '/kabinet' },
    { label: 'Головна сайту', where: 'Сайт', icon: 'home', to: '/' },
  ], [groups, area, base, role]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={'ax' + (narrow ? ' narrow' : '')}>
      <a className="skip" href="#ax-main">До вмісту розділу</a>
      <aside id="ax-side" ref={side} className={'ax-side' + (drawer ? ' open' : '')} aria-label={'Розділи: ' + area}>
        <div className="ax-side-h">
          <Link to={base} className="ax-brand" title={narrow ? area : undefined}>
            <img className="logo" src="/brand/q-hub-logo.svg?v=2" alt="" width={32} height={32} />
            <span className="ax-l"><b>Q-Hub</b><small>{area}</small></span>
          </Link>
          <button type="button" className="ax-ib ax-close" aria-label="Закрити меню" onClick={() => setDrawer(false)}><Icon name="x" size={20} /></button>
        </div>
        <nav className="ax-nav" aria-label={area}>
          {groups.map((g, gi) => (
            <div key={g.title || 'top'} className="ax-group">
              {g.title && <p className="ax-group-t" id={'ax-g' + gi}>{g.title}</p>}
              <ul aria-labelledby={g.title ? 'ax-g' + gi : undefined}>
                {g.items.map(i => {
                  const n = badge(i.key), on = active === i.key;
                  return (
                    <li key={i.key}>
                      <Link to={href(i.key)} className={'ax-link' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} title={narrow ? i.label : undefined}>
                        <Icon name={i.icon} size={18} />
                        <span className="ax-l">{i.label}</span>
                        {n > 0 && <span className="ax-n">{n > 99 ? '99+' : n}<span className="vh"> чекають</span></span>}
                      </Link>
                    </li>);
                })}
              </ul>
            </div>))}
        </nav>
      </aside>
      {drawer && <button type="button" className="ax-scrim" aria-label="Закрити меню" tabIndex={-1} onClick={() => setDrawer(false)} />}

      <div className="ax-body" inert={drawer || undefined}>
        <header className="ax-top">
          <button ref={menuBtn} type="button" className="ax-ib ax-menu-m" aria-label="Меню розділів" aria-expanded={drawer} aria-controls="ax-side" onClick={() => setDrawer(true)}><Icon name="menu" size={20} /></button>
          <button type="button" className="ax-ib ax-menu-d" aria-label={narrow ? 'Розгорнути меню' : 'Згорнути меню'} aria-expanded={!narrow} aria-controls="ax-side" onClick={() => (wide() ? toggleNarrow() : setDrawer(true))}><Icon name="side" size={20} /></button>
          <Link to={base} className="ax-brand-m"><img className="logo" src="/brand/q-hub-logo.svg?v=2" alt="" width={28} height={28} /><b>{area}</b></Link>
          <button type="button" className="ax-find" aria-haspopup="dialog" aria-label="Перейти до розділу чи гравця (Ctrl+K)" onClick={() => setJump(true)}>
            <Icon name="search" size={18} /><span className="ax-find-t">Перейти до розділу чи гравця</span><kbd>Ctrl K</kbd>
          </button>
          <div className="ax-top-r">
            <ThemeToggle />
            <NotificationBell />
            <Me base={base} />
          </div>
        </header>

        <main id="ax-main" className="ax-main" tabIndex={-1}>
          <div className="ax-page">
            <div className="ax-page-t">
              <nav className="ax-crumbs" aria-label="Шлях">
                <ol>
                  <li>{active === 'overview' && !sub ? area : <Link to={base}>{area}</Link>}</li>
                  {group?.title && <li>{group.title}</li>}
                  {sub && item && <li><Link to={href(item.key)}>{item.label}</Link></li>}
                  {(sub || active !== 'overview') && <li aria-current="page">{title}</li>}
                </ol>
              </nav>
              <h1>{title}</h1>
              {hint && <p className="muted">{hint}</p>}
            </div>
            {actions && <div className="ax-page-act">{actions}</div>}
          </div>
          <AdminPage.Provider value={title}>{children}</AdminPage.Provider>
        </main>
      </div>
      <Jump open={jump} onClose={() => setJump(false)} entries={entries} base={base} canFind={role === 'admin'} />
    </div>
  );
}

/* меню профілю: хто ти й куди далі; закривається кліком поза ним і Esc */
function Me({ base }: { base: string }) {
  const { name, avatar, role, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const who = name || 'Профіль';
  return (
    <div className="ax-me" ref={box}>
      <button ref={btn} type="button" className="ax-me-btn" aria-expanded={open} aria-controls="ax-me-pop" onClick={() => setOpen(o => !o)}>
        {avatar ? <img src={avatar} alt="" width={32} height={32} /> : <span className="ax-ava" aria-hidden="true">{who[0].toUpperCase()}</span>}
        <span className="ax-me-name">{who}</span>
        <Icon name="chev" size={16} />
      </button>
      {open && (
        <div id="ax-me-pop" className="ax-pop">
          <p className="ax-pop-h"><b>{who}</b><small className="muted">{ROLE[role] ?? 'Гравець'}</small></p>
          <ul>
            <li><Link to="/kabinet" onClick={() => setOpen(false)}><Icon name="user" size={18} />Мій кабінет</Link></li>
            {base === '/admin'
              ? <li><Link to="/panel" onClick={() => setOpen(false)}><Icon name="eye" size={18} />Як бачать модератори</Link></li>
              : role === 'admin' && <li><Link to="/admin" onClick={() => setOpen(false)}><Icon name="shield" size={18} />До адмінки</Link></li>}
            <li><Link to="/" onClick={() => setOpen(false)}><Icon name="home" size={18} />На сайт</Link></li>
            <li><button type="button" onClick={async () => { setOpen(false); await signOut(); navigate('/'); }}><Icon name="logout" size={18} />Вийти</button></li>
          </ul>
        </div>)}
    </div>
  );
}

/* «Перейти…» (як ⌘K у TailAdmin, GitHub, Linear): розділи, кілька дій і пошук гравця за ніком (лише адмін).
   Вікно — <dialog>: фокус усередині, Esc і клік поза ним закривають */
function Jump({ open, onClose, entries, base, canFind }: { open: boolean; onClose: () => void; entries: Entry[]; base: string; canFind: boolean }) {
  const dlg = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !d.open) { setQ(''); setAt(0); d.showModal(); input.current?.focus(); }
    if (!open && d.open) d.close();
  }, [open]);
  const t = q.trim().toLowerCase();
  const list: Entry[] = [
    ...(canFind && t.length >= 2 ? [{ label: `Знайти гравця «${q.trim()}»`, where: 'Гравці й ролі', icon: 'user', to: `${base}?tab=accounts&q=${encodeURIComponent(q.trim())}` }] : []),
    ...entries.filter(e => !t || (e.label + ' ' + (e.where ?? '') + ' ' + (e.words ?? '')).toLowerCase().includes(t)),
  ];
  const pick = Math.min(at, Math.max(0, list.length - 1));
  const go = (e: Entry) => { onClose(); navigate(e.to); };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((pick + 1) % Math.max(1, list.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((pick - 1 + list.length) % Math.max(1, list.length)); }
    else if (e.key === 'Enter' && list[pick]) { e.preventDefault(); go(list[pick]); }
  };
  return (
    <dialog ref={dlg} className="ax-jump" aria-label="Перейти" onClose={onClose} onClick={e => { if (e.target === dlg.current) onClose(); }}>
      <div className="ax-jump-in">
        <label className="ax-jump-q">
          <Icon name="search" size={20} />
          <span className="vh">Розділ, дія чи нік гравця</span>
          <input ref={input} value={q} onChange={e => { setQ(e.target.value); setAt(0); }} onKeyDown={key} placeholder={canFind ? 'Розділ, дія чи нік гравця' : 'Розділ чи дія'}
            role="combobox" aria-expanded="true" aria-controls="ax-jump-list" aria-autocomplete="list" aria-activedescendant={list.length ? 'ax-j' + pick : undefined} autoComplete="off" spellCheck={false} />
          <kbd>Esc</kbd>
        </label>
        <ul id="ax-jump-list" role="listbox" aria-label="Куди перейти">
          {list.map((e, i) => (
            <li key={e.to + e.label} id={'ax-j' + i} role="option" aria-selected={i === pick} className={i === pick ? 'on' : undefined}
              onMouseMove={() => setAt(i)} onClick={() => go(e)}>
              <Icon name={e.icon} size={18} /><span>{e.label}</span>{e.where && <small>{e.where}</small>}
            </li>))}
        </ul>
        {!list.length && <p className="ax-jump-none">Нічого не знайшлось — спробуй інше слово.</p>}
        <p className="ax-jump-keys" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> вибрати</span><span><kbd>Enter</kbd> відкрити</span><span><kbd>Esc</kbd> закрити</span></p>
      </div>
    </dialog>
  );
}
