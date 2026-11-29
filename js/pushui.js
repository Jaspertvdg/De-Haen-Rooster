// Kaarten en knoppen voor pushmeldingen (Supabase-modus)
import * as store from './store.js';
import { toast, icon } from './ui.js';

let state = 'unknown';
const FLAG = 'dehaen.pushbanner.verborgen';
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

export const pushState = () => state;
export async function refreshPushState() {
  try { state = await store.pushStatus(); } catch { state = 'unsupported'; }
  document.dispatchEvent(new Event('push-state'));
}

/**
 * full: kaart met aan/uit op het scherm Meldingen. Zonder full: alleen een uitnodiging
 * (Mijn diensten) zolang meldingen uit staan en de gebruiker de kaart niet heeft weggeklikt.
 */
export function pushCardHtml({ full = false } = {}) {
  if (!store.isRemote()) return '';
  if (!full && (state !== 'off' || get(FLAG))) return '';
  const row = (text, sub, btn) => `<section class="card banner" aria-label="Pushmeldingen"><span class="banner-ico">${icon('bell', 22)}</span>
    <span class="banner-text"><strong>${text}</strong><small>${sub}</small></span>${btn}</section>`;
  switch (state) {
    case 'off':
      return row('Zet meldingen aan', 'Krijg direct bericht bij een nieuwe dienst, ruil of goedkeuring.',
        `<button class="btn btn-primary btn-sm" data-action="push-on">Aanzetten</button>${full ? '' : `<button class="icon-btn dark banner-x" data-action="push-dismiss" aria-label="Sluiten">${icon('x', 18)}</button>`}`);
    case 'on':
      return full ? row('Pushmeldingen staan aan', 'Op dit apparaat.', '<button class="btn btn-secondary btn-sm" data-action="push-off">Uitzetten</button>') : '';
    case 'blocked':
      return full ? row('Meldingen zijn geblokkeerd', 'Sta ze toe in de instellingen van je browser of telefoon voor deze app.', '') : '';
    case 'needs-install':
      return full ? row('Eerst op je beginscherm zetten', 'Op een iPhone werken pushmeldingen alleen in de geïnstalleerde app.', '<button class="btn btn-primary btn-sm" data-action="install">Hoe?</button>') : '';
    case 'not-configured':
      return '';
    default:
      return full ? row('Pushmeldingen niet beschikbaar', 'Dit apparaat of deze browser ondersteunt geen pushmeldingen.', '') : '';
  }
}

export const pushHandlers = {
  async 'push-on'() {
    try { await store.enablePush(); toast('Pushmeldingen staan aan', 'ok'); } catch (e) { toast(e.message, 'error'); }
    await refreshPushState();
  },
  async 'push-off'() {
    try { await store.disablePush(); toast('Pushmeldingen staan uit'); } catch (e) { toast(e.message, 'error'); }
    await refreshPushState();
  },
  'push-dismiss'() { try { localStorage.setItem(FLAG, '1'); } catch { /* */ } },
};
