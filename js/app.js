// App-shell: inloggen, router, header, hamburgermenu, globale events
import * as store from './store.js';
import { esc } from './util.js';
import { icon, toast, closeAllModals, openModal, field } from './ui.js';
import { install, dismissInstallBanner, isStandalone } from './install.js';
import { refreshPushState, pushHandlers, pushCardHtml } from './pushui.js';
import { IS_BETA, BETA_ROLES, BETA_PASSWORD, isTester, betaUrl, liveUrl } from './beta.js';
import { openShiftDetail } from './views/shiftdetail.js';
import mine from './views/mine.js';
import roster from './views/roster.js';
import availability from './views/availability.js';
import swaps from './views/swaps.js';
import hours from './views/hours.js';
import approvals from './views/approvals.js';
import employees from './views/employees.js';
import notifications from './views/notifications.js';
import vast from './views/vast.js';
import settings from './views/settings.js';
import { applyTheme } from './theme.js';

const VIEWS = Object.fromEntries([mine, roster, availability, swaps, hours, approvals, employees, notifications, vast, settings].map((v) => [v.id, v]));
const MENU = [
  { id: 'diensten', label: 'Mijn diensten', icon: 'list' },
  { id: 'rooster', label: 'Rooster', icon: 'calendar' },
  { id: 'beschikbaarheid', label: 'Beschikbaarheid', icon: 'ban' },
  { id: 'ruilen', label: 'Ruilen', icon: 'swap' },
  { id: 'uren', label: 'Mijn uren', icon: 'clock' },
  { id: 'vast', label: 'Vaste diensten', icon: 'repeat', manager: true, needs: 'recurring' },
  { id: 'goedkeuringen', label: 'Goedkeuringen', icon: 'inbox', manager: true },
  { id: 'medewerkers', label: 'Medewerkers', icon: 'users', manager: true },
  { id: 'instellingen', label: 'Instellingen', icon: 'settings' },
];
const MANAGER_ONLY = new Set(['goedkeuringen', 'medewerkers', 'vast']);
const $root = document.getElementById('root');
let current = null;     // { id, params }
let shellFor = null;    // user-id van de getekende shell
let lastUnread = 0;

// ---------- Router ----------
function parseHash() {
  const [id, ...params] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { id, params };
}

function route() {
  const me = store.me();
  if (!me) { shellFor = null; current = null; renderLogin(); return; }
  if (!store.isActive(me)) { shellFor = null; current = null; renderPending(me); return; }
  let { id, params } = parseHash();
  if (!VIEWS[id] || (MANAGER_ONLY.has(id) && !store.isManager(me))) {
    history.replaceState(null, '', '#/diensten');
    id = 'diensten'; params = [];
  }
  closeAllModals();
  if (shellFor !== me.id) drawShell(me);
  current = { id, params };
  setNav(false);
  window.scrollTo(0, 0);
  renderView(true);
}

