// Edge Function "manage-users": medewerkers aanmaken, wijzigen en verwijderen.
// Alleen aan te roepen door een ingelogde bedrijfsmanager. De service-role key blijft hier op de server.
//
// Deploy:  npx supabase functions deploy manage-users --project-ref <jouw-project-ref>
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const DEPTS = ['bediening', 'keuken', 'spoelkeuken'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // 1. Wie roept aan, en is dat een manager?
    const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: 'Niet ingelogd.' }, 401);
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data: me } = await admin.from('profiles').select('role, status').eq('id', user.id).single();
    if (me?.role !== 'manager' || me?.status !== 'goedgekeurd') return json({ error: 'Alleen een bedrijfsmanager mag medewerkers beheren.' }, 403);

    // 2. Actie uitvoeren
    const b = await req.json();
    const role = b.role === 'manager' ? 'manager' : 'medewerker';
    const dept = role === 'manager' ? null : (DEPTS.includes(b.dept) ? b.dept : null);

    if (b.action === 'create') {
      if (!b.email || !b.password || !b.name) return json({ error: 'Naam, e-mail en wachtwoord zijn verplicht.' }, 400);
      const { data, error } = await admin.auth.admin.createUser({
        email: b.email, password: b.password, email_confirm: true,
        user_metadata: { name: b.name }, app_metadata: { role, dept, approved: true },
      });
      if (error) return json({ error: error.message }, 400);
      const { error: e2 } = await admin.from('profiles').upsert({ id: data.user.id, email: b.email, name: b.name, role, dept, status: 'goedgekeurd', decided_at: new Date().toISOString(), decided_by: user.id });
      if (e2) return json({ error: e2.message }, 400);
      return json({ ok: true, id: data.user.id });
    }

    if (b.action === 'update') {
      if (!b.id) return json({ error: 'id ontbreekt.' }, 400);
      const patch: Record<string, unknown> = { app_metadata: { role, dept, approved: true }, user_metadata: { name: b.name } };
      if (b.email) { patch.email = b.email; patch.email_confirm = true; }
      if (b.password) patch.password = b.password;
      const { error } = await admin.auth.admin.updateUserById(b.id, patch);
      if (error) return json({ error: error.message }, 400);
      const { error: e2 } = await admin.from('profiles').update({ name: b.name, email: b.email, role, dept }).eq('id', b.id);
      if (e2) return json({ error: e2.message }, 400);
      return json({ ok: true });
    }

    if (b.action === 'delete') {
      if (!b.id) return json({ error: 'id ontbreekt.' }, 400);
      if (b.id === user.id) return json({ error: 'Je kunt jezelf niet verwijderen.' }, 400);
      const { error } = await admin.auth.admin.deleteUser(b.id); // profiel, diensten, aanvragen en uren verdwijnen via ON DELETE CASCADE
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: 'Onbekende actie.' }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
