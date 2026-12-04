import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import NotFound from './NotFound';
import RulesAdmin from './RulesAdmin';
import AdminShell, { type AdminNavGroup } from '../components/admin/AdminShell';
import AdminOverview, { type AdminCounts } from '../components/admin/AdminOverview';
import AdminQueues from '../components/admin/AdminQueues';
import AdminAccounts from '../components/admin/AdminAccounts';
import WikiAuthors from '../components/admin/WikiAuthors';
import AdminAppState from '../components/admin/AdminAppState';
import AdminShots from '../components/admin/AdminShots';
import AdminLinks from '../components/admin/AdminLinks';
import AdminDiscordBot from '../components/admin/AdminDiscordBot';
import AdminNews from '../components/admin/AdminNews';
import AdminWiki from '../components/admin/AdminWiki';
import AdminStats from '../components/admin/AdminStats';
import AdminNotifications from '../components/admin/AdminNotifications';
import AdminGlossary from '../components/admin/AdminGlossary';
import AdminCalendar from '../components/admin/AdminCalendar';
import AdminPrices from '../components/admin/AdminPrices';
import AdminPlayer from '../components/admin/AdminPlayer';
import PanelHome from '../components/panel/PanelHome';
import ReviewQueue from '../components/panel/ReviewQueue';
import MyDecisions from '../components/panel/MyDecisions';
import { Bans, Hidden } from '../components/panel/HiddenAndBans';
import './admin.css';

/* Робоче місце команди (редизайн 2026-11-15; оболонка за схемою TailAdmin у стилі Q-Hub — 2026-12, рішення власника):
   - /admin — «Адмінка» (лише admin): усе, зокрема розбір довідника й джерела правил, в одній оболонці;
   - /panel — «Модерація» (модератор) чи «Мої інструменти» (редактор): та сама оболонка, лише їхні розділи.
   Вкладка — у ?tab=, тож посилання й «Назад» працюють. Це лише показ: кожне читання й дію перевіряє база (конституція II) */
type Tab = 'overview' | 'review' | 'decisions' | 'hidden' | 'glossary' | 'queues' | 'news' | 'calendar' | 'prices' | 'accounts' | 'player' | 'stats' | 'notices' | 'app' | 'shots' | 'discord' | 'links' | 'rules';
/* глосарій RP-термінів (specs/093) — у модерації: правлять admin і moderator (конституція 1.4.0). words — інші слова для «Перейти…» */
const MODERATION: AdminNavGroup = { title: 'Модерація', items: [
  { key: 'review', label: 'Розбір пропозицій', icon: 'tag', words: 'довідник пропозиції роботи транспорт' },
  { key: 'decisions', label: 'Мої рішення', icon: 'check' },
  { key: 'hidden', label: 'Прибрані й заборони', icon: 'eyeoff', words: 'бан заборона' },
  { key: 'glossary', label: 'Глосарій', icon: 'book', words: 'терміни словник' },
] };
const OVERVIEW: AdminNavGroup = { title: '', items: [{ key: 'overview', label: 'Огляд', icon: 'home', words: 'головна дашборд' }] };
/* календар івентів (2026-12) — і в модерації: івенти й промокоди правлять admin, редактори й модератори */
const CALENDAR = { key: 'calendar', label: 'Календар івентів', icon: 'cal', words: 'івенти промокоди батл пас розклад' };
const ADMIN_GROUPS: AdminNavGroup[] = [
  OVERVIEW,
  MODERATION,
  { title: 'Щодня', items: [
    { key: 'queues', label: 'Черги програми', icon: 'layers', words: 'невідомі товари ліміти ціни підтвердження' },
    { key: 'news', label: 'Новини', icon: 'edit', words: 'discord чернетки' },
    CALENDAR,
    { key: 'prices', label: 'Ціни скупників', icon: 'buyer', words: 'скупник товари застарілі таблиця' },
  ] },
  { title: 'Люди', items: [
    { key: 'accounts', label: 'Гравці й ролі', icon: 'user', words: 'акаунти модератори редактори' },
    { key: 'stats', label: 'Статистика активності', icon: 'chart', words: 'топ конкурс рейтинг' },
    { key: 'notices', label: 'Сповіщення гравцям', icon: 'bell' },
  ] },
  { title: 'Система', items: [
    { key: 'app', label: 'Програма', icon: 'download', words: 'версії онлайн' },
    { key: 'rules', label: 'Правила сервера', icon: 'book', words: 'форум закони джерела' },
    { key: 'shots', label: 'Навчальні знімки', icon: 'camera', words: 'скриншоти розпізнавання' },
    { key: 'discord', label: 'Discord-бот', icon: 'bolt', words: 'бот канали' },
    { key: 'links', label: 'Налаштування', icon: 'gear', words: 'посилання промокод' },
  ] },
];
/* старі адреси: ?tab=wiki (колишній «Довідник») і /panel/rozbir… ведуть у відповідні вкладки */
const ALIAS: Record<string, Tab> = { wiki: 'review', rozbir: 'review', rishennia: 'decisions', prybrani: 'hidden', pravyla: 'rules' };

