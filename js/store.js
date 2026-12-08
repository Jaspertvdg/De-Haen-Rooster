// Dataopslag + bedrijfslogica.
//
// Twee modi, bepaald door js/config.js:
//  - DEMO (geen Supabase ingevuld): alles staat in localStorage van deze browser, met voorbeelddata.
//  - SUPABASE: de gegevens staan in Supabase (Auth + Postgres met Row Level Security). De app houdt een kopie
//    in het geheugen; elke wijziging wordt via js/remote.js als verschil naar de database geschreven en
//    elke 30 seconden (en bij terugkeren naar de app) wordt de nieuwste stand opgehaald.
import { uid, fmtLong, fmtDateRanges, overlaps, toMin, fromMin, span, netMinutes, shiftTime, endOf, noEnd, today, addDays, parse, DAGEN } from './util.js';
import { ST, SWAP, WORK_TYPES } from './constants.js';
import { seed, SEED_VERSION } from './seed.js';
import * as config from './config.js';
import { IS_BETA } from './beta.js';

// De bèta (…/beta/) draait altijd met demodata en eigen opslagsleutels, los van de live gegevens.
const KEY = IS_BETA ? 'dehaen.beta.rooster.v1' : 'dehaen.rooster.v1';
const SKEY = IS_BETA ? 'dehaen.beta.rooster.sessie' : 'dehaen.rooster.sessie';
const REMOTE = !IS_BETA && !!(config.SUPABASE_URL && config.SUPABASE_ANON_KEY);
export const isRemote = () => REMOTE;
const emptyDb = () => ({ version: 0, settings: { autoApproveHours: true }, users: [], recurring: [], skips: [], ranks: [], dayRequests: [], shifts: [], unavailability: [], swaps: [], entries: [], notifications: [] });
let db = emptyDb();
let remote = null, snap = null, flushing = false, dirty = false, reloadAfterFlush = false, materializeAfterFlush = false;
let sessionId = null;
const subs = new Set();
const errorSubs = new Set();
/** Meldt fouten bij het wegschrijven naar de server (de app toont ze als toast). */
export const onError = (fn) => { errorSubs.add(fn); return () => errorSubs.delete(fn); };
export const isSaving = () => flushing || dirty;

function emit() { subs.forEach((f) => f()); }
function commit() { persist(); emit(); }
function persist() {
  if (REMOTE) { dirty = true; if (!flushing) flush(); return; }
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { console.warn('Opslaan mislukt', e); }
}
async function flush() {
  flushing = true;
  try {
    while (dirty) { dirty = false; const newNotes = await remote.sync(snap, db); if (newNotes) remote.sendPush().catch(() => {}); }
    if (materializeAfterFlush) { materializeAfterFlush = false; reloadAfterFlush = true; await remote.materialize().catch(() => {}); } // vaste diensten: de database maakt de komende weken aan
    if (reloadAfterFlush) { reloadAfterFlush = false; await reload(); emit(); } // de database heeft intussen diensten gekoppeld/aangemaakt
  } catch (e) {
    dirty = false;
    errorSubs.forEach((f) => f(remote.niceError(e)));
    try { await reload(); emit(); } catch { /* offline: blijft de lokale stand */ }
  } finally { flushing = false; }
}
async function reload() { db = await remote.loadAll(sessionId); snap = remote.snapshot(db); }
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sig = (d) => JSON.stringify([d.users, d.recurring, d.skips, d.ranks, d.dayRequests, d.shifts, d.unavailability, d.swaps, d.entries, d.notifications.filter((n) => n.userId === sessionId), d.settings].map((x) => (Array.isArray(x) ? [...x].sort(byId) : x)));
/** Haalt de nieuwste stand op en ververst het scherm als er iets is veranderd (Supabase-modus). */
export async function refresh() {
  if (!REMOTE || !sessionId || isSaving()) return;
  try {
    const next = await remote.loadAll(sessionId);
    if (isSaving() || sig(next) === sig(db)) return;
    db = next; snap = remote.snapshot(db); emit();
  } catch { /* tijdelijk geen verbinding */ }
}

function load() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(KEY)); } catch { /* leeg */ }
  db = d && d.users && d.version === SEED_VERSION ? d : seed();
  db.recurring ||= []; db.skips ||= [];
  if (materializeRecurring() || db !== d) persist(); // vaste diensten: de komende 12 weken aanmaken
}
export async function init() {
  if (!REMOTE) {
    load();
    window.addEventListener('storage', (e) => { if (e.key === KEY) { load(); emit(); } });
    return;
  }
  const { createRemote } = await import('./remote.js');
  remote = await createRemote(config);
  sessionId = await remote.restoreSession();
  if (sessionId) { await reload(); remote.syncPush(config.VAPID_PUBLIC_KEY).catch(() => {}); syncRecurring(); }
  setInterval(refresh, 30000);
}
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export function resetDemo() { if (!REMOTE) { db = seed(); commit(); } }

// ---------- Sessie ----------
/** Geeft de gebruiker terug, of null als e-mail/wachtwoord niet klopt. */
export async function login(email, password) {
  if (REMOTE) {
    const id = await remote.signIn(email, password);
    if (!id) return null;
    sessionId = id;
    await reload();
    if (!me()) { await remote.signOut(); sessionId = null; throw new Error('Dit account heeft nog geen profiel in de roosterapp. Vraag de bedrijfsmanager.'); }
    remote.syncPush(config.VAPID_PUBLIC_KEY).catch(() => {});
    syncRecurring();
    return me();
  }
  const u = db.users.find((x) => x.email.toLowerCase() === String(email).trim().toLowerCase() && x.password === password);
  if (!u) return null;
  try { localStorage.setItem(SKEY, u.id); } catch { /* privémodus */ }
  sessionId = u.id;
  return u;
}
export async function logout() {
  sessionId = null;
  if (REMOTE) { try { await remote.removePush(); await remote.signOut(); } catch { /* */ } db = emptyDb(); snap = null; return; }
  try { localStorage.removeItem(SKEY); } catch { /* */ }
}
export function me() {
  if (!REMOTE && !sessionId) { try { sessionId = localStorage.getItem(SKEY); } catch { /* */ } }
  return db.users.find((u) => u.id === sessionId) || null;
}
/** Accounts uit het demo-bestand hebben geen status en gelden als goedgekeurd. */
export const isActive = (u) => !!u && (u.status ?? ST.OK) === ST.OK;
export const isManager = (u = me()) => !!u && u.role === 'manager' && isActive(u);
export async function changePassword(password) { if (REMOTE) await remote.updatePassword(password); }

