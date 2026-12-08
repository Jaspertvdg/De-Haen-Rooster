-- 009: meldingsvoorkeuren per medewerker + werkherinneringen
--
-- Draai dit in Supabase → SQL Editor (één keer). Daarna de Edge Function "send-push" opnieuw plaatsen MET --no-verify-jwt
-- (zie README). De live app blijft werken zonder deze update; alleen het scherm Instellingen toont dan een melding.
--
-- Wat dit doet:
--  1. Tabel notification_prefs: per gebruiker welke pushmeldingen hij wil en wanneer de werkherinnering komt.
--     Geen rij = standaard: alle meldingen aan, herinnering op de dag zelf om 09:00.
--  2. Functie queue_work_reminders(): zet herinneringen klaar als melding (alleen voor wie pushmeldingen aan heeft).
--  3. Elke 5 minuten (pg_cron) herinneringen klaarzetten en, als er iets klaarstaat, send-push laten versturen.

-- ---------- 1. Voorkeuren ----------
create table if not exists notification_prefs (
  user_id          uuid primary key references profiles(id) on delete cascade,
  rooster          boolean not null default true,   -- nieuwe, gewijzigde en vervallen diensten
  ruilen           boolean not null default true,   -- ruilverzoeken en aangeboden diensten
  beschikbaarheid  boolean not null default true,   -- antwoord op je onbeschikbaarheid
  uren             boolean not null default true,   -- goedgekeurde, afgewezen of verwijderde uren
  goedkeuringen    boolean not null default true,   -- (bedrijfsmanager) nieuwe verzoeken om goed te keuren
  herinnering      boolean not null default true,   -- werkherinnering
  herinnering_wanneer text not null default 'dag' check (herinnering_wanneer in ('dag', 'dag_ervoor', 'uren_voor')),
  herinnering_tijd time not null default '09:00',    -- bij 'dag' en 'dag_ervoor'
  herinnering_uren int not null default 1 check (herinnering_uren between 1 and 12),   -- bij 'uren_voor'
  updated_at       timestamptz not null default now()
);
alter table notification_prefs enable row level security;
drop policy if exists "eigen voorkeuren lezen"     on notification_prefs;
drop policy if exists "eigen voorkeuren opslaan"   on notification_prefs;
drop policy if exists "eigen voorkeuren wijzigen"  on notification_prefs;
create policy "eigen voorkeuren lezen"    on notification_prefs for select to authenticated using (user_id = auth.uid());
create policy "eigen voorkeuren opslaan"  on notification_prefs for insert to authenticated with check (user_id = auth.uid());
create policy "eigen voorkeuren wijzigen" on notification_prefs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Soort melding (leeg = afgeleid van de link). Herinneringen krijgen 'herinnering'.
alter table notifications add column if not exists kind text;

-- ---------- 2. Werkherinneringen ----------
create table if not exists work_reminders (          -- wat al verstuurd is (per dienst, datum en begintijd)
  shift_id    uuid not null references shifts(id) on delete cascade,
  user_id     uuid not null references profiles(id) on delete cascade,
  shift_date  date not null,
  shift_start time not null,
  sent_at     timestamptz not null default now(),
  primary key (shift_id, user_id, shift_date, shift_start)
);
alter table work_reminders enable row level security;   -- geen policies: alleen de database zelf

create or replace function queue_work_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  tz constant text := 'Europe/Amsterdam';
  vandaag date := (now() at time zone tz)::date;
  n int := 0;
  r record;
  wanneer text;
  dagen constant text[] := array['zondag','maandag','dinsdag','woensdag','donderdag','vrijdag','zaterdag'];
  maanden constant text[] := array['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december'];
begin
  for r in
    select s.id, s.user_id, s.date, s.start_time, s.end_time, s.type,
           coalesce(p.herinnering_wanneer, 'dag') as wanneer_mode,
           case coalesce(p.herinnering_wanneer, 'dag')
             when 'dag'        then (s.date + coalesce(p.herinnering_tijd, '09:00'::time)) at time zone tz
             when 'dag_ervoor' then ((s.date - 1) + coalesce(p.herinnering_tijd, '09:00'::time)) at time zone tz
             else ((s.date + s.start_time) at time zone tz) - make_interval(hours => coalesce(p.herinnering_uren, 1))
           end as due,
           (s.date + s.start_time) at time zone tz as begint
      from shifts s
      left join notification_prefs p on p.user_id = s.user_id
     where s.user_id is not null
       and s.start_time is not null
       and s.type in ('bediening', 'keuken', 'spoelkeuken', 'improductief')
       and s.date between vandaag - 1 and vandaag + 2
       and coalesce(p.herinnering, true)
       and exists (select 1 from push_subscriptions ps where ps.user_id = s.user_id)
       and exists (select 1 from profiles pr where pr.id = s.user_id and pr.status = 'goedgekeurd')
  loop
    -- alleen als het moment net is aangebroken (niet achteraf voor oude momenten) en de dienst nog niet begonnen is
    continue when r.due > now() or r.due < now() - interval '3 hours' or r.begint <= now();
    insert into work_reminders (shift_id, user_id, shift_date, shift_start)
      values (r.id, r.user_id, r.date, r.start_time) on conflict do nothing;
    continue when not found;
    wanneer := case
      when r.date = vandaag then 'vandaag'
      when r.date = vandaag + 1 then 'morgen'
      else dagen[extract(dow from r.date)::int + 1] || ' ' || extract(day from r.date)::int || ' ' || maanden[extract(month from r.date)::int]
    end;
    insert into notifications (user_id, text, link, read, kind)
    values (r.user_id,
            'Herinnering: je werkt ' || wanneer || ' '
              || case when r.end_time is null then 'vanaf ' || to_char(r.start_time, 'HH24:MI')
                      else 'van ' || to_char(r.start_time, 'HH24:MI') || ' tot ' || to_char(r.end_time, 'HH24:MI') end
              || ' (' || initcap(r.type::text) || ').',
            '#/diensten', true, 'herinnering');   -- al "gelezen": het is een pushbericht, geen taak in de app
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function queue_work_reminders() from public, anon, authenticated;

-- ---------- 3. Elke 5 minuten (pg_cron + pg_net) ----------
-- Geheime sleutel waarmee send-push weet dat de aanroep van de database zelf komt. Wordt hier eenmalig gemaakt;
-- niemand hoeft hem over te typen.
create schema if not exists private;
create table if not exists private.app_secrets (name text primary key, value text not null);
insert into private.app_secrets (name, value)
  values ('cron', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  on conflict (name) do nothing;
revoke all on schema private from public, anon, authenticated;

create or replace function check_cron_secret(p_secret text) returns boolean
language sql security definer set search_path = public as $$
  select exists (select 1 from private.app_secrets where name = 'cron' and value = p_secret)
$$;
revoke execute on function check_cron_secret(text) from public, anon, authenticated;
grant execute on function check_cron_secret(text) to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
begin
  perform cron.unschedule('werkherinneringen') where exists (select 1 from cron.job where jobname = 'werkherinneringen');
  perform cron.schedule('werkherinneringen', '*/5 * * * *', $job$
    select net.http_post(
      url     := 'https://bwqhvpggtknzvwabrlwa.supabase.co/functions/v1/send-push',
      headers := jsonb_build_object('Content-Type', 'application/json',
                                    'x-cron-secret', (select value from private.app_secrets where name = 'cron')),
      body    := '{"bron":"herinneringen"}'::jsonb)
    where public.queue_work_reminders() > 0;
  $job$);
end $$;
