// Instellingen: weergave (licht/donker), welke pushmeldingen, en de werkherinnering.
import * as store from '../store.js';
import { toast } from '../ui.js';
import { pushCardHtml } from '../pushui.js';
import { THEMES, getTheme, setTheme } from '../theme.js';

const SOORTEN = [
  { key: 'rooster', label: 'Rooster', sub: 'Nieuwe, gewijzigde en vervallen diensten' },
  { key: 'ruilen', label: 'Ruilen', sub: 'Ruilverzoeken en aangeboden diensten' },
  { key: 'beschikbaarheid', label: 'Beschikbaarheid', sub: 'Antwoord op je onbeschikbaarheid' },
  { key: 'uren', label: 'Uren', sub: 'Goedgekeurde, afgewezen of verwijderde uren' },
  { key: 'goedkeuringen', label: 'Goedkeuringen', sub: 'Nieuwe verzoeken om goed te keuren', manager: true },
];
const WANNEER = [
  { key: 'dag', label: 'Op de dag zelf' },
  { key: 'dag_ervoor', label: 'De dag ervoor' },
  { key: 'uren_voor', label: 'Een paar uur van tevoren' },
];

let state = null;      // { userId, available, prefs }
let loading = false;

async function load(me) {
  if (loading) return;
  loading = true;
  try { state = { userId: me.id, ...(await store.notificationPrefs()) }; }
  catch (e) { state = { userId: me.id, available: false, error: e.message, prefs: { ...store.DEFAULT_PREFS } }; }
  loading = false;
  document.dispatchEvent(new Event('app-refresh'));
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  const prefs = { ...state.prefs };
  saveTimer = setTimeout(async () => {
    try { await store.saveNotificationPrefs(prefs); } catch (e) { toast(`Opslaan mislukt: ${e.message}`, 'error'); }
  }, 250);
}

const sw = (key, label, sub, on, disabled) => `<label class="switch-row set-row"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span>
  <input type="checkbox" class="switch" data-on-change="pref-toggle" data-key="${key}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}></label>`;

function reminderText(p) {
  if (!p.herinnering) return 'Je krijgt geen werkherinnering.';
  if (p.herinneringWanneer === 'uren_voor') return `Je krijgt ${p.herinneringUren} uur voor je dienst begint een melding.`;
  return `Je krijgt ${p.herinneringWanneer === 'dag' ? 'op de dag zelf' : 'de dag voor je dienst'} om ${p.herinneringTijd} een melding.`;
}

export default {
  id: 'instellingen',
  title: 'Instellingen',
  actions: () => '',
  render(me) {
    const theme = getTheme();
    const weergave = `<section class="set-sec" aria-labelledby="set-weergave">
      <h2 class="set-h" id="set-weergave">Weergave</h2>
      <div class="seg" role="group" aria-label="Weergave">${THEMES.map((t) => `<button type="button" data-action="set-theme" data-theme-key="${t.key}" class="${t.key === theme ? 'active' : ''}" aria-pressed="${t.key === theme}">${t.label}</button>`).join('')}</div>
      <p class="set-note">Automatisch volgt de instelling van je telefoon of computer.</p>
    </section>`;

    if (!state || state.userId !== me.id) {
      load(me);
      return weergave + '<p class="set-note">Instellingen laden…</p>';
    }
    const p = state.prefs;
    const off = !state.available;
    const demo = !store.isRemote();
    const soorten = SOORTEN.filter((s) => !s.manager || store.isManager(me));

    return weergave + `
    <section class="set-sec" aria-labelledby="set-push">
      <h2 class="set-h" id="set-push">Pushmeldingen</h2>
      ${demo ? '<div class="alert alert-info">In de bèta en de demo komen er geen echte pushmeldingen; je keuzes worden wel bewaard.</div>' : pushCardHtml({ full: true })}
      ${off ? `<div class="alert alert-info">${state.error ? `Kon je instellingen niet laden: ${state.error}` : 'Deze instellingen komen beschikbaar zodra de database is bijgewerkt. Tot die tijd krijg je alle meldingen.'}</div>` : ''}
      <p class="set-note">Kies waarvoor je een pushmelding op je telefoon krijgt. Onder het belletje in de app zie je altijd alles.</p>
      <div class="card set-list">${soorten.map((s) => sw(s.key, s.label, s.sub, p[s.key], off)).join('')}</div>
    </section>

    <section class="set-sec" aria-labelledby="set-herinnering">
      <h2 class="set-h" id="set-herinnering">Werkherinnering</h2>
      <div class="card set-list">
        ${sw('herinnering', 'Herinnering als ik moet werken', '', p.herinnering, off)}
        ${p.herinnering ? `<div class="set-row set-when">
          <label class="field"><span class="set-label">Wanneer</span>
            <select data-on-change="pref-when" ${off ? 'disabled' : ''}>${WANNEER.map((w) => `<option value="${w.key}"${w.key === p.herinneringWanneer ? ' selected' : ''}>${w.label}</option>`).join('')}</select></label>
          ${p.herinneringWanneer === 'uren_voor'
            ? `<label class="field"><span class="set-label">Hoeveel uur van tevoren</span>
                <select data-on-change="pref-hours" ${off ? 'disabled' : ''}>${[1, 2, 3, 4, 5, 6, 8, 12].map((h) => `<option value="${h}"${h === Number(p.herinneringUren) ? ' selected' : ''}>${h} uur</option>`).join('')}</select></label>`
            : `<label class="field"><span class="set-label">Hoe laat</span>
                <input type="time" step="300" value="${p.herinneringTijd}" data-on-change="pref-time" ${off ? 'disabled' : ''}></label>`}
        </div>` : ''}
      </div>
      <p class="set-note">${reminderText(p)} Standaard: op de dag zelf om 09:00.</p>
    </section>`;
  },
  handlers: {
    'set-theme': (el) => { setTheme(el.dataset.themeKey); },
    'pref-toggle': (el) => { state.prefs[el.dataset.key] = el.checked; save(); },
    'pref-when': (el) => { state.prefs.herinneringWanneer = el.value; save(); },
    'pref-hours': (el) => { state.prefs.herinneringUren = Number(el.value) || 1; save(); },
    'pref-time': (el) => { if (/^\d{2}:\d{2}$/.test(el.value)) { state.prefs.herinneringTijd = el.value; save(); } },
  },
};
