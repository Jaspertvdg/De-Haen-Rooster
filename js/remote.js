// Supabase-laag: inloggen, ophalen en wegschrijven van de tabellen uit supabase/schema.sql.
// store.js houdt de gegevens in het geheugen; deze module vertaalt tussen de app-objecten (camelCase)
// en de database (snake_case) en schrijft alleen de rijen weg die zijn gewijzigd.
import { today, addDays } from './util.js';
import { isStandalone, platform } from './install.js';

const PAGE = 1000; // Supabase geeft standaard maximaal 1000 rijen per aanvraag
const HISTORY_DAYS = 120;

// app-veld → [kolom, soort]; soorten: plain | time (HH:MM ↔ HH:MM:SS, '' ↔ null) | ts (ms ↔ ISO)
const P = (c) => [c, 'plain'], TM = (c) => [c, 'time'], TS = (c) => [c, 'ts'];
// Volgorde = volgorde van schrijven (ouders eerst); verwijderen gaat in omgekeerde volgorde.
export const TABLES = [
  { key: 'recurring', table: 'recurring_shifts', feature: 'recurring', cols: { id: P('id'), weekday: P('weekday'), type: P('type'), userId: P('user_id'), personName: P('person_name'), start: TM('start_time'), end: TM('end_time'), untilClose: P('until_close'), allDay: P('all_day'), description: P('description'), note: P('note'), brk: P('break_min'), startsOn: P('starts_on'), endsOn: P('ends_on'), active: P('active') } },
  { key: 'shifts', table: 'shifts', since: 'date', cols: { id: P('id'), date: P('date'), type: P('type'), userId: P('user_id'), personName: P('person_name'), recurringId: P('recurring_id'), start: TM('start_time'), end: TM('end_time'), untilClose: P('until_close'), allDay: P('all_day'), description: P('description'), note: P('note'), brk: P('break_min') } },
  { key: 'skips', table: 'recurring_skips', feature: 'recurring', cols: { id: P('id'), recurringId: P('recurring_id'), date: P('date') } },
  { key: 'unavailability', table: 'unavailability', cols: { id: P('id'), userId: P('user_id'), personName: P('person_name'), dates: P('dates'), allDay: P('all_day'), start: TM('start_time'), end: TM('end_time'), reason: P('reason'), status: P('status'), submittedAt: TS('submitted_at'), decidedAt: TS('decided_at'), decidedBy: P('decided_by'), managerNote: P('manager_note') } },
  { key: 'swaps', table: 'swap_requests', cols: { id: P('id'), shiftId: P('shift_id'), fromUser: P('from_user'), toUser: P('to_user'), swapShiftId: P('swap_shift_id'), note: P('note'), status: P('status'), createdAt: TS('created_at'), acceptedAt: TS('accepted_at'), decidedAt: TS('decided_at'), decidedBy: P('decided_by'), managerNote: P('manager_note') } },
  { key: 'entries', table: 'time_entries', since: 'date', sinceDays: 400, // gewerkte uren: ruim een jaar terug, voor het maandoverzicht van de manager
     cols: { id: P('id'), userId: P('user_id'), date: P('date'), start: TM('start_time'), end: TM('end_time'), brk: P('break_min'), status: P('status'), auto: P('auto_approved'), submittedAt: TS('submitted_at'), decidedAt: TS('decided_at'), decidedBy: P('decided_by'), managerNote: P('manager_note') } },
  { key: 'notifications', table: 'notifications', newest: 200, cols: { id: P('id'), userId: P('user_id'), text: P('text'), link: P('link'), createdAt: TS('created_at'), read: P('read') } },
];
const PROFILE_COLS = { id: P('id'), name: P('name'), email: P('email'), role: P('role'), dept: P('dept'), status: P('status'), requestedAt: TS('requested_at'), decidedAt: TS('decided_at'), decidedBy: P('decided_by'), managerNote: P('manager_note') };
const PROFILES = { key: 'users', table: 'profiles', cols: PROFILE_COLS };

