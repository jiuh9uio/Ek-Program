// Einstieg der Oberfläche: Anmeldung, Navigation, Hash-Router.
import { get, post, setUnauthorizedHandler } from './api.js';
import { esc, toast, modal } from './ui.js';
import { enableScanner, setFallbackHandler } from './scanner.js';
import { initUpdater, renderUpdateBanner } from './update.js';
import { setUser, prefs as rwPrefs, setPrefs as rwSetPrefs, checkAchievements, sound } from './reward.js';
import { icon } from './icons.js';

// Vier Hauptpunkte: Start · Einkaufen · Artikel · Einstellungen. Unterpunkte erscheinen als Reiter.
const VIEWS = {
  dashboard: { label: 'Start', icon: 'home', load: () => import('./views/dashboard.js') },
  lists: { label: 'Einkaufslisten', group: 'shop', load: () => import('./views/lists.js') },
  count: { label: 'Zählungen', group: 'shop', load: () => import('./views/count.js'), perm: ['stock.count'] },
  mode: { label: 'Schnellmodus', group: 'shop', load: () => import('./views/mode.js'), perm: ['stock.count', 'list.create'] },
  delivery: { label: 'Lieferscheine', group: 'shop', load: () => import('./views/deliverynotes.js'), perm: ['list.create', 'goods.receive', 'print'] },
  articles: { label: 'Artikel', icon: 'package', load: () => import('./views/articles.js') },
  stock: { label: 'Bestand', group: 'store', feature: 'warehouse', load: () => import('./views/warehouse.js').then((m) => ({ render: m.renderStock })), perm: ['stock.count'] },
  journal: { label: 'Journal', group: 'store', feature: 'warehouse', load: () => import('./views/warehouse.js').then((m) => ({ render: m.renderJournal })), perm: ['stock.count'] },
  mhd: { label: 'MHD', group: 'store', feature: ['warehouse', 'mhd'], load: () => import('./views/warehouse.js').then((m) => ({ render: m.renderMhd })), perm: ['stock.count'] },
  refills: { label: 'Nachfüllen', group: 'store', load: () => import('./views/refills.js'), perm: ['stock.count', 'articles.manage'] },
  report: { label: 'Auswertung', group: 'store', feature: 'warehouse', load: () => import('./views/warehouse.js').then((m) => ({ render: m.renderReport })), perm: ['stats.view'] },
  suppliers: { label: 'Lieferanten', group: 'setup', load: () => import('./views/suppliers.js') },
  master: { label: 'Kategorien & Lagerorte', group: 'setup', load: () => import('./views/master.js'), perm: ['articles.manage'] },
  printers: { label: 'Drucker', group: 'setup', load: () => import('./views/printers.js'), perm: ['printers.manage'] },
  settings: { label: 'System', group: 'setup', load: () => import('./views/settings.js'), perm: ['system.manage'] },
  mobile: { label: 'Handy-Zugang', group: 'setup', load: () => import('./views/mobile.js'), perm: ['users.manage'] },
  users: { label: 'Benutzer', group: 'setup', load: () => import('./views/users.js'), perm: ['users.manage'] },
  audit: { label: 'Protokoll', group: 'setup', load: () => import('./views/audit.js'), perm: ['system.manage'] },
  achievements: { label: 'Erfolge', group: 'setup', fun: true, load: () => import('./views/achievements.js') },
};
const GROUPS = { shop: { label: 'Einkaufen', icon: 'cart' }, store: { label: 'Lager', icon: 'warehouse' }, setup: { label: 'Einstellungen', icon: 'settings' } };
const NAV = ['dashboard', 'shop', 'articles', 'store', 'setup'];

