// Datum-, tijd- en opmaakhulpjes (Nederlandse notatie). Datums zijn overal 'YYYY-MM-DD' (lokale tijd).

export const DAGEN = ['Zondag', 'Maandag', 'Dinsdag', 'Woensdag', 'Donderdag', 'Vrijdag', 'Zaterdag'];
export const DAGEN_KORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
export const MAANDEN = ['Januari', 'Februari', 'Maart', 'April', 'Mei', 'Juni', 'Juli', 'Augustus', 'September', 'Oktober', 'November', 'December'];
export const MAANDEN_KORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

const pad = (n) => String(n).padStart(2, '0');

export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => iso(new Date());
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 86400000); // a - b
export const weekStart = (s) => { const d = parse(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return iso(d); };
export const monthStart = (s) => s.slice(0, 7) + '-01';
export const addMonths = (s, n) => { const d = parse(monthStart(s)); d.setMonth(d.getMonth() + n); return iso(d); };
export const monthEnd = (s) => { const d = parse(addMonths(s, 1)); d.setDate(0); return iso(d); };

export function isoWeek(s) {
  const d = parse(s);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const w1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - w1) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7);
}

/** "Zaterdag 28 November" */
export const fmtLong = (s) => { const d = parse(s); return `${DAGEN[d.getDay()]} ${d.getDate()} ${MAANDEN[d.getMonth()]}`; };
/** "za 28 nov" */
export const fmtShort = (s) => { const d = parse(s); return `${DAGEN_KORT[d.getDay()]} ${d.getDate()} ${MAANDEN_KORT[d.getMonth()]}`; };
/** "28 nov" */
export const fmtDM = (s) => { const d = parse(s); return `${d.getDate()} ${MAANDEN_KORT[d.getMonth()]}`; };
/** "28-11-2026" */
export const fmtNumeric = (s) => { const [y, m, d] = s.split('-'); return `${d}-${m}-${y}`; };
/** "28 nov 14:05" voor tijdstempels */
export function fmtStamp(ts) {
  const d = new Date(ts);
  return `${d.getDate()} ${MAANDEN_KORT[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Relatieve aanduiding bij een dag: "morgen", "vorige week", "2 weken geleden", ... */
export function relLabel(s, ref = today()) {
  const d = diffDays(s, ref);
  if (d === 0) return 'vandaag';
  if (d === 1) return 'morgen';
  if (d === 2) return 'overmorgen';
  if (d === -1) return 'gisteren';
  if (d === -2) return 'eergisteren';
  const wk = Math.round(diffDays(weekStart(s), weekStart(ref)) / 7);
  if (Math.abs(d) < 45) {
    if (wk === 0) return 'deze week';
    if (wk === 1) return 'volgende week';
    if (wk === -1) return 'vorige week';
    return wk > 0 ? `over ${wk} weken` : `${-wk} weken geleden`;
  }
  const mo = Math.round(Math.abs(d) / 30.4);
  const txt = mo === 1 ? '1 maand' : `${mo} maanden`;
  return d > 0 ? `over ${txt}` : `${txt} geleden`;
}

// ---- tijd ----
export const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const fromMin = (n) => { n = ((n % 1440) + 1440) % 1440; return `${pad(Math.floor(n / 60))}:${pad(n % 60)}`; };
/** Duur in minuten; een eindtijd <= begintijd telt als na middernacht. */
export const span = (start, end) => { let d = toMin(end) - toMin(start); if (d <= 0) d += 1440; return d; };
/** Werkduur in minuten, min de pauze. */
export const netMinutes = (start, end, brk = 0) => Math.max(0, span(start, end) - (Number(brk) || 0));
/** Tijdsaanduiding van een dienst: "17:00 - 22:00", "17:00 - sluit" of "Hele dag". */
export const shiftTime = (s) => (s.allDay ? 'Hele dag' : s.untilClose ? `${s.start} - sluit` : !s.end ? `${s.start} - ?` : `${s.start} - ${s.end}`);
/** Korte tijd voor smalle cellen: "17-22", "17:30-22", "17→" (tot sluit), "12-?" (eindtijd ontbreekt). */
const hh = (t) => { const [h, m] = t.split(':'); return m === '00' ? String(Number(h)) : `${Number(h)}:${m}`; };
export const compactTime = (s) => (s.allDay ? 'hele dag' : s.untilClose ? `${hh(s.start)}→` : !s.end ? `${hh(s.start)}-?` : `${hh(s.start)}-${hh(s.end)}`);
/** Dienst met een begintijd maar nog geen eindtijd (en niet "tot sluit"): de manager moet die nog invullen. */
export const noEnd = (s) => s.type !== 'agenda' && !s.allDay && !s.untilClose && !s.end;
/** Eindtijd voor berekeningen: een dienst tot sluit telt tot het einde van de dag. */
export const endOf = (s) => (s.untilClose || !s.end ? '00:00' : s.end);
/** 450 → "7:30 u" */
export const fmtHours = (min) => { const sign = min < 0 ? '-' : ''; min = Math.abs(Math.round(min)); return `${sign}${Math.floor(min / 60)}:${pad(min % 60)} u`; };
export const fmtRange = (start, end) => `${start} - ${end}`;
/** Overlap van twee tijdvakken op dezelfde dag (na-middernacht-diensten lopen tot 24:00 door). */
export function overlaps(aS, aE, bS, bE) {
  const as = toMin(aS), bs = toMin(bS);
  const ae = toMin(aE) <= as ? 1440 : toMin(aE);
  const be = toMin(bE) <= bs ? 1440 : toMin(bE);
  return as < be && bs < ae;
}

// ---- diversen ----
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** [2026-11-28, 2026-11-29, 2026-12-02] → "28 nov - 29 nov, 2 dec" */
export function fmtDateRanges(dates) {
  const sorted = [...new Set(dates)].sort();
  const groups = [];
  for (const d of sorted) {
    const g = groups[groups.length - 1];
    if (g && diffDays(d, g[g.length - 1]) === 1) g.push(d); else groups.push([d]);
  }
  return groups.map((g) => (g.length === 1 ? fmtShort(g[0]) : `${fmtShort(g[0])} t/m ${fmtShort(g[g.length - 1])}`)).join(', ');
}
export function datesBetween(from, to) {
  const out = [];
  for (let d = from; d <= to && out.length < 120; d = addDays(d, 1)) out.push(d);
  return out;
}
