// Weergave: automatisch (volgt het toestel), licht of donker. Per apparaat bewaard.
// index.html zet de keuze al vóór het laden van de app (geen witte flits); dit bestand regelt het wisselen.
const KEY = 'dehaen.weergave';
export const THEMES = [
  { key: 'auto', label: 'Automatisch' },
  { key: 'licht', label: 'Licht' },
  { key: 'donker', label: 'Donker' },
];
const BAR = { light: '#F4F2EE', dark: '#141312' };

export function getTheme() {
  try { const t = localStorage.getItem(KEY); return t === 'licht' || t === 'donker' ? t : 'auto'; } catch { return 'auto'; }
}

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches;
/** Wordt er nu donker getoond? */
export const isDark = () => { const t = getTheme(); return t === 'donker' || (t === 'auto' && systemDark()); };

export function applyTheme(t = getTheme()) {
  const root = document.documentElement;
  if (t === 'licht') root.dataset.theme = 'light';
  else if (t === 'donker') root.dataset.theme = 'dark';
  else delete root.dataset.theme;
  // kleur van de statusbalk / adresbalk
  const color = BAR[isDark() ? 'dark' : 'light'];
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    if (t === 'auto') m.setAttribute('content', m.media.includes('dark') ? BAR.dark : BAR.light);
    else m.setAttribute('content', color);
  });
}

export function setTheme(t) {
  try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* privémodus */ }
  applyTheme(t);
}
