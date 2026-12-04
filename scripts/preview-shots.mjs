// Знімки сторінок нової збірки (SHOT_BASE — запущена тут же vite preview) і, за позначкою [old], живого сайту —
// телефон і ПК, шматками по екрану. Запускає .github/workflows/preview.yml. Позначки — у повідомленні коміту (COMMIT_MSG).
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const msg = process.env.COMMIT_MSG || '';
const OUT = 'shots';
mkdirSync(OUT, { recursive: true });
const BASE = { new: process.env.SHOT_BASE || 'http://localhost:4173', old: 'https://q-hub.fun' };
const targets = msg.includes('[old]') ? ['old', 'new'] : ['new'];
const themes = msg.includes('[light]') ? ['dark', 'light'] : ['dark'];
const ALL = ['/', '/tsiny', '/wiki/roboty', '/wiki/transport', '/wiki/iventy', '/wiki/gaidy', '/wiki/glosariy',
  '/mapa', '/mapa/v-gru', '/programa', '/programa/instruktsiya', '/kabinet', '/nema-takoi-storinky'];
const only = msg.match(/\[routes:([^\]]+)\]/);
const routes = only ? only[1].split(',').map(s => s.trim()).filter(Boolean) : ALL;
/* телефон — 390 px, щільність 2 (видно дрібний текст); ПК — 1440 px */
const VIEWS = {
  m: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, chunk: 1100, cap: 7700 },
  d: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, chunk: 1000, cap: 6000 }
};
const slug = r => (r === '/' ? 'home' : r.slice(1).replace(/[^a-zA-Z0-9_-]+/g, '_'));

/* [admin] — ще й вигляд адміна (сторінки з кнопками адміна): підроблена сесія в localStorage, роль admin — з перехопленого
   запиту profiles, решта запитів до бази йде з публічним ключем. Нічого не змінює — лише показує розмітку адміна */
const asAdmin = msg.includes('[admin]');
const env = Object.fromEntries(readFileSync('.env.production', 'utf8').split('\n').filter(l => /^\w+=/.test(l)).map(l => l.trim().split(/=(.*)/s).slice(0, 2)));
const SB = env.VITE_SUPABASE_URL, ANON = env.VITE_SUPABASE_ANON_KEY;
async function fakeAdmin(ctx) {
  const ref = new URL(SB).hostname.split('.')[0], now = Math.floor(Date.now() / 1000), uid = '00000000-0000-4000-8000-000000000001';
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: 'preview@q-hub.fun', app_metadata: { provider: 'discord' },
    user_metadata: { full_name: 'Превʼю', name: 'Превʼю', custom_claims: { global_name: 'Превʼю' } }, created_at: new Date().toISOString() };
  const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, role: 'authenticated', aud: 'authenticated', exp: now + 7200 })}.x`,
    token_type: 'bearer', expires_in: 7200, expires_at: now + 7200, refresh_token: 'preview', user };
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch { /* */ } }, [`sb-${ref}-auth-token`, JSON.stringify(session)]);
  await ctx.route(`${SB}/auth/v1/**`, r => r.fulfill({ json: r.request().url().includes('/user') ? user : session }));
  await ctx.route('https://api.github.com/repos/0Dmitriy0/Q-Hub.fun/releases/tags/desktop-latest', r => r.fulfill({ json: { assets: [{ name: 'Q-Hub-Setup-0.6.3.exe' }] } }));
  await ctx.route(`${SB}/rest/v1/**`, r => {
    const req = r.request(), url = req.url(), m = req.method();
    let body = null; try { body = req.postDataJSON(); } catch { /* не JSON */ }
    const fx = ADMIN_FIXTURES(url, m, body);
    if (fx) return r.fulfill(fx);
    if (m === 'GET' && /\/rest\/v1\/profiles\?/.test(url) && /select=role/.test(url)) {
      const row = { role: 'admin', nick: 'Превʼю', nick_changed_at: null };
      return r.fulfill({ json: /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? row : [row] });
    }
    return r.continue({ headers: { ...req.headers(), authorization: `Bearer ${ANON}` } });
  });
}
/* дані адмінки для знімків — вигадані, лише щоб побачити розкладку з числами (графік, показники, таблиця).
   Детерміновані: ті самі числа щоразу, тож знімки можна порівнювати */