export const state = { user: null, company: '', catalog: {}, defaultAdminPassword: false, autoLogin: false };
export const can = (p) => !!state.user && state.user.permissions.includes(p);
export const feature = (f) => [].concat(f).every((x) => (state.features || {})[x] !== false);
const allowed = (v) => (!v.perm || v.perm.some(can)) && (!v.fun || rwPrefs().fun) && (!v.feature || feature(v.feature));
const members = (g) => Object.entries(VIEWS).filter(([, v]) => v.group === g && allowed(v));
/** Hauptmenü: [Schlüssel für Markierung, Link, Symbol, Text] */
function navItems() {
  return NAV.map((k) => {
    if (GROUPS[k]) { const m = members(k); return m.length ? [k, `#/${m[0][0]}`, GROUPS[k].icon, GROUPS[k].label] : null; }
    return allowed(VIEWS[k]) ? [k, `#/${k}`, VIEWS[k].icon, VIEWS[k].label] : null;
  }).filter(Boolean);
}

let currentView = null;

/** Windows-Programm für ein Gerät: still neu anmelden statt Anmeldefenster. */
async function tryAuto() {
  try { await post('/api/auth/auto', {}, { quiet: true }); applyMe(await get('/api/auth/me', { quiet: true })); return true; } catch { return false; }
}
let reauth = null;
setUnauthorizedHandler(async () => {
  if (!state.user) return;
  const wasAuto = state.autoLogin;
  state.user = null;
  if (wasAuto) {
    reauth = reauth || tryAuto().finally(() => { setTimeout(() => { reauth = null; }, 2000); });
    if (await reauth) { renderShell(); return; }
  }
  toast('Sitzung abgelaufen – bitte erneut anmelden.', 'error');
  renderLogin();
});

async function boot() {
  initUpdater();
  try {
    const me = await get('/api/auth/me', { quiet: true });
    applyMe(me);
    renderShell();
  } catch {
    // Windows-Programm nur für dieses Gerät: ohne Anmeldung direkt starten
    if (await tryAuto()) renderShell(); else renderLogin({ noAuto: true });
  }
}

function applyMe(me) {
  state.user = me.user;
  state.company = me.company_name;
  state.catalog = me.permissions_catalog;
  state.defaultAdminPassword = me.default_admin_password;
  state.autoLogin = !!me.auto_login;
  state.features = me.features || {};
  setUser(me.user.id);
  enableScanner(true);
  setTimeout(() => checkAchievements(), 1500); // nur aktiv, wenn Belohnungen eingeschaltet
}

// ---------------- Anmeldung (touchfreundlich: Benutzerkacheln + PIN-Feld) ----------------
// Scan außerhalb von Zählung/Einkaufsmodus/Artikeln: Artikel öffnen bzw. Code zuordnen
setFallbackHandler(async (code) => {
  if (!state.user || document.querySelector('.modal-backdrop')) return;
  const { resolveCode } = await import('./views/scanhelp.js');
  const art = await resolveCode(code);
  if (!art) return;
  toast(`Gescannt: ${art.name}`, 'info');
  sessionStorage.setItem('ek.openArticle', String(art.id));
  navigate('/articles');
});

async function renderLogin({ noAuto = false } = {}) {
  if (!noAuto && await tryAuto()) { renderShell(); return; }
  enableScanner(false);
  if (currentView && currentView.destroy) currentView.destroy();
  currentView = null;
  const app = document.getElementById('app');
  let users = [];
  try { users = await get('/api/auth/users', { quiet: true }); } catch (e) { toast(e.message, 'error'); }
  app.innerHTML = `
    <div class="login">
      <div class="login-card">
        <div class="login-brand"><img src="/icon.svg" alt=""><div><h1>EK-Service</h1><p>Einkauf &amp; Bestand · Service</p></div></div>
        <div class="user-tiles">${users.map((u) => `<button type="button" class="user-tile" data-user="${esc(u.username)}"><span class="avatar">${esc(u.display_name.slice(0, 1).toUpperCase())}</span><span>${esc(u.display_name)}</span><small>${u.role === 'admin' ? 'Administrator' : 'Service'}</small></button>`).join('')}</div>
        <form id="login-form" autocomplete="off">
          <label class="field"><span>Benutzername</span><input name="username" autocapitalize="none" required></label>
          <label class="field"><span>PIN / Passwort</span><input name="password" type="password" required></label>
          <div class="pinpad" aria-label="Ziffernblock">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 'back', 0, '↵'].map((k) => `<button type="button" class="pin-key" data-key="${k}"${k === 'back' ? ' aria-label="Löschen"' : ''}>${k === 'back' ? icon('backspace', { size: 22 }) : k}</button>`).join('')}</div>
          <button class="btn btn-primary btn-block btn-lg" type="submit">Anmelden</button>
        </form>
      </div>
    </div>`;
  const form = app.querySelector('#login-form');
  const pw = form.password;
  app.querySelectorAll('.user-tile').forEach((b) => b.addEventListener('click', () => {
    app.querySelectorAll('.user-tile').forEach((x) => x.classList.toggle('sel', x === b));
    form.username.value = b.dataset.user; pw.value = ''; pw.focus();
  }));
  app.querySelectorAll('.pin-key').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.key;
    if (k === 'back') pw.value = pw.value.slice(0, -1);
    else if (k === '↵') form.requestSubmit();
    else pw.value += k;
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await post('/api/auth/login', { username: form.username.value, password: pw.value });
      applyMe(await get('/api/auth/me'));
      renderShell();
    } catch (err) { toast(err.message, 'error'); pw.value = ''; pw.focus(); }
  });
}