// ---------- Inlogscherm ----------
function renderLogin() {
  document.title = 'Inloggen – Rooster De Haen';
  $root.innerHTML = `<main class="login">
    <img class="login-logo" src="assets/logo.png" alt="De Haen" width="300" height="258">
    <h1>Rooster De Haen</h1>
    <form id="login-form" novalidate>
      <div class="field"><label for="l-email">E-mail</label><input id="l-email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" required></div>
      <div class="field"><label for="l-pw">Wachtwoord</label><input id="l-pw" type="password" autocomplete="current-password" required></div>
      <div id="l-error" class="form-error" role="alert"></div>
      <button class="btn btn-primary btn-block" type="submit">Inloggen</button>
    </form>
    ${store.isRemote() ? '<p class="login-alt">Nog geen account? <button type="button" class="link-btn" id="to-signup">Account aanmaken</button></p>' : ''}
    ${isStandalone() ? '' : '<p class="login-alt"><button type="button" class="link-btn" id="to-install">App op je telefoon zetten</button></p>'}
    ${store.isRemote() ? '' : `<section class="demo-box" aria-label="Demo-accounts">
      <p><strong>Demo-accounts</strong> <span class="muted">(wachtwoord: dehaen)</span></p>
      <button type="button" class="link-btn" data-fill="lucas@dehaen.nl">Medewerker: lucas@dehaen.nl</button>
      <button type="button" class="link-btn" data-fill="michel@dehaen.nl">Bedrijfsmanager: michel@dehaen.nl</button>
    </section>`}
  </main>`;
  const form = document.getElementById('login-form');
  document.getElementById('to-signup')?.addEventListener('click', renderSignup);
  document.getElementById('to-install')?.addEventListener('click', () => install());
  document.querySelectorAll('[data-fill]').forEach((b) => b.addEventListener('click', () => {
    form.querySelector('#l-email').value = b.dataset.fill; form.querySelector('#l-pw').value = 'dehaen';
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.querySelector('#l-email').value, pw = form.querySelector('#l-pw').value;
    const err = document.getElementById('l-error');
    const btn = form.querySelector('button[type=submit]');
    if (!email.trim() || !pw) { err.textContent = 'Vul je e-mailadres en wachtwoord in.'; return; }
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Bezig met inloggen…';
    let u = null;
    try { u = await store.login(email, pw); } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = 'Inloggen'; return; }
    btn.disabled = false; btn.textContent = 'Inloggen';
    if (!u) { err.textContent = 'E-mailadres of wachtwoord klopt niet.'; return; }
    location.hash = '#/diensten';
    route();
    const n = store.unreadCount(u.id);
    toast(n ? `Welkom ${u.name}! Je hebt ${n} nieuwe ${n === 1 ? 'melding' : 'meldingen'}.` : `Welkom ${u.name}!`);
  });
}