// ---------- Medewerkers ----------
export const users = () => db.users.filter(isActive).sort((a, b) => a.name.localeCompare(b.name, 'nl'));
export const employees = () => users().filter((u) => u.role === 'medewerker');
export const user = (id) => db.users.find((u) => u.id === id);
export const userName = (id) => user(id)?.name ?? 'Onbekend';
// Voornamen vergelijken zonder hoofdletters en accenten: "Bjorn" en "Björn" zijn dezelfde voornaam.
const firstName = (n) => String(n || '').trim().split(/\s+/)[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Sleutel van de persoon bij een regel: het account, of de voornaam zolang er nog geen account is. */
export const personKey = (e) => e.userId || (e.personName ? `n:${firstName(e.personName)}` : null);
/** Naam bij een dienst: het account, of de voornaam uit het rooster zolang er nog geen account is gekoppeld. */
export const displayName = (s) => (s.userId ? userName(s.userId) : s.personName || 'Onbekend');

// ---- Diensten op voornaam (nog geen account) ----
/** Diensten + onbeschikbare dagen die onder deze voornaam staan zonder account. */
function unlinkedItems(name) {
  const fn = firstName(name);
  return {
    shifts: db.shifts.filter((s) => !s.userId && s.personName && firstName(s.personName) === fn),
    unav: db.unavailability.filter((r) => !r.userId && r.personName && firstName(r.personName) === fn),
  };
}
/** Wat gebeurt er als dit account wordt goedgekeurd? Zelfde regel als de database: alleen koppelen bij een unieke voornaam. */
export function accountLinkInfo(u) {
  const fn = firstName(u.name);
  const other = db.users.find((x) => x.id !== u.id && isActive(x) && firstName(x.name) === fn) || null;
  const { shifts, unav } = unlinkedItems(u.name);
  return { shifts: other ? 0 : shifts.length, unav: other ? 0 : unav.length, other };
}
/** Voornamen in het rooster zonder account (voor de manager). */
export function unlinkedNames() {
  const m = new Map();
  const add = (n, key) => { const k = firstName(n); const e = m.get(k) || { name: n.trim(), shifts: 0, unav: 0 }; e[key]++; m.set(k, e); };
  db.shifts.forEach((s) => { if (!s.userId && s.personName) add(s.personName, 'shifts'); });
  db.unavailability.forEach((r) => { if (!r.userId && r.personName) add(r.personName, 'unav'); });
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
}
/** Koppelt alles zonder account aan het goedgekeurde account met dezelfde (unieke) voornaam. Geeft het aantal diensten terug. */
function linkRosterNames() {
  const groups = {};
  for (const u of db.users.filter(isActive)) (groups[firstName(u.name)] ||= []).push(u);
  let n = 0;
  for (const s of db.shifts) {
    const g = !s.userId && s.personName ? groups[firstName(s.personName)] : null;
    if (g && g.length === 1) { s.userId = g[0].id; s.personName = null; n++; }
  }
  for (const r of [...db.unavailability, ...db.recurring]) {
    const g = !r.userId && r.personName ? groups[firstName(r.personName)] : null;
    if (g && g.length === 1) { r.userId = g[0].id; r.personName = null; }
  }
  return n;
}

export async function saveUser(data) {
  const email = data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === email && u.id !== data.id)) return { ok: false, error: 'Dit e-mailadres is al in gebruik.' };
  const dept = data.role === 'manager' ? null : data.dept;
  if (REMOTE) {
    try {
      await remote.manageUsers(data.id ? 'update' : 'create', { id: data.id, name: data.name.trim(), email, role: data.role, dept, password: data.password || undefined });
      await reload(); emit();
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  }
  if (data.id) {
    const u = user(data.id);
    Object.assign(u, { name: data.name.trim(), email, role: data.role, dept });
    if (data.password) u.password = data.password;
  } else {
    db.users.push({ id: uid(), name: data.name.trim(), email, password: data.password, role: data.role, dept });
  }
  linkRosterNames();
  commit();
  return { ok: true };
}
export async function deleteUser(id) {
  if (REMOTE) {
    try { await remote.manageUsers('delete', { id }); await reload(); emit(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  }
  db.users = db.users.filter((u) => u.id !== id);
  db.shifts = db.shifts.filter((s) => s.userId !== id);
  db.recurring = db.recurring.filter((r) => r.userId !== id);
  db.unavailability = db.unavailability.filter((r) => r.userId !== id);
  db.swaps = db.swaps.filter((r) => r.fromUser !== id && r.toUser !== id && db.shifts.some((s) => s.id === r.shiftId));
  db.entries = db.entries.filter((e) => e.userId !== id);
  db.notifications = db.notifications.filter((n) => n.userId !== id);
  commit();
  return { ok: true };
}

// ---------- Aanmelden en accounts goedkeuren (Supabase-modus) ----------
/** Maakt een account aan. Het account is pas bruikbaar nadat een bedrijfsmanager het goedkeurt. */
export async function signUp(name, email, password) {
  if (!REMOTE) throw new Error('Aanmelden kan alleen met Supabase.');
  const r = await remote.signUp(name.trim(), email.trim(), password);
  if (!r.id) return { confirmEmail: true }; // Supabase vraagt eerst om e-mailbevestiging
  sessionId = r.id;
  await reload();
  remote.sendPush().catch(() => {}); // de databasetrigger heeft de managers al een melding gegeven
  return { pending: true };
}
export function decideAccount(id, approve, { dept = null, role = 'medewerker', note = '' } = {}) {
  const u = user(id);
  if (!u || u.status !== ST.WACHT) return;
  u.status = approve ? ST.OK : ST.NEE; u.decidedAt = Date.now(); u.decidedBy = me().id; u.managerNote = (note || '').trim();
  let linked = 0;
  if (approve) {
    u.role = role; u.dept = role === 'manager' ? null : dept;
    linked = accountLinkInfo(u).shifts; // vóór het koppelen tellen
    // Supabase: de databasetrigger koppelt de diensten; daarna laden we de nieuwe stand (zie flush).
    if (REMOTE) reloadAfterFlush = true; else linkRosterNames();
  }
  notify(id, approve ? `Je account is goedgekeurd. Welkom bij Rooster De Haen!${linked ? ` We hebben ${linked} diensten uit het rooster aan je gekoppeld.` : ''}` : `Je aanmelding is afgewezen.${suffix(note)}`, '#/diensten');
  commit();
}

// ---------- Pushmeldingen (Supabase-modus) ----------
/** 'unsupported' | 'not-configured' | 'needs-install' (iOS: eerst op beginscherm) | 'blocked' | 'on' | 'off' */
export async function pushStatus() {
  if (!REMOTE) return 'unsupported';
  if (!config.VAPID_PUBLIC_KEY) return 'not-configured'; // sleutel nog niet ingesteld: kaart verbergen
  return remote.pushStatus();
}
export async function enablePush() { await remote.enablePush(config.VAPID_PUBLIC_KEY); }
export async function disablePush() { await remote.disablePush(); }

// ---------- Meldingsvoorkeuren en werkherinnering ----------
/** Standaard (niets ingesteld): alle meldingen aan, werkherinnering op de dag zelf om 09:00. */
export const DEFAULT_PREFS = Object.freeze({
  rooster: true, ruilen: true, beschikbaarheid: true, uren: true, goedkeuringen: true,
  herinnering: true, herinneringWanneer: 'dag', herinneringTijd: '09:00', herinneringUren: 1,
});
/** { available, prefs } – available is false als de database de voorkeuren nog niet kent (migratie 009). */
export async function notificationPrefs() {
  const u = me();
  if (!u) return { available: false, prefs: { ...DEFAULT_PREFS } };
  if (REMOTE) {
    const r = await remote.getPrefs(u.id);
    return r ? { available: true, prefs: { ...DEFAULT_PREFS, ...r } } : { available: false, prefs: { ...DEFAULT_PREFS } };
  }
  return { available: true, prefs: { ...DEFAULT_PREFS, ...(db.prefs?.[u.id] || {}) } };
}
export async function saveNotificationPrefs(prefs) {
  const u = me();
  if (!u) return;
  const clean = Object.fromEntries(Object.keys(DEFAULT_PREFS).map((k) => [k, prefs[k] ?? DEFAULT_PREFS[k]]));
  if (REMOTE) { await remote.savePrefs(u.id, clean); return; }
  db.prefs = { ...(db.prefs || {}), [u.id]: clean };
  commit();
}

// ---------- Meldingen ----------
function notify(userId, text, link = '') {
  if (!userId || userId === me()?.id) return;
  db.notifications.push({ id: uid(), userId, text, link, createdAt: Date.now(), read: false });
}
function notifyManagers(text, link) { db.users.filter((u) => u.role === 'manager' && isActive(u)).forEach((m) => notify(m.id, text, link)); }
export const notificationsFor = (userId) => db.notifications.filter((n) => n.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
export const unreadCount = (userId) => db.notifications.filter((n) => n.userId === userId && !n.read).length;
export function markRead(id) { const n = db.notifications.find((x) => x.id === id); if (n && !n.read) { n.read = true; commit(); } }
export function markAllRead(userId) { db.notifications.forEach((n) => { if (n.userId === userId) n.read = true; }); commit(); }

// ---------- Diensten ----------
export const shift = (id) => db.shifts.find((s) => s.id === id);
export const byStart = (a, b) => (a.allDay === b.allDay ? 0 : a.allDay ? -1 : 1) || toMin(a.start || '00:00') - toMin(b.start || '00:00') || displayName(a).localeCompare(displayName(b), 'nl');

function derivedUnav(r, date) {
  return { id: `onb:${r.id}:${date}`, derived: true, unavId: r.id, type: 'onbeschikbaar', date, userId: r.userId, personName: r.personName || null, allDay: r.allDay, start: r.start, end: r.end, note: r.reason || '', description: '' };
}
/** Dienst op id; ook de afgeleide onbeschikbaarheids-regels ("onb:<id>:<datum>"). */
export function entryById(id) {
  if (!String(id).startsWith('onb:')) return shift(id);
  const [, rid, date] = id.split(':');
  const r = db.unavailability.find((x) => x.id === rid);
  return r ? derivedUnav(r, date) : null;
}
/** Alle regels van een dag: diensten + goedgekeurde onbeschikbaarheid. */
export function dayEntries(date) {
  const list = db.shifts.filter((s) => s.date === date);
  for (const r of db.unavailability) if (r.status === ST.OK && r.dates.includes(date)) list.push(derivedUnav(r, date));
  return list.sort(byStart);
}
/** Diensten met een begintijd maar zonder eindtijd: de manager moet die nog invullen (oudste eerst). */
export const missingEnd = () => db.shifts.filter((s) => noEnd(s) && s.type !== 'beschikbaar' && s.type !== 'onbeschikbaar').sort((a, b) => a.date.localeCompare(b.date) || displayName(a).localeCompare(displayName(b), 'nl'));
/** Alle regels van een periode (van t/m tot), per dag; voor de week- en maandweergave. */
export function rangeEntries(from, to) {
  const map = new Map();
  const push = (e) => { if (!map.has(e.date)) map.set(e.date, []); map.get(e.date).push(e); };
  for (const s of db.shifts) if (s.date >= from && s.date <= to) push(s);
  for (const r of db.unavailability) if (r.status === ST.OK) for (const d of r.dates) if (d >= from && d <= to) push(derivedUnav(r, d));
  return map;
}
/** Alle eigen regels (zonder agenda), chronologisch. */
export function entriesOfUser(userId) {
  const list = db.shifts.filter((s) => s.userId === userId && s.type !== 'agenda');
  for (const r of db.unavailability) if (r.userId === userId && r.status === ST.OK) r.dates.forEach((d) => list.push(derivedUnav(r, d)));
  return list.sort((a, b) => a.date.localeCompare(b.date) || byStart(a, b));
}
export const shiftsOfUser = (userId, types = WORK_TYPES) => db.shifts.filter((s) => s.userId === userId && types.includes(s.type)).sort((a, b) => a.date.localeCompare(b.date) || byStart(a, b));

/** Goedgekeurde onbeschikbaarheid/onbeschikbaar-diensten die botsen met een tijdvak. */
export function unavailabilityConflicts(userId, date, start, end, ignoreShiftId = null) {
  const out = [];
  for (const r of db.unavailability) {
    if (r.userId !== userId || r.status !== ST.OK || !r.dates.includes(date)) continue;
    if (r.allDay || overlaps(start, end, r.start, r.end)) out.push(r.allDay ? 'de hele dag' : `${r.start} - ${r.end}`);
  }
  for (const s of db.shifts) {
    if (s.userId === userId && s.date === date && s.type === 'onbeschikbaar' && s.id !== ignoreShiftId && (s.allDay || overlaps(start, end, s.start, endOf(s)))) out.push(s.allDay ? 'de hele dag' : shiftTime(s));
  }
  return out;
}
/** Andere (werk)dienst van dezelfde persoon die overlapt. */
export function overlappingShift(userId, date, start, end, ignoreIds = []) {
  return db.shifts.find((s) => s.userId === userId && s.date === date && WORK_TYPES.includes(s.type) && !ignoreIds.includes(s.id) && overlaps(start, end, s.start, endOf(s)));
}

/**
 * Dienst opslaan. Vaste dienst: data.recurring = true maakt (of behoudt) een wekelijkse reeks vanaf deze dag.
 * Bij een dienst die al in een reeks zit: data.scope 'one' wijzigt alleen deze dienst, 'following' ook alle volgende
 * weken. Zet je "vast" uit bij een dienst uit een reeks, dan stopt de reeks vanaf deze dag (deze dienst blijft staan).
 */
export function saveShift(data) {
  const isNew = !data.id;
  const s = isNew ? { id: uid() } : shift(data.id);
  const before = isNew ? null : { ...s };
  Object.assign(s, {
    date: data.date, type: data.type, userId: data.type === 'agenda' ? null : data.userId || null,
    personName: data.type === 'agenda' || data.userId ? null : data.personName || null,
    start: data.allDay ? '' : data.start, end: data.allDay || data.untilClose ? '' : data.end, untilClose: !!data.untilClose && !data.allDay,
    allDay: !!data.allDay, note: (data.note || '').trim(), description: (data.description || '').trim(),
    brk: WORK_TYPES.includes(data.type) && !data.allDay ? Math.max(0, Math.round(Number(data.brk) || 0)) : 0, // pauze (min), alleen bij werkdiensten
  });
  if (isNew) db.shifts.push(s);

  let vast = '';
  if (data.recurring && recurringSupported()) {
    if (!s.recurringId) { // nieuwe reeks vanaf deze dag
      const r = { id: uid(), weekday: isoWeekday(s.date), ...pick(s), startsOn: s.date, endsOn: null, active: true };
      db.recurring.push(r);
      s.recurringId = r.id;
      vast = ` (vaste dienst, ${recurringLabel(r.weekday)})`;
      afterRecurringChange();
    } else if (data.scope === 'following' && before.date === s.date) { // sjabloon en alle volgende weken bijwerken
      const r = recurringOf(s.recurringId);
      if (r) {
        Object.assign(r, pick(s));
        for (const x of db.shifts) if (x.recurringId === r.id && x.date > s.date) Object.assign(x, pick(s));
        vast = ` (vaste dienst, ${recurringLabel(r.weekday)})`;
        afterRecurringChange();
      }
    }
  } else if (!data.recurring && s.recurringId) { // niet meer vast: reeks stopt vanaf deze dag, deze dienst blijft staan
    const r = recurringOf(s.recurringId);
    if (r) { endSeries(r, s.date); removeShifts((x) => x.recurringId === r.id && x.date > s.date); }
    s.recurringId = null;
  }

  if (s.userId) {
    const tijd = s.allDay ? 'hele dag' : shiftTime(s);
    if (isNew) notify(s.userId, `Nieuwe dienst op ${fmtLong(s.date)}: ${tijd}${vast}`, '#/diensten');
    else {
      if (before.userId && before.userId !== s.userId) notify(before.userId, `Je dienst op ${fmtLong(before.date)} is vervallen.`, '#/diensten');
      notify(s.userId, `Dienst gewijzigd: ${fmtLong(s.date)}, ${tijd}${vast}`, '#/diensten');
    }
  }
  commit();
  return s;
}
/** Na een nieuwe/gewijzigde reeks: de komende weken laten aanmaken. */
function afterRecurringChange() {
  if (REMOTE) materializeAfterFlush = true; else materializeRecurring();
}
/**
 * Dienst verwijderen. Bij een vaste dienst: scope 'one' = alleen deze dag (de reeks blijft bestaan, deze dag wordt
 * overgeslagen), 'following' = deze en alle volgende weken (de reeks stopt). removeHours: verwijder ook de ingevoerde
 * uren van die dag (als er geen andere dienst van die persoon overblijft).
 */
export function deleteShift(id, scope = 'one', { removeHours = false } = {}) {
  const s = shift(id);
  if (!s) return;
  if (removeHours) { const e = hoursLinkedTo(s); if (e) removeEntry(e, 'de bedrijfsmanager'); }
  const r = s.recurringId ? recurringOf(s.recurringId) : null;
  if (s.userId) {
    notify(s.userId, r && scope === 'following'
      ? `Je vaste dienst (${recurringLabel(r.weekday)}, ${shiftTime(s)}) is gestopt vanaf ${fmtLong(s.date)}.`
      : `Je dienst op ${fmtLong(s.date)} (${shiftTime(s)}) is verwijderd.`, '#/diensten');
  }
  if (r && scope === 'following') {
    endSeries(r, s.date);
    removeShifts((x) => x.recurringId === r.id && x.date >= s.date);
  } else {
    if (r) db.skips.push({ id: uid(), recurringId: r.id, date: s.date });
    removeShifts((x) => x.id === id);
  }
  commit();
}

// ---------- Vaste diensten (elke week herhaald) ----------
// Een vaste dienst is een sjabloon (db.recurring). De echte diensten worden voor de komende 12 weken aangemaakt
// (demo: hier; Supabase: door materialize_recurring() in de database) en verwijzen via recurringId naar het sjabloon,
// zodat ze gewoon geruild, aangepast en voor uren gebruikt kunnen worden.
const HORIZON_WEEKS = 12;
/** Maandag = 1 ... zondag = 7 */
export const isoWeekday = (date) => ((parse(date).getDay() + 6) % 7) + 1;
export const recurringSupported = () => !REMOTE || !!remote?.supportsRecurring();
export const breaksSupported = () => !REMOTE || !!remote?.supportsBreaks();
export const recurringOf = (id) => db.recurring.find((r) => r.id === id);
/** "elke woensdag" */
export const recurringLabel = (weekday) => `elke ${DAGEN[weekday % 7].toLowerCase()}`;
export const recurringList = () => db.recurring.filter((r) => r.active && (!r.endsOn || r.endsOn >= today()))
  .sort((a, b) => a.weekday - b.weekday || (a.start || '').localeCompare(b.start || '') || displayName(a).localeCompare(displayName(b), 'nl'));
/** Haalt na het inloggen de vaste diensten van de komende weken op (Supabase) en ververst als er iets bij is gekomen. */
function syncRecurring() {
  if (!REMOTE) return;
  remote.materialize().then((n) => { if (n) refresh(); }).catch(() => {});
}
const FIELDS = ['type', 'userId', 'personName', 'start', 'end', 'untilClose', 'allDay', 'description', 'note', 'brk'];
const pick = (o) => Object.fromEntries(FIELDS.map((k) => [k, o[k]]));
/** Maakt de diensten van alle actieve vaste diensten aan voor vandaag t/m 12 weken vooruit (alleen demo-modus). */
export function materializeRecurring(weeks = HORIZON_WEEKS) {
  if (REMOTE) return 0;
  const end = addDays(today(), weeks * 7);
  let n = 0;
  for (const r of db.recurring) {
    if (!r.active) continue;
    for (let d = r.startsOn > today() ? r.startsOn : today(); d <= end; d = addDays(d, 1)) {
      if (isoWeekday(d) !== r.weekday) continue;
      if (r.endsOn && d > r.endsOn) break;
      if (db.skips.some((k) => k.recurringId === r.id && k.date === d) || db.shifts.some((s) => s.recurringId === r.id && s.date === d)) continue;
      db.shifts.push({ id: uid(), date: d, ...pick(r), recurringId: r.id });
      n++;
    }
  }
  return n;
}
function removeShifts(pred) {
  const gone = new Set(db.shifts.filter(pred).map((s) => s.id));
  db.shifts = db.shifts.filter((s) => !gone.has(s.id));
  db.swaps = db.swaps.filter((r) => !gone.has(r.shiftId) && !gone.has(r.swapShiftId));
}
/** Laat een reeks eindigen vóór `date` en verwijdert de diensten uit die reeks vanaf `date` (of na `date` als keepFrom). */
function endSeries(r, date) {
  r.endsOn = addDays(date, -1);
  if (r.endsOn < r.startsOn) r.active = false;
}
/**
 * Een vaste dienst wijzigen (manager). De wijziging geldt voor alle diensten uit de reeks van vandaag af; wat al geweest is
 * blijft zoals het was. Verplaats je de reeks naar een andere weekdag, dan worden de komende diensten opnieuw aangemaakt.
 */
export function updateRecurring(id, data) {
  const r = recurringOf(id);
  if (!r) return false;
  const before = { ...r };
  const agenda = data.type === 'agenda';
  Object.assign(r, {
    weekday: Number(data.weekday), type: data.type,
    userId: agenda ? null : data.userId || null, personName: agenda || data.userId ? null : data.personName || null,
    start: data.allDay ? '' : data.start, end: data.allDay || data.untilClose ? '' : data.end, untilClose: !!data.untilClose && !data.allDay,
    allDay: !!data.allDay, description: (data.description || '').trim(), note: (data.note || '').trim(),
    brk: WORK_TYPES.includes(data.type) && !data.allDay ? Math.max(0, Math.round(Number(data.brk) || 0)) : 0,
  });
  const t = today();
  if (r.weekday !== before.weekday) {
    removeShifts((s) => s.recurringId === id && s.date >= t);
    db.skips = db.skips.filter((k) => !(k.recurringId === id && k.date >= t));
    afterRecurringChange();
  } else {
    for (const s of db.shifts) if (s.recurringId === id && s.date >= t) Object.assign(s, pick(r));
  }
  if (before.userId && before.userId !== r.userId) notify(before.userId, `Je vaste dienst (${recurringLabel(before.weekday)}, ${shiftTime(before)}) is gestopt.`, '#/diensten');
  if (r.userId) notify(r.userId, `Je vaste dienst is gewijzigd: ${recurringLabel(r.weekday)}, ${shiftTime(r)}${r.brk ? `, pauze ${r.brk} min` : ''}.`, '#/diensten');
  commit();
  return true;
}
/** Stopt een vaste dienst: de diensten van vandaag en later verdwijnen, het verleden blijft staan. */
export function stopRecurring(id) {
  const r = recurringOf(id);
  if (!r) return;
  endSeries(r, today());
  r.active = false;
  removeShifts((s) => s.recurringId === id && s.date >= today());
  const who = r.userId;
  if (who) notify(who, `Je vaste dienst (${recurringLabel(r.weekday)}, ${shiftTime(r)}) is gestopt.`, '#/diensten');
  commit();
}

// ---------- Onbeschikbaarheid ----------
export const unavailabilityOf = (userId) => db.unavailability.filter((r) => r.userId === userId).sort((a, b) => b.submittedAt - a.submittedAt);
export function addUnavailability({ userId, dates, allDay, start, end, reason }) {
  const r = { id: uid(), userId, dates: [...new Set(dates)].sort(), allDay, start: allDay ? '' : start, end: allDay ? '' : end, reason: (reason || '').trim(), status: ST.WACHT, submittedAt: Date.now(), decidedAt: null, decidedBy: null, managerNote: '' };
  db.unavailability.push(r);
  notifyManagers(`${userName(userId)} vraagt onbeschikbaarheid aan (${fmtDateRanges(r.dates)}).`, '#/goedkeuringen/onbeschikbaarheid');
  if (REMOTE) reloadAfterFlush = true; // het volgnummer komt uit de database
  commit();
  return r;
}
/**
 * Volgnummer van een verzoek om vrij per dag (vanaf vandaag): "jij bent de 3e die op deze dag vrij vraagt".
 * Volgorde = tijdstip van indienen; afgewezen aanvragen tellen niet mee. Manager en demo rekenen het zelf uit; een
 * medewerker krijgt het uit de database (die de aanvragen van collega's niet laat zien).
 */
export function requestRanks(r) {
  if (r.status === ST.NEE) return [];
  const complete = !REMOTE || isManager();
  const out = [];
  for (const d of [...r.dates].filter((x) => x >= today()).sort()) {
    if (complete) {
      const list = db.unavailability.filter((x) => x.status !== ST.NEE && x.dates.includes(d)).sort((a, b) => a.submittedAt - b.submittedAt || (a.id < b.id ? -1 : 1));
      const i = list.findIndex((x) => x.id === r.id);
      if (i >= 0) out.push({ date: d, rank: i + 1, total: list.length });
    } else {
      const k = (db.dayRequests || []).find((x) => x.requestId === r.id && x.date === d) || (db.ranks || []).find((x) => x.requestId === r.id && x.date === d);
      if (k) out.push({ date: d, rank: k.rank, total: k.total });
    }
  }
  return out;
}
const reqName = (x) => (x.userId ? userName(x.userId) : x.personName || 'Onbekend');
/** Wie vroeg er op deze dag vrij? Op volgorde van indienen, zonder afgewezen aanvragen: [{ rank, name, status, isMe, requestId }]. */
export function dayWho(date) {
  if (!REMOTE || isManager()) {
    const mine = me()?.id;
    return db.unavailability.filter((x) => x.status !== ST.NEE && x.dates.includes(date))
      .sort((a, b) => a.submittedAt - b.submittedAt || (a.id < b.id ? -1 : 1))
      .map((x, i) => ({ date, rank: i + 1, name: reqName(x), status: x.status, isMe: x.userId === mine, requestId: x.id }));
  }
  return (db.dayRequests || []).filter((x) => x.date === date).sort((a, b) => a.rank - b.rank);
}
/** Per dag (vanaf vandaag) van een verzoek: wie er die dag allemaal vrij vroeg. */
export function requestWho(r) {
  if (r.status === ST.NEE) return [];
  return [...r.dates].filter((d) => d >= today()).sort().map((d) => ({ date: d, list: dayWho(d) })).filter((x) => x.list.some((y) => y.requestId === r.id));
}
/** Wie heeft er op deze dagen al vrij gevraagd (zonder mijzelf)? Voor het aanvraagformulier: { datum: [{ rank, name, status }] }. */
export async function dayRequestsFor(dates) {
  if (REMOTE && !isManager()) {
    try { const m = await remote.dayRequestsFor(dates); if (m) { Object.keys(m).forEach((d) => { m[d] = m[d].filter((x) => !x.isMe); }); return m; } } catch { /* val terug */ }
    return {};
  }
  return Object.fromEntries(dates.map((d) => [d, dayWho(d).filter((x) => !x.isMe)]));
}
export function withdrawUnavailability(id) { db.unavailability = db.unavailability.filter((r) => r.id !== id); commit(); }
/** Diensten van een persoon op de gevraagde dagen (voor de waarschuwing bij goedkeuren). */
export function shiftsOnDates(userId, dates, allDay, start, end) {
  return db.shifts.filter((s) => s.userId === userId && dates.includes(s.date) && WORK_TYPES.includes(s.type) && (allDay || overlaps(start, end, s.start, endOf(s))));
}
function decide(rec, approve, note) {
  rec.status = approve ? ST.OK : ST.NEE; rec.decidedAt = Date.now(); rec.decidedBy = me().id; rec.managerNote = (note || '').trim();
}
const suffix = (note) => (note && note.trim() ? ` Opmerking: ${note.trim()}` : '');
export function decideUnavailability(id, approve, note) {
  const r = db.unavailability.find((x) => x.id === id);
  if (!r || r.status !== ST.WACHT) return;
  decide(r, approve, note);
  notify(r.userId, `Je onbeschikbaarheid (${fmtDateRanges(r.dates)}) is ${approve ? 'goedgekeurd' : 'afgewezen'}.${suffix(note)}`, '#/beschikbaarheid');
  commit();
}

// ---------- Ruilen ----------
export const swaps = () => db.swaps;
export const swapFor = (shiftId) => db.swaps.find((r) => r.shiftId === shiftId && (r.status === SWAP.OFFER || r.status === SWAP.ACCEPTED));
export function createSwap({ shiftId, toUser, swapShiftId, note }) {
  const s = shift(shiftId);
  if (!s || swapFor(shiftId)) return { ok: false, error: 'Voor deze dienst loopt al een ruilverzoek.' };
  const r = { id: uid(), shiftId, fromUser: s.userId, toUser: toUser || null, swapShiftId: swapShiftId || null, note: (note || '').trim(), status: SWAP.OFFER, createdAt: Date.now(), acceptedAt: null, decidedAt: null, decidedBy: null, managerNote: '' };
  db.swaps.push(r);
  if (r.toUser) notify(r.toUser, `${userName(r.fromUser)} wil een dienst met je ruilen (${fmtLong(s.date)}).`, '#/ruilen');
  else db.users.filter((u) => isActive(u) && u.role === 'medewerker' && u.id !== r.fromUser).forEach((u) => notify(u.id, `${userName(r.fromUser)} biedt een dienst aan op ${fmtLong(s.date)} (${shiftTime(s)}).`, '#/ruilen'));
  commit();
  return { ok: true };
}
/** Collega accepteert (bij een open aanbod: neemt over). Daarna gaat het verzoek naar de manager. */
export function acceptSwap(id, userId) {
  const r = db.swaps.find((x) => x.id === id);
  if (!r || r.status !== SWAP.OFFER) return { ok: false, error: 'Dit verzoek is niet meer beschikbaar.' };
  const s = shift(r.shiftId);
  if (!s) return { ok: false, error: 'De dienst bestaat niet meer.' };
  const clash = overlappingShift(userId, s.date, s.start, endOf(s), [r.swapShiftId].filter(Boolean));
  if (clash) return { ok: false, error: `Je hebt al een dienst op ${fmtLong(s.date)} (${shiftTime(clash)}).` };
  if (unavailabilityConflicts(userId, s.date, s.start, endOf(s)).length) return { ok: false, error: 'Je hebt jezelf op die dag onbeschikbaar gemeld.' };
  r.toUser = userId; r.status = SWAP.ACCEPTED; r.acceptedAt = Date.now();
  notify(r.fromUser, `${userName(userId)} heeft je ruilverzoek geaccepteerd. De bedrijfsmanager moet het nog goedkeuren.`, '#/ruilen');
  notifyManagers(`${userName(r.fromUser)} en ${userName(userId)} willen diensten ruilen (${fmtLong(s.date)}).`, '#/goedkeuringen/ruilverzoeken');
  commit();
  return { ok: true };
}
export function declineSwap(id, userId) {
  const r = db.swaps.find((x) => x.id === id);
  if (!r || r.status !== SWAP.OFFER) return;
  r.status = SWAP.NEE; r.decidedAt = Date.now(); r.decidedBy = userId; r.managerNote = 'Geweigerd door collega';
  notify(r.fromUser, `${userName(userId)} heeft je ruilverzoek geweigerd.`, '#/ruilen');
  commit();
}
export function withdrawSwap(id) { db.swaps = db.swaps.filter((r) => r.id !== id); commit(); }
export function decideSwap(id, approve, note) {
  const r = db.swaps.find((x) => x.id === id);
  if (!r || r.status !== SWAP.ACCEPTED) return { ok: false, error: 'Dit verzoek is al afgehandeld.' };
  const s = shift(r.shiftId);
  const sw = r.swapShiftId ? shift(r.swapShiftId) : null;
  if (approve) {
    if (!s || s.userId !== r.fromUser || (r.swapShiftId && (!sw || sw.userId !== r.toUser))) {
      return { ok: false, error: 'Het rooster is intussen gewijzigd. Wijs dit verzoek af.' };
    }
    s.userId = r.toUser; // pas nu wordt het rooster aangepast
    if (sw) sw.userId = r.fromUser;
  }
  r.status = approve ? SWAP.OK : SWAP.NEE; r.decidedAt = Date.now(); r.decidedBy = me().id; r.managerNote = (note || '').trim();
  const tekst = `Het ruilverzoek voor ${s ? fmtLong(s.date) : 'een dienst'} is ${approve ? 'goedgekeurd. Het rooster is aangepast' : 'afgewezen'}.${suffix(note)}`;
  notify(r.fromUser, tekst, '#/ruilen'); notify(r.toUser, tekst, '#/ruilen');
  commit();
  return { ok: true };
}

// ---------- Uren ----------
export const entryFor = (userId, date) => db.entries.find((e) => e.userId === userId && e.date === date);
export const entriesBetween = (userId, from, to) => db.entries.filter((e) => e.userId === userId && e.date >= from && e.date <= to);
/**
 * Geroosterde tijden van een dag (meerdere diensten → één blok van eerste begin tot laatste eind).
 * Bij een dienst "tot sluit" of zonder eindtijd is de eindtijd niet bekend: end = null en net = 0.
 */
export function scheduleFor(userId, date) {
  const sh = db.shifts.filter((s) => s.userId === userId && s.date === date && WORK_TYPES.includes(s.type) && !s.allDay).sort(byStart);
  if (!sh.length) return null;
  const first = toMin(sh[0].start);
  const missing = sh.some(noEnd);
  const open = missing || sh.some((s) => s.untilClose);
  const last = Math.max(...sh.map((s) => toMin(s.start) + span(s.start, endOf(s))));
  const brk = sh.reduce((a, s) => a + (s.brk || 0), 0);
  return { start: sh[0].start, end: open ? null : fromMin(last), untilClose: open, noEnd: missing, brk, net: open ? 0 : Math.max(0, last - first - brk), shifts: sh };
}
/**
 * Uren invoeren. Gelijk aan het rooster (begin- en eindtijd) → automatisch goedgekeurd (als de manager dat toestaat);
 * de pauze telt niet mee voor die vergelijking omdat een pauze de uren alleen kan verlagen.
 * Een dienst "tot sluit" heeft geen vaste eindtijd en gaat dus altijd ter goedkeuring naar de manager.
 */
export function saveEntry({ userId, date, start, end, brk = 0 }) {
  const sched = scheduleFor(userId, date);
  const same = !!sched && sched.end !== null && sched.start === start && sched.end === end;
  const auto = same && db.settings.autoApproveHours;
  let e = entryFor(userId, date);
  if (!e) { e = { id: uid(), userId, date }; db.entries.push(e); }
  Object.assign(e, { start, end, brk: Math.max(0, Math.round(Number(brk) || 0)), status: auto ? ST.OK : ST.WACHT, auto, submittedAt: Date.now(), decidedAt: auto ? Date.now() : null, decidedBy: null, managerNote: '' });
  if (!auto) notifyManagers(`${userName(userId)} heeft uren ingevoerd voor ${fmtLong(date)}${sched ? (sched.untilClose ? ' (dienst tot sluit)' : ' die afwijken van het rooster') : ' zonder ingeroosterde dienst'}.`, '#/goedkeuringen/uren');
  commit();
  return e;
}
/** Uren verwijderen. Doet de bedrijfsmanager dat bij een ander, dan krijgt die medewerker een melding. */
export function deleteEntry(id) {
  const e = db.entries.find((x) => x.id === id);
  if (!e) return;
  removeEntry(e, 'de bedrijfsmanager');
  commit();
}
function removeEntry(e, door) {
  db.entries = db.entries.filter((x) => x.id !== e.id);
  if (e.userId !== me()?.id) notify(e.userId, `Je uren van ${fmtLong(e.date)} (${netMinutes(e.start, e.end, e.brk) ? `${Math.floor(netMinutes(e.start, e.end, e.brk) / 60)}:${String(netMinutes(e.start, e.end, e.brk) % 60).padStart(2, '0')} u` : 'uren'}) zijn verwijderd door ${door}.`, '#/uren');
}
/**
 * De ingevoerde uren die bij het verwijderen van deze dienst mogelijk ook weg moeten: de uren van die persoon op die
 * dag, als er die dag geen andere dienst van hem of haar overblijft.
 */
export function hoursLinkedTo(s) {
  if (!s.userId || !WORK_TYPES.includes(s.type)) return null;
  const e = entryFor(s.userId, s.date);
  if (!e) return null;
  const other = db.shifts.some((x) => x.id !== s.id && x.userId === s.userId && x.date === s.date && WORK_TYPES.includes(x.type));
  return other ? null : e;
}
export function decideEntry(id, approve, note) {
  const e = db.entries.find((x) => x.id === id);
  if (!e || e.status !== ST.WACHT) return;
  decide(e, approve, note); e.auto = false;
  notify(e.userId, `Je uren van ${fmtLong(e.date)} zijn ${approve ? 'goedgekeurd' : 'afgewezen'}.${suffix(note)}`, '#/uren');
  commit();
}
/** Gewerkte uren (ingevoerde en goedgekeurde uren) van één persoon in een periode, met het gepland aantal uren ter vergelijking. */
export function hoursSummary(userId, from, to) {
  const t = today();
  const r = { worked: 0, pending: 0, planned: 0, days: 0, missing: 0 };
  for (const e of db.entries) {
    if (e.userId !== userId || e.date < from || e.date > to) continue;
    const n = netMinutes(e.start, e.end, e.brk);
    if (e.status === ST.OK) { r.worked += n; r.days++; } else if (e.status === ST.WACHT) r.pending += n;
  }
  const seen = new Set();
  for (const s of db.shifts) {
    if (s.userId !== userId || s.date < from || s.date > to || !WORK_TYPES.includes(s.type) || s.allDay || seen.has(s.date)) continue;
    seen.add(s.date);
    r.planned += scheduleFor(userId, s.date)?.net || 0;
    if (s.date < t && !entryFor(userId, s.date)) r.missing++; // dienst geweest, nog geen uren ingevoerd
  }
  return r;
}
/** Ingevoerde uren van één persoon in een periode, op datum. */
export const entriesOf = (userId, from, to) => db.entries.filter((e) => e.userId === userId && e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date));
export const settings = () => db.settings;
export function setAutoApprove(on) { db.settings.autoApproveHours = !!on; commit(); }

// ---------- Goedkeuringen (manager) ----------
export const pendingUnavailability = () => db.unavailability.filter((r) => r.status === ST.WACHT).sort((a, b) => a.submittedAt - b.submittedAt);
export const pendingSwaps = () => db.swaps.filter((r) => r.status === SWAP.ACCEPTED).sort((a, b) => a.acceptedAt - b.acceptedAt);
export const pendingEntries = () => db.entries.filter((e) => e.status === ST.WACHT).sort((a, b) => a.submittedAt - b.submittedAt);
export const pendingAccounts = () => db.users.filter((u) => u.status === ST.WACHT).sort((a, b) => (a.requestedAt || 0) - (b.requestedAt || 0));
export const pendingCounts = () => {
  const c = { unav: pendingUnavailability().length, swaps: pendingSwaps().length, entries: pendingEntries().length, accounts: pendingAccounts().length };
  c.total = c.unav + c.swaps + c.entries + c.accounts;
  return c;
};
export const decidedRecently = (kind) => {
  const list = kind === 'unav' ? db.unavailability.filter((r) => r.status !== ST.WACHT)
    : kind === 'swaps' ? db.swaps.filter((r) => r.status === SWAP.OK || (r.status === SWAP.NEE && r.decidedAt && user(r.decidedBy)?.role === 'manager'))
    : kind === 'accounts' ? db.users.filter((u) => u.status === ST.OK || u.status === ST.NEE)
    : db.entries.filter((e) => e.status !== ST.WACHT && !e.auto);
  return list.filter((r) => r.decidedAt).sort((a, b) => b.decidedAt - a.decidedAt).slice(0, 10);
};