const conv = {
  plain: { out: (v) => v ?? null, in: (v) => v },
  time: { out: (v) => (v ? v : null), in: (v) => (v ? String(v).slice(0, 5) : '') },
  ts: { out: (v) => (v ? new Date(v).toISOString() : null), in: (v) => (v ? new Date(v).getTime() : null) },
};
export function toRow(cols, obj) {
  const row = {};
  for (const [k, [col, kind]] of Object.entries(cols)) row[col] = conv[kind].out(obj[k]);
  return row;
}
export function fromRow(cols, row) {
  const obj = {};
  for (const [k, [col, kind]] of Object.entries(cols)) obj[k] = conv[kind].in(row[col]);
  return obj;
}

/** Kolommen die per database-migratie erbij zijn gekomen: ontbreekt de migratie, dan laten we ze weg i.p.v. te falen. */
const FEATURE_COLUMNS = { names: ['person_name'], recurring: ['recurring_id'], breaks: ['break_min'] };
const MISSING = /does not exist|could not find|schema cache/i;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.supabase?.createClient) return resolve();
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Supabase-bibliotheek kon niet worden geladen.'));
    document.head.appendChild(s);
  });
}

function niceError(e) {
  const m = String(e?.message || e || '');
  if (/invalid login credentials/i.test(m)) return 'E-mailadres of wachtwoord klopt niet.';
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Geen verbinding met de server. Controleer je internet.';
  if (/user already registered|already been registered/i.test(m)) return 'Dit e-mailadres heeft al een account.';
  if (/signups? not allowed|signup is disabled|signups? .*disabled/i.test(m)) return 'Aanmelden staat uit in Supabase (Authentication → Sign In / Providers).';
  if (/password.*(at least|should be)/i.test(m)) return 'Het wachtwoord is te kort (minstens 6 tekens).';
  if (/row-level security|permission denied|violates/i.test(m)) return 'Dit mag je niet (geen rechten of ongeldige gegevens).';
  return m || 'Onbekende fout.';
}

const mapDayRow = (r) => ({ date: r.date, requestId: r.request_id, rank: r.rank, name: r.name, status: r.status, isMe: !!r.is_me });