const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' };
const count = n => ({ status: 200, headers: { ...CORS, 'content-range': `*/${n}`, 'content-type': 'application/json' }, body: '' });
const json = o => ({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(o) });
function fakeEvents() {
  const out = [], cats = ['prices', 'prices', 'prices', 'prices', 'marks', 'prices', 'marks', 'guides'], DAY = 864e5;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let d = 29; d >= 0; d--) {
    const weekend = new Date(Date.now() - d * DAY).getDay() % 6 === 0;
    const n = Math.round((weekend ? 34 : 18) * (0.55 + rnd()) * (d < 7 ? 1.25 : 1));
    for (let i = 0; i < n; i++) out.push({ category: cats[Math.floor(rnd() * cats.length)], created_at: new Date(Date.now() - d * DAY - rnd() * DAY * 0.9).toISOString(), status: rnd() < 0.12 ? 'pending' : 'counted' });
  }
  return out.sort((a, b) => a.created_at.localeCompare(b.created_at));
}
/* день поточного місяця за Києвом (n > днів у місяці — переходить у наступний) як 'РРРР-ММ-ДД' */
function monthDay(n) {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Kyiv' }));
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), n)).toISOString().slice(0, 10);
}
const NICKS = ['D_VYRX', 'Roksa_Core', 'Lera_Sun', 'Max_Brovko', 'Taras_Hutsul', 'Ira_Vova', 'Oleh_Night', 'Nastia_Q'];
/* 137 вигаданих акаунтів — щоб у таблиці гравців були сторінки, фільтри й сортування; id детерміновані (профіль: …0101) */
const FIRST = ['Dmytro', 'Roksa', 'Lera', 'Max', 'Taras', 'Ira', 'Oleh', 'Nastia', 'Bohdan', 'Sofia', 'Andrii', 'Yulia', 'Vlad', 'Kira', 'Petro', 'Mila'];
const LAST = ['Core', 'Sun', 'Brovko', 'Hutsul', 'Night', 'Kvit', 'Lys', 'Dub', 'Frost', 'Volk'];
const ACCOUNTS = (() => {
  const DAY = 864e5, out = [];
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 137; i++) {
    const nick = i === 0 ? 'D_VYRX' : `${FIRST[i % FIRST.length]}_${LAST[Math.floor(i / FIRST.length) % LAST.length]}`;
    const role = i === 0 ? 'admin' : i < 3 ? 'moderator' : i < 6 ? 'editor' : 'user';
    const chars = Array.from({ length: Math.floor(rnd() * 3.4) }, (_, k) => ({ name: `${FIRST[(i + k * 3) % FIRST.length]}_${LAST[(i + k) % LAST.length]}`, static_id: rnd() < .8 ? 100000 + Math.floor(rnd() * 90000) : null }));
    out.push({ id: `00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`, nick: rnd() < .93 ? nick : null, name: nick.toLowerCase().replace('_', '.'), avatar_url: null, role,
      created_at: new Date(Date.now() - (i * 0.43 + rnd()) * DAY).toISOString(),
      last_seen: rnd() < .45 ? new Date(Date.now() - rnd() * 9 * DAY).toISOString() : null, version: rnd() < .8 ? '0.6.3' : '0.6.2', characters: chars });
  }
  return out;
})();
function ADMIN_FIXTURES(url, m, body) {
  const path = url.replace(/^.*\/rest\/v1\//, '');
  const u = decodeURIComponent(url);
  if (m === 'POST' && path.startsWith('rpc/admin_accounts')) {
    const q = String(body?.q || '').toLowerCase(), off = Number(body?.p_offset || 0), lim = Number(body?.p_limit || 50);
    const all = ACCOUNTS.filter(a => !q || (a.nick || '').toLowerCase().includes(q) || a.name.includes(q));
    return json(all.slice(off, off + lim).map(a => ({ ...a, total: all.length })));
  }
  const byId = /[?&]id=eq\.([0-9a-f-]+)/.exec(u)?.[1];
  if (m === 'GET' && path.startsWith('profiles') && byId && !/select=role/.test(u)) {
    const a = ACCOUNTS.find(x => x.id === byId);
    return json(a ? [{ id: a.id, nick: a.nick, name: a.name, avatar_url: null, role: a.role, created_at: a.created_at }] : []);
  }
  if (m === 'POST' && path.startsWith('rpc/activity_user_events')) {
    const titles = { prices: ['Кавун — 1 013 $', 'Гриби лисички — 412 $', 'Риба окунь — 96 $'], marks: ['Мітка «Скупник риби»', 'Мітка «Гриби біля озера»'], guides: ['Гайд «Як почати рибалити»'] };
    return json(fakeEvents().slice(-19).reverse().map((e, i) => ({ event_id: 5000 - i, category: e.category, entity_id: String(i), title: titles[e.category][i % titles[e.category].length],
      link: e.category === 'prices' ? '/tsiny' : null, created_at: e.created_at, status: e.status, counted: e.status === 'counted' && i % 7 !== 3, reason: null, exclusion_id: null, exclusion_reason: null, excluded_by: null, excluded_at: null })));
  }
  if (m === 'GET' && path.startsWith('wiki_proposals') && /author=eq\./.test(u)) return json([...Array(6)].map((_, i) => ({ status: ['accepted', 'accepted', 'accepted_edited', 'rejected', 'pending', 'accepted'][i] })));
  if (m === 'GET' && path.startsWith('wiki_bans')) return json([]);
  /* календар: івенти, батл пас і промокоди в поточному місяці — смуги через тижні й доріжки, що перекриваються */
  if (m === 'GET' && path.startsWith('season_events')) {
    const ev = (id, title, kind, a, z) => ({ id, title, kind, starts_on: monthDay(a), ends_on: monthDay(z), description: '', link: '', slug: 'fx-' + id, image_url: '', body: '', prev_id: null });
    return json([ev(901, 'Зимовий фестиваль', 'event', 1, 14), ev(902, 'Зимовий батл пас', 'battlepass', 5, 40), ev(903, 'Сніговий бій', 'event', 8, 9), ev(904, 'Новорічна гонка', 'event', 24, 26)]);
  }
  if (m === 'GET' && path.startsWith('promo_codes')) {
    const pr = (id, code, a, z) => ({ id, code, reward: '50 000 $', playtime_hours: null, starts_on: monthDay(a), ends_on: monthDay(z), note: '' });
    return json([pr(951, 'WINTER26', 10, 12), pr(952, 'SANTA', 24, 31)]);
  }
  if (m === 'POST' && path.startsWith('rpc/admin_queue_counts')) return json({ unknown: 2, limits: 1, pending: 3, drafts: 4 });
  if (m === 'POST' && path.startsWith('rpc/admin_app_stats')) return json({ online_3m: 14, online_24h: 96, versions: [{ version: '0.6.3', n: 38 }, { version: '0.6.2', n: 9 }, { version: null, n: 2 }], ai: { requests: 128, users: 17, capped: 1, limit: 30 }, downloads: { n: 2140, since: '2026-10-01T00:00:00Z' } });
  if (m === 'HEAD' && path.startsWith('wiki_proposals')) return count(5);
  if (m === 'HEAD' && path.startsWith('news_drafts')) return count(2);
  if (m === 'HEAD' && path.startsWith('profiles')) return count(/created_at=lt\./.test(url) ? 4 : /created_at=gte\./.test(url) ? 7 : 1243);
  if (m === 'GET' && path.startsWith('discord_bot')) return json([{ last_ok_at: new Date(Date.now() - 12 * 60e3).toISOString(), last_error: null, prices_on: true, news_on: true }]);
  if (m === 'GET' && path.startsWith('rules_sync_runs')) return json([{ at: new Date(Date.now() - 3 * 3600e3).toISOString(), ok: true, error: null, via: 'server', topics: 12, items: 340, changes: 2 }]);
  if (m === 'GET' && path.startsWith('activity_events') && /profiles/.test(decodeURIComponent(url)))
    return json(fakeEvents().slice(-8).reverse().map((e, i) => ({ ...e, id: 1000 - i, profiles: { nick: NICKS[i % NICKS.length], name: NICKS[i % NICKS.length], avatar_url: null } })));
  if (m === 'GET' && path.startsWith('activity_events')) return json(/offset=[1-9]/.test(url) ? [] : fakeEvents());
  return null;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const report = [];
/* [adminonly] — лише вигляд адміна (сторінки адмінки гостю не показуються) */
const runs = msg.includes('[adminonly]') ? [{ t: 'new', admin: true }] : [...targets.map(t => ({ t, admin: false })), ...(asAdmin ? [{ t: 'new', admin: true }] : [])];
for (const { t, admin } of runs) for (const theme of themes) for (const [vk, v] of Object.entries(VIEWS)) {
  /* рух увімкнено, як у більшості гравців: знімок робиться після прокрутки, коли все вже з'явилось; [reduce] — зменшений рух */
  const ctx = await browser.newContext({
    viewport: v.viewport, deviceScaleFactor: v.deviceScaleFactor, isMobile: v.isMobile, hasTouch: v.hasTouch,
    locale: 'uk-UA', timezoneId: 'Europe/Kyiv', colorScheme: theme, reducedMotion: msg.includes('[reduce]') ? 'reduce' : 'no-preference'
  });
  await ctx.addInitScript(th => { try { localStorage.setItem('qhub-theme2', th); } catch { /* */ } }, theme);
  if (admin) await fakeAdmin(ctx);
  const tag = admin ? 'adm' : t;
  for (const r of routes) {
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', e => errs.push('JS: ' + e.message.slice(0, 240)));
    pg.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
    const url = BASE[t] + (r === '/' ? '/' : r);
    let status = '';
    try { const res = await pg.goto(url, { waitUntil: 'networkidle', timeout: 45000 }); status = String(res?.status()); }
    catch (e) { status = 'ERR ' + e.message.slice(0, 120); }
    /* прокрутити донизу — щоб підвантажились ліниві картинки й блоки, потім нагору */
    await pg.evaluate(async () => {
      for (let y = 0; y < document.documentElement.scrollHeight; y += 700) { scrollTo(0, y); await new Promise(r => setTimeout(r, 140)); }
      scrollTo(0, 0);
    }).catch(() => {});
    await pg.waitForTimeout(1500);
    /* стан після дії: #drawer — відкрити меню адмінки (на телефоні — шухляда, на ПК — згорнути), #jump — «Перейти…» (Ctrl+K) */
    if (r.endsWith('#drawer')) { await pg.locator('.ax-menu-m:visible, .ax-menu-d:visible').first().click().catch(() => {}); await pg.waitForTimeout(600); }
    if (r.endsWith('#jump')) { await pg.keyboard.press('Control+K').catch(() => {}); await pg.keyboard.type('гра').catch(() => {}); await pg.waitForTimeout(600); }
    /* #click:<селектор> — натиснути перший такий елемент і зняти, що відкрилось */
    const click = /#click:(.+)$/.exec(r)?.[1];
    if (click) { await pg.locator(decodeURIComponent(click)).first().click().catch(() => {}); await pg.waitForTimeout(800); }
    const h = await pg.evaluate(() => document.documentElement.scrollHeight).catch(() => v.viewport.height);
    /* що вилазить за правий край екрана (крім вмісту прокручуваних смуг — вкладок, чипів): body обрізає, тож scrollWidth не скаже */
    const over = await pg.evaluate(() => {
      const W = innerWidth; let worst = 0, who = '';
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect(); if (!r.width || r.right <= W + 1) continue;
        let p = el.parentElement, inside = false;
        while (p && p !== document.body) { if (getComputedStyle(p).overflowX !== 'visible') { inside = true; break; } p = p.parentElement; }
        if (!inside && r.right - W > worst) { worst = r.right - W; who = el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : ''); }
      }
      return worst > 1 ? `${Math.round(worst)}px (${who})` : '';
    }).catch(() => '');
    const total = Math.min(h, v.cap);
    let n = 0;
    for (let y = 0; y < total; y += v.chunk) {
      const height = Math.min(v.chunk, total - y);
      if (height < 120 && n > 0) break;
      n++;
      await pg.screenshot({ path: `${OUT}/${tag}-${theme}-${vk}-${slug(r)}-${n}.jpg`, type: 'jpeg', quality: 72, fullPage: true,
        clip: { x: 0, y, width: v.viewport.width, height } });
    }
    report.push(`${tag} ${theme} ${vk} ${r} -> ${status}; висота ${h}px${over ? `; ВИЛАЗИТЬ ЗА ЕКРАН +${over}` : ''}; знімків ${n}`);
    for (const e of errs.slice(0, 8)) report.push('    ' + e);
    await pg.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${OUT}/report.txt`, report.join('\n') + '\n');
console.log(report.join('\n'));
