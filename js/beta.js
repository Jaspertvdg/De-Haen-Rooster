// Bèta-omgeving.
//
// De live app staat op de hoofdlink; de bèta (branch "beta") wordt op <hoofdlink>/beta/ gepubliceerd.
// De bèta draait altijd in de demo-modus: alles staat alleen in de browser van wie hem opent. Testen raakt
// dus nooit de echte roosters, aanvragen of accounts in Supabase.
//
// Wie de knop "Bèta-versie" in de live app ziet, staat hieronder als SHA-256 van het e-mailadres, zodat er
// geen e-mailadres leesbaar in de code staat. Een tester toevoegen: bereken de SHA-256 van het e-mailadres
// in kleine letters (bijv. `printf '%s' 'naam@voorbeeld.nl' | sha256sum`) en zet die in de lijst.
const TESTERS = new Set([
  '14def0ccecafe4c587c2ba8504029e91a67941e37808e8502604b16732b17fc7',
  'cdad064893c8db22b6eacde78cc391f8c0edf7199cf73f9aec55e7e4f2f3c1dd',
]);

/** True als deze pagina de bèta is (pad eindigt op /beta/). */
export const IS_BETA = /\/beta\/(index\.html)?$/.test(location.pathname);

/** Demo-accounts waartussen je in de bèta wisselt (wachtwoord van de demodata). */
export const BETA_ROLES = [
  { key: 'manager', label: 'Bedrijfsmanager', email: 'michel@dehaen.nl' },
  { key: 'medewerker', label: 'Medewerker', email: 'lucas@dehaen.nl' },
];
export const BETA_PASSWORD = 'dehaen';

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Mag deze gebruiker de bèta openen? (alleen in de live app relevant) */
export async function isTester(user) {
  if (IS_BETA || !user?.email || !crypto?.subtle) return false;
  try { return TESTERS.has(await sha256(user.email.trim().toLowerCase())); } catch { return false; }
}

/** Link naar de bèta vanaf de live app, en terug. */
export const betaUrl = () => new URL('beta/', location.href.split('#')[0]).href;
export const liveUrl = () => new URL('../', location.href.split('#')[0]).href;