// ---------- Account aanmaken ----------
function renderSignup() {
  document.title = 'Account aanmaken – Rooster De Haen';
  $root.innerHTML = `<main class="login">
    <img class="login-logo" src="assets/logo.png" alt="De Haen" width="200" height="172">
    <h1>Account aanmaken</h1>
    <form id="signup-form" novalidate>
      <div class="field"><label for="s-name">Voornaam</label><input id="s-name" type="text" autocomplete="given-name" maxlength="30" required><div class="field-hint">Alleen je voornaam, zoals in het rooster. Daarmee koppelen we je diensten automatisch aan je account.</div></div>
      <div class="field"><label for="s-email">E-mail</label><input id="s-email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" required></div>
      <div class="field"><label for="s-pw">Wachtwoord</label><input id="s-pw" type="password" autocomplete="new-password" required><div class="field-hint">Minstens 8 tekens.</div></div>
      <div class="field"><label for="s-pw2">Herhaal wachtwoord</label><input id="s-pw2" type="password" autocomplete="new-password" required></div>
      <div id="s-error" class="form-error" role="alert"></div>
      <button class="btn btn-primary btn-block" type="submit">Account aanmaken</button>
    </form>
    <p class="login-alt muted small">Na het aanmaken moet de bedrijfsmanager je account goedkeuren voordat je het rooster ziet.</p>
    <p class="login-alt"><button type="button" class="link-btn" id="to-login">Terug naar inloggen</button></p>
  </main>`;
  document.getElementById('to-login').addEventListener('click', renderLogin);
  const form = document.getElementById('signup-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const g = (id) => form.querySelector(id).value, err = document.getElementById('s-error');
    const btn = form.querySelector('button[type=submit]');
    const raw = g('#s-name').trim(), email = g('#s-email').trim(), pw = g('#s-pw');
    const name = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase(); // "jasper" → "Jasper"
    if (!name) { err.textContent = 'Vul je voornaam in.'; return; }
    if (!/^[\p{L}][\p{L}'’-]*$/u.test(name)) { err.textContent = 'Vul alleen je voornaam in, zonder achternaam of spaties.'; return; }
    if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Vul een geldig e-mailadres in.'; return; }
    if (pw.length < 8) { err.textContent = 'Een wachtwoord heeft minstens 8 tekens.'; return; }
    if (pw !== g('#s-pw2')) { err.textContent = 'De wachtwoorden zijn niet gelijk.'; return; }
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Bezig…';
    try {
      const r = await store.signUp(name, email, pw);
      if (r.confirmEmail) {
        $root.querySelector('.login').innerHTML = `<img class="login-logo" src="assets/logo.png" alt="De Haen" width="200" height="172"><h1>Controleer je e-mail</h1>
          <p class="muted" style="text-align:center">We hebben een bevestigingslink gestuurd naar ${esc(email)}. Klik daarop en log daarna in. Daarna moet de bedrijfsmanager je account nog goedkeuren.</p>
          <button class="btn btn-primary btn-block" id="back">Naar inloggen</button>`;
        document.getElementById('back').addEventListener('click', renderLogin);
        return;
      }
      route();
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = 'Account aanmaken'; }
  });
}

// ---------- Wachten op goedkeuring ----------
function renderPending(me) {
  const rejected = me.status === 'afgewezen';
  document.title = 'Wachten op goedkeuring – Rooster De Haen';
  $root.innerHTML = `<main class="login">
    <img class="login-logo" src="assets/logo.png" alt="De Haen" width="200" height="172">
    <h1>${rejected ? 'Aanmelding afgewezen' : 'Wacht op goedkeuring'}</h1>
    <p class="muted" style="text-align:center;margin-bottom:18px">${rejected
      ? `De bedrijfsmanager heeft je aanmelding afgewezen.${me.managerNote ? ` Opmerking: ${esc(me.managerNote)}` : ''}`
      : `Hoi ${esc(me.name)}, je account is aangemaakt. De bedrijfsmanager moet het nog goedkeuren. Je krijgt hier automatisch toegang zodra dat is gebeurd.`}</p>
    ${rejected ? '' : pushCardHtml({ full: true })}
    <div class="stack" style="margin-top:14px">
      ${rejected ? '' : '<button class="btn btn-secondary btn-block" id="recheck">Opnieuw controleren</button>'}
      <button class="btn btn-ghost btn-block" data-action="logout">Uitloggen</button>
    </div>
  </main>`;
  document.getElementById('recheck')?.addEventListener('click', async () => { await store.refresh(); const m = store.me(); if (m && store.isActive(m)) route(); else toast('Nog niet goedgekeurd'); });
}

// ---------- Shell ----------
function drawShell(me) {
  shellFor = me.id;
  lastUnread = store.unreadCount(me.id);
  const items = MENU.filter((m) => (!m.manager || store.isManager(me)) && (m.needs !== 'recurring' || store.recurringSupported()));
  if (!IS_BETA) isTester(me).then((ok) => { const b = document.getElementById('beta-link'); if (b && shellFor === me.id) b.hidden = !ok; });
  $root.innerHTML = `<div class="shell">
    <div class="scrim" data-action="nav-close"></div>
    <nav class="drawer" id="drawer" aria-label="Hoofdmenu">
      <div class="drawer-head">
        <img src="assets/logo.png" alt="De Haen" width="160" height="138">
        <div class="drawer-user"><strong>${esc(me.name)}</strong><span>${store.isManager(me) ? 'Bedrijfsmanager' : 'Medewerker'}</span></div>
      </div>
      <ul>${items.map((m) => `<li><a href="#/${m.id}" data-nav="${m.id}">${icon(m.icon, 22)}<span>${m.label}</span><span class="badge" data-badge="${m.id}" hidden></span></a></li>`).join('')}</ul>
      <div class="drawer-foot">
        ${isStandalone() ? '' : `<button class="drawer-link" data-action="install">${icon('plus', 22)}<span>App installeren</span></button>`}
        <button class="drawer-link" data-action="open-beta" id="beta-link" hidden>${icon('flask', 22)}<span>Bèta-versie</span></button>
        ${store.isRemote() ? `<button class="drawer-link" data-action="password">${icon('ban', 22)}<span>Wachtwoord wijzigen</span></button>` : ''}
        <button class="drawer-link" data-action="logout">${icon('logout', 22)}<span>Uitloggen</span></button>
      </div>
    </nav>
    <div class="main">
      <header class="topbar">
        <div class="tb-left">
          <button class="icon-btn hamburger" data-action="nav-toggle" aria-label="Menu" aria-expanded="false" aria-controls="drawer">${icon('menu')}<span class="badge dot" id="menu-badge" hidden></span></button>
          <img class="tb-logo" src="assets/logo.png" alt="De Haen" width="34" height="29">
        </div>
        <h1 class="tb-title" id="tb-title"></h1>
        <div class="tb-right"><span id="tb-actions" class="tb-actions"></span>
          <a class="icon-btn" href="#/meldingen" aria-label="Meldingen" id="bell">${icon('bell')}<span class="badge" id="bell-badge" hidden></span></a></div>
      </header>
      ${IS_BETA ? betaBar(me) : ''}
      <main id="view" class="view" tabindex="-1"></main>
    </div>
  </div>`;
}

// Bèta: balk om te wisselen tussen bedrijfsmanager en medewerker (demo-accounts), en terug naar de live app.
function betaBar(me) {
  const cur = store.isManager(me) ? 'manager' : 'medewerker';
  return `<div class="beta-bar" role="region" aria-label="Bèta-omgeving">
    <div class="beta-text"><strong>Bèta</strong><span>Testomgeving met demodata, niets gaat live</span></div>
    <div class="beta-tools">
      <div class="seg seg-sm beta-roles" role="group" aria-label="Bekijk als">${BETA_ROLES.map((r) => `<button type="button" data-action="beta-role" data-role="${r.key}" class="${r.key === cur ? 'active' : ''}" aria-pressed="${r.key === cur}">${r.label}</button>`).join('')}</div>
      <a class="beta-live" href="${esc(liveUrl())}">Naar live app</a>
    </div>
  </div>`;
}

function setNav(open) {
  const shell = $root.querySelector('.shell');
  if (!shell) return;
  shell.classList.toggle('nav-open', open);
  document.documentElement.classList.toggle('nav-lock', open);
  $root.querySelector('.hamburger')?.setAttribute('aria-expanded', String(open));
  if (open) $root.querySelector('.drawer a')?.focus({ preventScroll: true });
}

function setBadge(el, n) { if (!el) return; el.hidden = !n; if (!el.classList.contains('dot')) el.textContent = n > 99 ? '99+' : n; }

function renderView(first = false) {
  const me = store.me();
  if (!me || !current) return;
  const view = VIEWS[current.id];
  document.title = `${IS_BETA ? 'Bèta · ' : ''}${view.title} – Rooster De Haen`;
  document.getElementById('tb-title').textContent = view.title;
  document.getElementById('tb-actions').innerHTML = view.actions(me);
  const el = document.getElementById('view');
  el.innerHTML = view.render(me, current.params, first);
  $root.querySelectorAll('[data-nav]').forEach((a) => a.setAttribute('aria-current', a.dataset.nav === current.id ? 'page' : 'false'));
  // badges: openstaande verzoeken (manager) en ongelezen meldingen
  const pending = store.isManager(me) ? store.pendingCounts().total : 0;
  const missing = store.isManager(me) ? store.missingEnd().length : 0;
  setBadge(document.getElementById('menu-badge'), pending + missing);
  setBadge($root.querySelector('[data-badge="rooster"]'), missing);
  setBadge($root.querySelector('[data-badge="goedkeuringen"]'), pending);
  const unread = store.unreadCount(me.id);
  setBadge(document.getElementById('bell-badge'), unread);
  if (!first && unread > lastUnread) toast(`Nieuwe melding: ${store.notificationsFor(me.id)[0].text}`);
  lastUnread = unread;
  view.mount?.(el, me, current.params, { first });
  if (first) el.focus({ preventScroll: true });
}

// ---------- Events ----------
const globalHandlers = {
  'nav-toggle': () => setNav(!$root.querySelector('.shell')?.classList.contains('nav-open')),
  'nav-close': () => setNav(false),
  // Volledig opnieuw laden zodat er niets (tabs, formulieren) van de vorige gebruiker overblijft.
  async logout() { await store.logout(); closeAllModals(); history.replaceState(null, '', location.pathname); location.reload(); },
  password() { setNav(false); openPasswordForm(); },
  'open-beta': () => { location.href = betaUrl(); },
  async 'beta-role'(el) {
    const role = BETA_ROLES.find((r) => r.key === el.dataset.role);
    if (!role || !IS_BETA) return;
    await store.logout();
    await store.login(role.email, BETA_PASSWORD);
    history.replaceState(null, '', '#/diensten');
    location.reload();
  },
  'open-shift': (el) => openShiftDetail(el.dataset.id),
  install: () => install(),
  'install-dismiss': () => dismissInstallBanner(),
  ...pushHandlers,
};
const handlerFor = (name) => (VIEWS[current?.id]?.handlers?.[name]) || globalHandlers[name];

document.addEventListener('click', async (e) => {
  const showPicker = e.target.closest('[data-showpicker]');
  if (showPicker) { try { showPicker.showPicker?.(); } catch { /* niet ondersteund */ } return; }
  const el = e.target.closest('[data-action]');
  if (!el || el.closest('.modal-layer')) return;
  const h = handlerFor(el.dataset.action);
  if (!h) return;
  e.preventDefault();
  await h(el, e);
  renderView();
});
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-on-change]');
  if (!el) return;
  const h = handlerFor(el.dataset.onChange);
  if (h) { await h(el, e); renderView(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setNav(false); });
