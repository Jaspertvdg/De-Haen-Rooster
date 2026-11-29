// App op het beginscherm zetten: aanwijzingen per toestel + de installatieknop van Chrome/Edge (Android, desktop).
import { openModal, icon } from './ui.js';

let deferred = null;
const FLAG = 'dehaen.installbanner.verborgen';

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  document.dispatchEvent(new Event('install-available'));
});
window.addEventListener('appinstalled', () => { deferred = null; document.dispatchEvent(new Event('install-available')); });

export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
export function platform() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* privémodus */ } };

/** Installeren: met de systeemknop als de browser die geeft, anders met uitleg. */
export async function install() {
  if (deferred) {
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    document.dispatchEvent(new Event('install-available'));
    return;
  }
  openInstallHelp();
}

export function openInstallHelp() {
  const p = platform();
  const steps = p === 'ios'
    ? ['Open deze pagina in <strong>Safari</strong>.', 'Tik op de knop <strong>Deel</strong> (een vierkantje met een pijl omhoog) onderaan of bovenaan het scherm.', 'Scroll en kies <strong>Zet op beginscherm</strong>.', 'Tik rechtsboven op <strong>Voeg toe</strong>.']
    : p === 'android'
      ? ['Tik in <strong>Chrome</strong> op de drie puntjes (⋮) rechtsboven.', 'Kies <strong>App installeren</strong> (of <strong>Toevoegen aan startscherm</strong>).', 'Tik op <strong>Installeren</strong>.']
      : ['Klik in <strong>Chrome of Edge</strong> op het installatie-icoon rechts in de adresbalk (een scherm met een pijl).', 'Of open het menu (⋮) en kies <strong>Rooster De Haen installeren</strong>.'];
  openModal({
    title: 'App installeren', variant: 'sheet', cancel: 'Sluit',
    body: `<div class="install-help">
      <img src="assets/icon-192.png" alt="" width="72" height="72" class="install-icon">
      <p><strong>Rooster De Haen</strong> kun je als app op je beginscherm zetten, zonder app store.</p>
      <ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol>
      <p class="muted small">Daarna open je de app met het De Haen-icoon, net als elke andere app.${p === 'ios' ? ' Pushmeldingen werken op een iPhone alleen als de app op het beginscherm staat.' : ''}</p>
    </div>`,
  });
}

/** Kaart bovenaan Mijn diensten voor mobiele bezoekers die de app nog niet hebben geïnstalleerd. */
export function installBannerHtml() {
  if (isStandalone() || get(FLAG) || platform() === 'desktop') return '';
  return `<section class="card banner" aria-label="App installeren">
    <span class="banner-ico">${icon('plus', 22)}</span>
    <span class="banner-text"><strong>Zet de app op je beginscherm</strong><small>Sneller openen, zonder app store.</small></span>
    <button class="btn btn-primary btn-sm" data-action="install">${deferred ? 'Installeren' : 'Hoe?'}</button>
    <button class="icon-btn dark banner-x" data-action="install-dismiss" aria-label="Sluiten">${icon('x', 18)}</button>
  </section>`;
}
export const dismissInstallBanner = () => set(FLAG, '1');
export const canInstallNatively = () => !!deferred;
