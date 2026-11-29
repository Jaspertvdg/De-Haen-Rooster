// Supabase-laag: inloggen, ophalen en wegschrijven van de tabellen uit supabase/schema.sql.
// store.js houdt de gegevens in het geheugen; deze module vertaalt tussen de app-objecten (camelCase)
// en de database (snake_case) en schrijft alleen de rijen weg die zijn gewijzigd.
import { today, addDays } from './util.js';

const PAGE = 1000; // Supabase geeft standaard maximaal 1000 rijen per aanvraag
const HISTORY_DAYS = 120;

// app-veld → [kolom, soort]; soorten: plain | time (HH:MM ↔ HH:MM:SS, '' ↔ null) | ts (ms ↔ ISO)
const P = (c) => [c, 'plain'], TM = (c) => [c, 'time'], TS = (c) => [c, 'ts'];
// Volgorde = volgorde van schrijven (ouders eerst); verwijderen gaat in omgekeerde volgorde.
export const TABLES = [
  { key: 'shifts', table: 'shifts', since: 'date', cols: { id: P('id'), date: P('date'), type: P('type'), userId: P('user_id'), start: TM('start_time'), end: TM('end_time'), allDay: P('all_day'), description: P('description'), note: P('note') } },
  { key: 'unavailability', table: 'unavailability', cols: { id: P('id'), userId: P('user_id'), dates: P('dates'), allDay: P('all_day'), start: TM('start_time'), end: TM('end_time'), reason: P('reason'), status: P('status'), submittedAt: TS('submitted_at'), decidedAt: TS('decided_at'), decidedBy: P('decided_by'), managerNote: P('manager_note') } },
  { key: 'swaps', table: 'swap_requests', cols: { id: P('id'), shiftId: P('shift_id'), fromUser: P('from_user'), toUser: P('to_user'), swapShiftId: P('swap_shift_id'), note: P('note'), status: P('status'), createdAt: TS('created_at'), acceptedAt: TS('accepted_at'), decidedAt: TS('decided_at'), decidedBy: P('decided_by'), managerNote: P('manager_note') } },
  { key: 'entries', table: 'time_entries', since: 'date', cols: { id: P('id'), userId: P('user_id'), date: P('date'), start: TM('start_time'), end: TM('end_time'), status: P('status'), auto: P('auto_approved'), submittedAt: TS('submitted_at'), decidedAt: TS('decided_at'), decidedBy: P('decided_by'), managerNote: P('manager_note') } },
  { key: 'notifications', table: 'notifications', newest: 200, cols: { id: P('id'), userId: P('user_id'), text: P('text'), link: P('link'), createdAt: TS('created_at'), read: P('read') } },
];
const PROFILE_COLS = { id: P('id'), name: P('name'), email: P('email'), role: P('role'), dept: P('dept') };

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
  if (/row-level security|permission denied|violates/i.test(m)) return 'Dit mag je niet (geen rechten of ongeldige gegevens).';
  return m || 'Onbekende fout.';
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
    async signOut() { await client.auth.signOut(); },
    async updatePassword(password) { must(await client.auth.updateUser({ password })); },

    /** Haalt alle tabellen op (met RLS ziet iedereen alleen wat mag) en geeft een db-object zoals store.js het gebruikt. */
    async loadAll(userId) {
      const since = addDays(today(), -HISTORY_DAYS);
      const profiles = await fetchAll('profiles', (q) => q.order('id'));
      const out = { settings: { autoApproveHours: true }, users: profiles.map((r) => fromRow(PROFILE_COLS, r)) };
      const results = await Promise.all(TABLES.map((t) => fetchAll(t.table, (q) => {
        if (t.since) q = q.gte(t.since, since);
        if (t.key === 'notifications') q = q.eq('user_id', userId);
        return q.order('id');
      })));
      TABLES.forEach((t, i) => { out[t.key] = results[i].map((r) => fromRow(t.cols, r)); });
      // meldingen: alleen de nieuwste 200
      out.notifications.sort((a, b) => b.createdAt - a.createdAt);
      out.notifications = out.notifications.slice(0, 200).sort((a, b) => (a.id < b.id ? -1 : 1));
      const st = must(await client.from('settings').select('*').limit(1));
      if (st[0]) out.settings.autoApproveHours = !!st[0].auto_approve_hours;
      return out;
    },

    /** Momentopname per tabel: id → JSON van de databaserij. */
    snapshot(db) {
      const snap = {};
      for (const t of TABLES) snap[t.key] = new Map(db[t.key].map((o) => [o.id, JSON.stringify(toRow(t.cols, o))]));
      snap.autoApprove = db.settings.autoApproveHours;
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
      for (const t of TABLES) {
        const now = new Map(db[t.key].map((o) => [o.id, toRow(t.cols, o)]));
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
      for (const [t, rows] of ins) {
        must(await client.from(t.table).insert(rows));
        for (const r of rows) snap[t.key].set(r.id, JSON.stringify(r));
      }
      for (const [t, rows] of upd) {
        for (const r of rows) {
          const { id, ...rest } = r;
          must(await client.from(t.table).update(rest).eq('id', id));
          snap[t.key].set(id, JSON.stringify(r));
        }
      }
      if (snap.autoApprove !== db.settings.autoApproveHours) {
        must(await client.from('settings').update({ auto_approve_hours: db.settings.autoApproveHours }).eq('id', true));
        snap.autoApprove = db.settings.autoApproveHours;
      }
    },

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