export default function Admin({ mode = 'admin' }: { mode?: 'admin' | 'team' }) {
  const { ready, role } = useAuth();
  const [params] = useSearchParams();
  const isAdmin = role === 'admin';
  const canReview = role === 'admin' || role === 'moderator';
  const groups: AdminNavGroup[] = mode === 'admin' ? ADMIN_GROUPS : [OVERVIEW, ...(canReview ? [MODERATION] : []), { title: 'Інструменти', items: [CALENDAR] }];
  const raw = params.get('tab') || '';
  const want = (ALIAS[raw] || raw) as Tab;
  /* профіль гравця — без пункту в меню, з таблиці «Гравці й ролі» (?tab=player&id=…) */
  const playerId = params.get('id') || '';
  const tab = (mode === 'admin' && want === 'player' && playerId ? 'player' : groups.flatMap(g => g.items).find(i => i.key === want)?.key || 'overview') as Tab;

  const [counts, setCounts] = useState<AdminCounts | null>(null);
  const [tick, setTick] = useState(0);   // «Оновити» на огляді — і лічильники, і графіки
  const [wikiWaiting, setWikiWaiting] = useState<number | null>(null);
  const loadCounts = () => {
    if (!supabase) return;
    const wiki = supabase.from('wiki_proposals').select('id', { count: 'exact', head: true }).in('status', ['pending', 'conflict']);
    if (!isAdmin) { if (canReview) wiki.then(w => setWikiWaiting(w.count ?? 0)); return; }
    Promise.all([
      supabase.rpc('admin_queue_counts'), wiki,
      supabase.from('news_drafts').select('id', { count: 'exact', head: true }).eq('status', 'draft'),
    ]).then(([q, w, n]) => {
      const qc = (q.data ?? {}) as Record<string, number>;
      setWikiWaiting(w.count ?? 0);
      setCounts({
        unknown: Number(qc.unknown || 0), limits: Number(qc.limits || 0), pending: Number(qc.pending || 0), drafts: Number(qc.drafts || 0),
        wiki: w.count ?? 0, news: n.count ?? 0, queuesOk: !q.error,
      });
    });
  };
  useEffect(() => { if (ready) loadCounts(); }, [ready, role, mode]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return null;
  /* модератор чи редактор на /admin — у свою «Модерацію», на ту саму вкладку */
  if (mode === 'admin' && !isAdmin && (role === 'moderator' || role === 'editor')) return <Navigate to={'/panel' + (want ? '?tab=' + want : '')} replace />;
  if (mode === 'admin' ? !isAdmin : !(canReview || role === 'editor')) return <NotFound />;

  const badge = (k: string) => k === 'review' ? wikiWaiting ?? 0
    : !counts ? 0 : k === 'queues' ? counts.unknown + counts.limits + counts.pending + counts.drafts : k === 'news' ? counts.news : 0;
  const area = mode === 'admin' ? 'Адмінка' : canReview ? 'Модерація' : 'Мої інструменти';
  const hint = tab !== 'overview' ? undefined
    : mode === 'admin' ? 'Що чекає на тебе зараз і як живе сайт за останні тижні.'
      : canReview ? 'Розбір пропозицій від гравців і твої інструменти.' : 'Твої інструменти на сайті в одному місці.';

  const views: Record<Tab, ReactNode> = {
    overview: mode === 'admin' ? <><AdminOverview counts={counts} tick={tick} /><PanelHome canReview={false} /></> : <PanelHome canReview={canReview} />,
    review: <ReviewQueue inUrl onBanned={loadCounts} />,
    decisions: <MyDecisions />,
    hidden: <><Hidden /><Bans /></>,
    glossary: <AdminGlossary />,
    queues: <AdminQueues onChange={loadCounts} />,
    news: <AdminNews />,
    calendar: <AdminCalendar />,
    prices: <AdminPrices />,
    accounts: <><AdminAccounts /><WikiAuthors /></>,
    player: <AdminPlayer key={playerId} id={playerId} />,
    stats: <AdminStats />,
    notices: <AdminNotifications />,
    app: <AdminAppState />,
    rules: <RulesAdmin embedded />,
    shots: <AdminShots />,
    discord: <AdminDiscordBot />,
    links: <><AdminLinks /><AdminWiki /></>,
  };

  return (
    <AdminShell base={mode === 'admin' ? '/admin' : '/panel'} area={area} groups={groups} tab={tab} badge={badge} hint={hint}
      sub={tab === 'player' ? { label: 'Профіль гравця', of: 'accounts' } : undefined}
      actions={tab === 'overview' && mode === 'admin' ? <button type="button" className="btn ghost sm" onClick={() => { loadCounts(); setTick(t => t + 1); }}>Оновити</button> : undefined}>
      <div className="ax-view">{views[tab]}</div>
    </AdminShell>
  );
}
