// Maakt alle medewerkers uit staff.json in één keer aan (Supabase Auth + profiel) met een willekeurig startwachtwoord.
//
// Gebruik (Node 18+), vanuit de map van dit project:
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node supabase/import-users.mjs
//
// De service_role key geeft volledige toegang tot je database: gebruik hem alleen hier op je eigen computer,
// zet hem nooit in de app of in GitHub. Pas eerst de e-mailadressen in staff.json aan naar de echte adressen.
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Zet SUPABASE_URL en SUPABASE_SERVICE_ROLE_KEY.'); process.exit(1); }
const staff = JSON.parse(readFileSync(new URL('./staff.json', import.meta.url), 'utf8'));
const H = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
const pw = () => randomBytes(9).toString('base64url'); // 12 tekens

// De eerste gebruiker wordt automatisch bedrijfsmanager (zie trigger in schema.sql), dus Michel staat bovenaan.
const rows = [];
for (const p of staff) {
  const password = pw();
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ email: p.email, password, email_confirm: true, user_metadata: { name: p.name }, app_metadata: { role: p.role, dept: p.dept, approved: true } }),
  });
  const body = await res.json();
  if (!res.ok) { console.error(`✗ ${p.name} (${p.email}): ${body.msg || body.message || res.status}`); continue; }
  const r2 = await fetch(`${url}/rest/v1/profiles`, {
    method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ id: body.id, email: p.email, name: p.name, role: p.role, dept: p.role === 'manager' ? null : p.dept, status: 'goedgekeurd', decided_at: new Date().toISOString() }),
  });
  if (!r2.ok) { console.error(`✗ profiel ${p.name}: ${await r2.text()}`); continue; }
  rows.push({ naam: p.name, email: p.email, wachtwoord: password });
}
console.table(rows);
console.log('Bewaar deze wachtwoorden en deel ze persoonlijk; iedereen kan ze in de app wijzigen (menu → Wachtwoord wijzigen).');
