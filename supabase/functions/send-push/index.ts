// Edge Function "send-push": verstuurt nieuwe meldingen als pushbericht naar de toestellen van de ontvanger.
//
// De app roept deze functie aan zodra er nieuwe meldingen zijn aangemaakt. De functie "claimt" alle meldingen van de
// afgelopen 10 minuten die nog niet zijn verstuurd (pushed_at is leeg) en markeert ze meteen als verstuurd. Daardoor
// kan niemand dezelfde melding opnieuw laten versturen, ook niet door de functie meerdere keren aan te roepen.
//
// Ook de database roept deze functie aan (elke 5 minuten, migratie 009) als er werkherinneringen klaarstaan. Die aanroep
// draagt de header x-cron-secret; de functie controleert die via check_cron_secret().
//
// Per gebruiker wordt rekening gehouden met de meldingsvoorkeuren (tabel notification_prefs): uitgezette soorten worden
// niet als pushbericht verstuurd (in de app blijven ze gewoon zichtbaar).
//
// Secrets (Supabase → Edge Functions → Secrets):  VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (bijv. mailto:info@dehaen.nl)
// Deploy (zonder JWT-controle van Supabase zelf; de functie controleert zelf wie er aanroept):
//   npx supabase functions deploy send-push --project-ref <jouw-project-ref> --no-verify-jwt
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type Note = { id: string; user_id: string; text: string; link: string | null; kind?: string | null };
type Prefs = Record<string, boolean | string | number>;

/** Soort melding: bepaalt welke voorkeur geldt. Leeg = altijd versturen. */
function soort(n: Note): string {
  if (n.kind === 'herinnering') return 'herinnering';
  const l = n.link ?? '';
  if (l.startsWith('#/goedkeuringen')) return 'goedkeuringen';
  if (l.startsWith('#/ruilen')) return 'ruilen';
  if (l.startsWith('#/beschikbaarheid')) return 'beschikbaarheid';
  if (l.startsWith('#/uren')) return 'uren';
  if (l.startsWith('#/diensten')) return 'rooster';
  return '';
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const pub = Deno.env.get('VAPID_PUBLIC_KEY');
    const priv = Deno.env.get('VAPID_PRIVATE_KEY');
    if (!pub || !priv) return json({ error: 'VAPID_PUBLIC_KEY en VAPID_PRIVATE_KEY ontbreken als secret.' }, 500);
    webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com', pub, priv);

    const admin = createClient(url, service, { auth: { persistSession: false } });

    // Alleen ingelogde gebruikers, of de database zelf (werkherinneringen)
    const cronSecret = req.headers.get('x-cron-secret');
    if (cronSecret) {
      const { data: ok } = await admin.rpc('check_cron_secret', { p_secret: cronSecret });
      if (ok !== true) return json({ error: 'Geen toegang.' }, 401);
    } else {
      const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
      const { data: { user } } = await caller.auth.getUser();
      if (!user) return json({ error: 'Niet ingelogd.' }, 401);
    }

    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const claim = (cols: string) => admin.from('notifications')
      .update({ pushed_at: new Date().toISOString() })
      .is('pushed_at', null).gte('created_at', since)
      .select(cols);
    let { data: claimed, error } = await claim('id, user_id, text, link, kind');
    if (error && /kind/.test(error.message)) ({ data: claimed, error } = await claim('id, user_id, text, link')); // zonder migratie 009
    if (error) return json({ error: error.message }, 500);
    if (!claimed?.length) return json({ sent: 0 });

    // Voorkeuren: geen rij (of nog geen tabel) = alles aan
    const ids = [...new Set((claimed as Note[]).map((n) => n.user_id))];
    const { data: prefRows } = await admin.from('notification_prefs').select('*').in('user_id', ids);
    const prefs = new Map<string, Prefs>((prefRows ?? []).map((p: Prefs) => [String(p.user_id), p]));
    const wanted = (claimed as Note[]).filter((n) => { const k = soort(n); return !k || prefs.get(n.user_id)?.[k] !== false; });
    if (!wanted.length) return json({ sent: 0, skipped: claimed.length });

    const userIds = [...new Set(wanted.map((n) => n.user_id))];
    const { data: subs } = await admin.from('push_subscriptions').select('endpoint, user_id, p256dh, auth_key').in('user_id', userIds);

    let sent = 0;
    const dead: string[] = [];
    await Promise.all(wanted.flatMap((n) =>
      (subs ?? []).filter((s) => s.user_id === n.user_id).map(async (s) => {
        const payload = JSON.stringify({ title: n.kind === 'herinnering' ? 'Werkherinnering' : 'Rooster De Haen', body: n.text, url: './' + (n.link ?? ''), tag: n.id });
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }, payload, { TTL: 60 * 60 * 24 });
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) dead.push(s.endpoint); // abonnement bestaat niet meer
        }
      })));
    if (dead.length) await admin.from('push_subscriptions').delete().in('endpoint', dead);
    return json({ sent, skipped: claimed.length - wanted.length, removed: dead.length });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