function urlB64ToUint8Array(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export async function createRemote({ SUPABASE_URL, SUPABASE_ANON_KEY }) {
  await loadScript('vendor/supabase.js');
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const must = ({ error, data }) => { if (error) throw new Error(niceError(error)); return data; };

  async function fetchAll(table, build) {
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      const data = must(await build(client.from(table).select('*')).range(from, from + PAGE - 1));
      rows.push(...data);
      if (data.length < PAGE) break;
    }
    return rows;
  }

  async function saveSub(sub) {
    const j = sub.toJSON();
    must(await client.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth }));
  }

  // Welke onderdelen kent de database al? (draait pas na het inloggen, want zonder sessie geeft elke tabel "geen toegang")
  let caps = null;
  async function ensureCaps() {
    if (caps) return caps;
    const miss = (r) => !!r.error && MISSING.test(r.error.message || '');
    const [rec, nm, br] = await Promise.all([client.from('recurring_shifts').select('id').limit(1), client.from('shifts').select('person_name').limit(1), client.from('shifts').select('break_min').limit(1)]);
    caps = { recurring: !miss(rec), names: !miss(nm), breaks: !miss(br) };
    return caps;
  }
  const activeTables = () => TABLES.filter((t) => !t.feature || caps[t.feature]);
  /** Databaserij van een app-object, zonder kolommen die de database nog niet heeft. */
  function rowOf(t, o) {
    const row = toRow(t.cols, o);
    for (const [feat, cols] of Object.entries(FEATURE_COLUMNS)) if (!caps[feat]) cols.forEach((c) => { delete row[c]; });
    return row;
  }

  const api = {
    client,
    niceError,
    /** Id van de ingelogde gebruiker (herstelt een bestaande sessie), of null. */
    async restoreSession() {
      const { data } = await client.auth.getSession();
      return data?.session?.user?.id ?? null;
    },
    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error) { if (/invalid login credentials/i.test(error.message)) return null; throw new Error(niceError(error)); }
      return data.user.id;
    },
    async signOut() { caps = null; await client.auth.signOut(); },
    async updatePassword(password) { must(await client.auth.updateUser({ password })); },

    /** Haalt alle tabellen op (met RLS ziet iedereen alleen wat mag) en geeft een db-object zoals store.js het gebruikt. */
    async loadAll(userId) {
      await ensureCaps();
      const sinceFor = (t) => addDays(today(), -(t.sinceDays || HISTORY_DAYS));
      const profiles = await fetchAll('profiles', (q) => q.order('id'));
      const out = { settings: { autoApproveHours: true }, users: profiles.map((r) => fromRow(PROFILE_COLS, r)) };
      const tables = activeTables();
      const results = await Promise.all(tables.map((t) => fetchAll(t.table, (q) => {
        if (t.since) q = q.gte(t.since, sinceFor(t));
        if (t.key === 'notifications') q = q.eq('user_id', userId);
        return q.order('id');
      })));
      for (const t of TABLES) out[t.key] = [];
      tables.forEach((t, i) => { out[t.key] = results[i].map((r) => fromRow(t.cols, r)); });
      // meldingen: alleen de nieuwste 200
      out.notifications.sort((a, b) => b.createdAt - a.createdAt);
      out.notifications = out.notifications.slice(0, 200).sort((a, b) => (a.id < b.id ? -1 : 1));
      const st = must(await client.from('settings').select('*').limit(1));
      if (st[0]) out.settings.autoApproveHours = !!st[0].auto_approve_hours;
      // Wie vroeg die dag vrij? Voor de dagen waarop ik zelf vrij heb gevraagd: alle niet-afgewezen verzoeken met voornaam, status en
      // volgnummer (database-functie day_requests, migratie 007). Zonder die migratie vallen we terug op alleen het eigen volgnummer (006).
      out.ranks = []; out.dayRequests = [];
      try {
        const t = today();
        const mine = [...new Set(out.unavailability.filter((r) => r.userId === userId && r.status !== 'afgewezen').flatMap((r) => r.dates).filter((d) => d >= t))];
        if (mine.length) {
          const { data, error } = await client.rpc('day_requests', { p_dates: mine });
          if (!error && data) out.dayRequests = data.map(mapDayRow);
          else {
            const r2 = await client.rpc('my_request_ranks');
            if (!r2.error && r2.data) out.ranks = r2.data.map((r) => ({ requestId: r.request_id, date: r.date, rank: r.rank, total: r.total }));
          }
        }
      } catch { /* geen migratie 006/007: geen nummers */ }
      return out;
    },

    /** Momentopname per tabel: id → JSON van de databaserij. */
    snapshot(db) {
      const snap = {};
      for (const t of activeTables()) snap[t.key] = new Map(db[t.key].map((o) => [o.id, JSON.stringify(rowOf(t, o))]));
      snap.autoApprove = db.settings.autoApproveHours;
      snap.profiles = new Map(db.users.map((o) => [o.id, JSON.stringify(toRow(PROFILE_COLS, o))]));
      return snap;
    },

    /**
     * Schrijft het verschil tussen db en de momentopname weg en werkt de momentopname bij.
     * Volgorde: verwijderen (kinderen eerst) → invoegen (ouders eerst) → bijwerken.
     * Nieuwe rijen gaan via insert en bestaande via update (geen upsert): bij een upsert controleert Postgres
     * ook het invoeg-recht, en dat heeft een manager niet op andermans rij.
     */
    async sync(snap, db) {
      const del = [], ins = [], upd = [];
      for (const t of activeTables()) {
        const now = new Map(db[t.key].map((o) => [o.id, rowOf(t, o)]));
        const gone = [...snap[t.key].keys()].filter((id) => !now.has(id));
        if (gone.length) del.push([t, gone]);
        const fresh = [], changed = [];
        for (const r of now.values()) {
          const before = snap[t.key].get(r.id);
          if (before === undefined) fresh.push(r); else if (before !== JSON.stringify(r)) changed.push(r);
        }
        if (fresh.length) ins.push([t, fresh]);
        if (changed.length) upd.push([t, changed]);
      }
      for (const [t, ids] of [...del].reverse()) {
        must(await client.from(t.table).delete().in('id', ids));
        for (const id of ids) snap[t.key].delete(id);
      }
      let newNotes = 0;
      for (const [t, rows] of ins) {
        must(await client.from(t.table).insert(rows));
        for (const r of rows) snap[t.key].set(r.id, JSON.stringify(r));
        if (t.key === 'notifications') newNotes = rows.length;
      }
      for (const [t, rows] of upd) {
        for (const r of rows) {
          const { id, ...rest } = r;
          must(await client.from(t.table).update(rest).eq('id', id));
          snap[t.key].set(id, JSON.stringify(r));
        }
      }
      // Profielen: alleen bestaande rijen bijwerken (accounts goedkeuren/afwijzen door de manager)
      for (const u of db.users) {
        const row = toRow(PROFILE_COLS, u);
        if (snap.profiles.has(u.id) && snap.profiles.get(u.id) !== JSON.stringify(row)) {
          const { id, ...rest } = row;
          must(await client.from('profiles').update(rest).eq('id', id));
          snap.profiles.set(id, JSON.stringify(row));
        }
      }
      if (snap.autoApprove !== db.settings.autoApproveHours) {
        must(await client.from('settings').update({ auto_approve_hours: db.settings.autoApproveHours }).eq('id', true));
        snap.autoApprove = db.settings.autoApproveHours;
      }
      return newNotes; // aantal nieuwe meldingen: de app laat dan pushmeldingen versturen
    },

    /** Nieuw account (wacht op goedkeuring van de manager). Geeft het id terug als er meteen een sessie is. */
    async signUp(name, email, password) {
      const { data, error } = await client.auth.signUp({ email, password, options: { data: { name } } });
      if (error) throw new Error(niceError(error));
      // Bestaand e-mailadres met bevestiging aan: Supabase geeft dan een gebruiker zonder identiteiten terug.
      if (data.user && data.user.identities && data.user.identities.length === 0) throw new Error('Dit e-mailadres heeft al een account.');
      return { id: data.session ? data.user.id : null };
    },

    // ----- Pushmeldingen (Web Push) -----
    async pushStatus() {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        return platform() === 'ios' && !isStandalone() ? 'needs-install' : 'unsupported';
      }
      if (Notification.permission === 'denied') return 'blocked';
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      return sub && Notification.permission === 'granted' ? 'on' : 'off';
    },
    async enablePush(vapidPublicKey) {
      if (!('Notification' in window) || !('PushManager' in window)) throw new Error('Pushmeldingen worden op dit apparaat niet ondersteund.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Meldingen zijn niet toegestaan. Zet ze aan in de instellingen van je browser of telefoon.');
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const key = urlB64ToUint8Array(vapidPublicKey);
        try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }
        catch (e) { throw new Error('Pushmeldingen aanzetten mislukt: ' + (e.message || e)); }
      }
      await saveSub(sub);
    },
    async disablePush() {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) { must(await client.rpc('delete_push_subscription', { p_endpoint: sub.endpoint })); await sub.unsubscribe(); }
    },
    /** Na inloggen: koppel een bestaand abonnement van dit apparaat aan de ingelogde gebruiker (zonder te vragen). */
    async syncPush() {
      if (!('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') return;
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) await saveSub(sub);
    },
    /** Bij uitloggen: dit apparaat krijgt geen meldingen meer voor de uitgelogde gebruiker. */
    async removePush() {
      if (!('PushManager' in window)) return;
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) await client.rpc('delete_push_subscription', { p_endpoint: sub.endpoint });
    },
    /** Wie heeft er op deze dagen al vrij gevraagd? ({ datum: [{ rank, name, status, isMe, requestId }] }, of null als de functie ontbreekt) */
    async dayRequestsFor(dates) {
      const { data, error } = await client.rpc('day_requests', { p_dates: dates });
      if (error || !data) return null;
      const out = {};
      for (const r of data) (out[r.date] ||= []).push(mapDayRow(r));
      return out;
    },
    /** Ondersteunt de database al vaste diensten (migratie 004)? */
    supportsRecurring() { return !!caps?.recurring; },
    /** Kent de database al pauzes bij diensten en vaste diensten (migratie 008)? */
    supportsBreaks() { return !!caps?.breaks; },
    /** Laat de database de diensten van de vaste diensten aanmaken (komende 12 weken). Geeft het aantal nieuwe diensten. */
    async materialize() {
      await ensureCaps();
      if (!caps.recurring) return 0;
      const { data, error } = await client.rpc('materialize_recurring', { p_weeks: 12 });
      if (error) throw new Error(niceError(error));
      return Number(data) || 0;
    },
    /** Meldingsvoorkeuren van de gebruiker ({} = nog niets ingesteld), of null als de tabel nog niet bestaat (migratie 009). */
    async getPrefs(userId) {
      const { data, error } = await client.from('notification_prefs').select('*').eq('user_id', userId).maybeSingle();
      if (error) { if (MISSING.test(error.message || '')) return null; throw new Error(niceError(error)); }
      if (!data) return {};
      return {
        rooster: data.rooster, ruilen: data.ruilen, beschikbaarheid: data.beschikbaarheid, uren: data.uren, goedkeuringen: data.goedkeuringen,
        herinnering: data.herinnering, herinneringWanneer: data.herinnering_wanneer,
        herinneringTijd: String(data.herinnering_tijd || '09:00').slice(0, 5), herinneringUren: data.herinnering_uren,
      };
    },
    async savePrefs(userId, p) {
      const row = {
        rooster: p.rooster, ruilen: p.ruilen, beschikbaarheid: p.beschikbaarheid, uren: p.uren, goedkeuringen: p.goedkeuringen,
        herinnering: p.herinnering, herinnering_wanneer: p.herinneringWanneer, herinnering_tijd: p.herinneringTijd, herinnering_uren: p.herinneringUren,
        updated_at: new Date().toISOString(),
      };
      // Eerst bijwerken; bestaat er nog geen rij, dan invoegen (geen upsert, i.v.m. RLS).
      const { data, error } = await client.from('notification_prefs').update(row).eq('user_id', userId).select('user_id');
      if (error) throw new Error(niceError(error));
      if (!data || !data.length) must(await client.from('notification_prefs').insert([{ user_id: userId, ...row }]));
    },
    /** Laat de Edge Function "send-push" de nieuwe meldingen als pushbericht versturen. */
    async sendPush() { await client.functions.invoke('send-push', { body: {} }); },

    /** Medewerkers aanmaken/wijzigen/verwijderen via de Edge Function "manage-users" (service-role zit alleen daar). */
    async manageUsers(action, payload) {
      const { data, error } = await client.functions.invoke('manage-users', { body: { action, ...payload } });
      if (error) {
        let msg = niceError(error);
        try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* geen JSON */ }
        if (/not found|404|failed to send/i.test(msg)) msg = 'De functie "manage-users" is nog niet geplaatst in Supabase (zie README).';
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
  };
  return api;
}