window.addEventListener('hashchange', route);
document.addEventListener('visibilitychange', async () => { if (!document.hidden && store.me()) { await store.refresh(); renderView(); } });
document.addEventListener('install-available', () => renderView());
document.addEventListener('push-state', () => renderView());
document.addEventListener('app-refresh', () => renderView());
// Weergave "Automatisch": statusbalk mee laten wisselen als het toestel van licht naar donker gaat
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme());

// ---------- Wachtwoord wijzigen (Supabase) ----------
function openPasswordForm() {
  const m = openModal({
    title: 'Wachtwoord', confirm: { label: 'Bewaar', onClick: () => { save(); return false; } },
    body: `<div class="sf">${field('Nieuw wachtwoord', '<input type="password" id="pw-1" autocomplete="new-password">', { id: 'pw-1' })}
      ${field('Herhaal wachtwoord', '<input type="password" id="pw-2" autocomplete="new-password">', { id: 'pw-2' })}
      <div id="pw-error" class="form-error" role="alert"></div></div>`,
  });
  async function save() {
    const a = m.$('#pw-1').value, b = m.$('#pw-2').value, err = (t) => { m.$('#pw-error').textContent = t; };
    if (a.length < 8) return err('Een wachtwoord heeft minstens 8 tekens.');
    if (a !== b) return err('De wachtwoorden zijn niet gelijk.');
    try { await store.changePassword(a); } catch (e) { return err(e.message); }
    toast('Wachtwoord gewijzigd', 'ok'); m.close(true);
  }
}