// ---------------- Rahmen mit Navigation ----------------
/** Nach Änderung der Module (Einstellungen) Menü neu aufbauen. */
export async function refreshFeatures() { applyMe(await get('/api/auth/me')); renderShell(); }

function renderShell() {
  const app = document.getElementById('app');
  const nav = navItems();
  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar" id="sidebar">
        <div class="brand"><img src="/icon.svg" alt=""><div><strong class="brand-name">EK-<b>Service</b></strong><small>${esc(state.company || 'Service')}</small></div></div>
        <nav>${nav.map(([k, href, ic, label]) => `<a href="${href}" data-view="${k}"><span class="nav-ico">${icon(ic, { size: 20 })}</span>${esc(label)}</a>`).join('')}</nav>
        <div class="sidebar-foot">
          ${state.autoLogin ? `<button class="user-chip" id="user-menu" type="button"><span class="avatar">${icon('sparkles', { size: 18 })}</span><span><strong>Anzeige &amp; Effekte</strong><small>Töne, Konfetti …</small></span></button>`
            : `<button class="user-chip" id="user-menu" type="button"><span class="avatar">${esc(state.user.display_name.slice(0, 1).toUpperCase())}</span><span><strong>${esc(state.user.display_name)}</strong><small>${state.user.role === 'admin' ? 'Administrator' : 'Servicemitarbeiter'}</small></span></button>`}
        </div>
      </aside>
      <div class="main-wrap">
        <header class="topbar">
          <button class="btn-icon menu-btn" id="menu-btn" aria-label="Menü">${icon('menu', { size: 22 })}</button>
          <h1 id="view-title"></h1>
          <div class="topbar-actions" id="topbar-actions"></div>
        </header>
        ${state.defaultAdminPassword ? '<div class="banner banner-warn">Sicherheitshinweis: Das Standardpasswort „admin“ ist noch aktiv. Bitte über das Benutzermenü (unten links) ändern.</div>' : ''}
        <div id="update-slot"></div>
        <nav class="subnav" id="subnav" hidden></nav>
        <main id="view" class="view"></main>
      </div>
      <nav class="bottom-nav">${nav.map(([k, href, ic, label]) => `<a href="${href}" data-view="${k}"><span>${icon(ic, { size: 22 })}</span><small>${esc(label)}</small></a>`).join('')}</nav>
    </div>`;
  const sidebar = app.querySelector('#sidebar');
  app.querySelector('#menu-btn').addEventListener('click', () => sidebar.classList.toggle('open'));
  sidebar.addEventListener('click', (e) => { if (e.target.closest('a')) sidebar.classList.remove('open'); });
  app.querySelector('#user-menu').addEventListener('click', userMenu);
  window.onhashchange = route;
  renderUpdateBanner();
  route();
}

function userMenu() {
  const pw = state.autoLogin ? '' : `<form id="pw-form" class="form-grid">
        <label class="field"><span>Aktuelles Passwort/PIN</span><input type="password" name="current" required></label>
        <label class="field"><span>Neues Passwort/PIN (mind. 4 Zeichen)</span><input type="password" name="next" required minlength="4"></label>
        <button class="btn" type="submit">Passwort ändern</button>
      </form><hr>`;
  const m = modal({
    title: state.autoLogin ? 'Anzeige & Effekte' : state.user.display_name,
    body: `${state.autoLogin ? '' : `<p class="muted">Angemeldet als <strong>${esc(state.user.username)}</strong> (${state.user.role === 'admin' ? 'Administrator' : 'Servicemitarbeiter'})</p>`}
      ${pw}
      <div class="form-grid" id="rw-prefs">
        <label class="check"><input type="checkbox" data-rw="fun" ${rwPrefs().fun ? 'checked' : ''}> Belohnungen &amp; Effekte (Konfetti, Abzeichen, „Erfolge“)</label>
        <label class="check"><input type="checkbox" data-rw="sound" ${rwPrefs().sound ? 'checked' : ''}> Töne beim Zählen</label>
      </div>`,
    actions: state.autoLogin ? [{ label: 'Schließen' }] : [{ label: 'Abmelden', cls: 'btn-danger', onClick: async () => { await post('/api/auth/logout'); state.user = null; renderLogin(); } }, { label: 'Schließen' }],
  });
  m.body.querySelectorAll('[data-rw]').forEach((c) => c.addEventListener('change', () => {
    rwSetPrefs({ [c.dataset.rw]: c.checked });
    if (c.dataset.rw === 'sound' && c.checked) sound.success();
    if (c.dataset.rw === 'fun') { m.close(); renderShell(); }
  }));
  m.body.querySelector('#pw-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await post('/api/auth/password', { current: f.current.value, next: f.next.value });
      toast('Passwort geändert.', 'success');
      state.defaultAdminPassword = false;
      document.querySelector('.banner-warn')?.remove();
      m.close();
    } catch (err) { toast(err.message, 'error'); }
  });
}

let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  const hash = location.hash.replace(/^#\/?/, '') || 'dashboard';
  const [name, ...rest] = hash.split('/');
  const def = VIEWS[name] && allowed(VIEWS[name]) ? VIEWS[name] : VIEWS.dashboard;
  const key = VIEWS[name] && allowed(VIEWS[name]) ? name : 'dashboard';
  if (currentView && currentView.destroy) currentView.destroy();
  const top = def.group || key;
  document.querySelectorAll('[data-view]').forEach((a) => a.classList.toggle('active', a.dataset.view === top));
  const sub = document.getElementById('subnav');
  const tabs = def.group ? members(def.group) : [];
  sub.hidden = tabs.length < 2;
  sub.innerHTML = tabs.map(([k, v]) => `<a href="#/${k}" class="${k === key ? 'on' : ''}">${esc(v.label)}</a>`).join('');
  document.getElementById('view-title').textContent = def.group ? GROUPS[def.group].label : def.label;
  document.getElementById('topbar-actions').innerHTML = '';
  const el = document.getElementById('view');
  el.innerHTML = '<div class="loading">Lädt …</div>';
  el.scrollTop = 0;
  try {
    const mod = await def.load();
    if (seq !== routeSeq) return; // inzwischen weiter navigiert
    currentView = (await mod.render(el, { params: rest, state, can, setTitle, setActions })) || null;
  } catch (e) {
    console.error(e);
    el.innerHTML = `<div class="error-box"><strong>Fehler beim Laden</strong><p>${esc(e.message)}</p><button class="btn" id="retry">Erneut versuchen</button></div>`;
    el.querySelector('#retry').addEventListener('click', route);
  }
}

function setTitle(t) { document.getElementById('view-title').textContent = t; }
function setActions(html) {
  const el = document.getElementById('topbar-actions');
  el.innerHTML = html;
  return el;
}

export function navigate(path) { if (location.hash === '#' + path) route(); else location.hash = path; }

// Offenes Fenster melden: Schließt man alle Fenster, beendet sich EK-Service automatisch
try { new EventSource('/api/presence'); } catch { /* ältere Browser */ }

boot();