// ---------- Start ----------
function renderFatal(e) {
  document.title = 'Geen verbinding – Rooster De Haen';
  $root.innerHTML = `<main class="login"><img class="login-logo" src="assets/logo.png" alt="De Haen" width="200" height="172">
    <h1>Geen verbinding</h1><p class="muted" style="text-align:center;margin-bottom:18px">${esc(e?.message || 'De server is niet bereikbaar.')}</p>
    <button class="btn btn-primary btn-block" id="retry">Opnieuw proberen</button></main>`;
  document.getElementById('retry').addEventListener('click', () => location.reload());
}

(async function boot() {
  applyTheme();
  try { await store.init(); } catch (e) { renderFatal(e); return; }
  if (IS_BETA) {
    document.documentElement.classList.add('is-beta');
    // In de bèta meteen inloggen met het demo-account van de bedrijfsmanager.
    if (!store.me()) await store.login(BETA_ROLES[0].email, BETA_PASSWORD);
  }
  store.onError((msg) => toast(`Opslaan mislukt: ${msg}`, 'error'));
  store.subscribe(() => {
    const me = store.me();
    if (me && !store.isActive(me)) { renderPending(me); return; }
    if (me && !current) { route(); return; } // net goedgekeurd
    renderView();
  });
  route();
  refreshPushState();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* offline-modus niet beschikbaar */ });
  }
})();
