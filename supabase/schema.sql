-- Rooster De Haen – databaseschema voor Supabase (Postgres + Auth + Row Level Security)
-- Voor een NIEUW, leeg project: plak dit hele bestand in Supabase → SQL Editor en klik op Run.
-- Heb je eerder een oudere versie van dit schema uitgevoerd? Gebruik dan de migraties in supabase/migrations/ (002 t/m 008).
-- LET OP: niet door mij tegen een echt Supabase-project uitgevoerd; controleer de uitvoer op fouten.

create type shift_type     as enum ('agenda','bediening','keuken','spoelkeuken','improductief','beschikbaar','onbeschikbaar');
create type request_status as enum ('in_afwachting','goedgekeurd','afgewezen');
create type swap_status    as enum ('aangeboden','geaccepteerd','goedgekeurd','afgewezen');

-- users: koppeling met Supabase Auth (e-mail + wachtwoord). Nieuwe accounts wachten op goedkeuring van een manager.
create table profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  name          text not null,
  email         text not null unique,
  role          text not null default 'medewerker' check (role in ('medewerker','manager')),
  dept          text check (dept in ('bediening','keuken','spoelkeuken')),
  status        request_status not null default 'in_afwachting',
  requested_at  timestamptz not null default now(),
  decided_at    timestamptz,
  decided_by    uuid references profiles(id),
  manager_note  text not null default ''
);

create table shifts (
  id          uuid primary key default gen_random_uuid(),
  date        date not null,
  start_time  time,
  end_time    time,                          -- leeg bij "hele dag" en bij "tot sluit"
  until_close boolean not null default false, -- eindtijd nog niet bekend: tot sluit
  type        shift_type not null,
  user_id     uuid references profiles(id) on delete cascade,   -- null bij agenda
  all_day     boolean not null default false,
  description text not null default '',                        -- omschrijving bij agenda
  note        text not null default ''
);
create index on shifts (date);
create index on shifts (user_id, date);

create table unavailability (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references profiles(id) on delete cascade,
  dates         date[] not null,                -- losse dagen of een uitgeklapte periode
  all_day       boolean not null default true,
  start_time    time,
  end_time      time,
  reason        text not null default '',
  status        request_status not null default 'in_afwachting',
  submitted_at  timestamptz not null default now(),
  decided_at    timestamptz,
  decided_by    uuid references profiles(id),
  manager_note  text not null default ''
);

create table swap_requests (
  id            uuid primary key default gen_random_uuid(),
  shift_id      uuid not null references shifts(id) on delete cascade,
  from_user     uuid not null references profiles(id) on delete cascade,
  to_user       uuid references profiles(id) on delete cascade,   -- null = open aanbod
  swap_shift_id uuid references shifts(id) on delete cascade,     -- optioneel: ruil tegen dienst van collega
  note          text not null default '',
  status        swap_status not null default 'aangeboden',
  created_at    timestamptz not null default now(),
  accepted_at   timestamptz,
  decided_at    timestamptz,
  decided_by    uuid references profiles(id),
  manager_note  text not null default ''
);

create table time_entries (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references profiles(id) on delete cascade,
  date          date not null,
  start_time    time not null,
  end_time      time not null,
  break_min     int  not null default 0 check (break_min >= 0),   -- onbetaalde pauze in minuten
  status        request_status not null default 'in_afwachting',
  auto_approved boolean not null default false,
  submitted_at  timestamptz not null default now(),
  decided_at    timestamptz,
  decided_by    uuid references profiles(id),
  manager_note  text not null default '',
  unique (user_id, date)
);

create table notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  text       text not null,
  link       text not null default '',
  created_at timestamptz not null default now(),
  read       boolean not null default false,
  pushed_at  timestamptz                      -- gezet door de Edge Function send-push
);

create table push_subscriptions (             -- één rij per apparaat/browser
  endpoint   text primary key,
  user_id    uuid not null references profiles(id) on delete cascade,
  p256dh     text not null,
  auth_key   text not null,
  created_at timestamptz not null default now()
);

create table settings (            -- één rij
  id boolean primary key default true check (id),
  auto_approve_hours boolean not null default true
);
insert into settings default values;

alter table profiles           enable row level security;
alter table shifts             enable row level security;
alter table unavailability     enable row level security;
alter table swap_requests      enable row level security;
alter table time_entries       enable row level security;
alter table notifications      enable row level security;
alter table push_subscriptions enable row level security;
alter table settings           enable row level security;

-- ---------- Hulpfuncties ----------
create or replace function is_approved() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and status = 'goedgekeurd') $$;

create or replace function is_manager() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'manager' and status = 'goedgekeurd') $$;

-- Pushabonnementen worden via deze functies bewaard, zodat een toestel dat van gebruiker wisselt (gedeelde telefoon)
-- netjes aan de nieuwe gebruiker wordt gekoppeld.
create or replace function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language sql security definer set search_path = public as $$
  insert into push_subscriptions (endpoint, user_id, p256dh, auth_key) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth_key = excluded.auth_key
$$;
create or replace function delete_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- ---------- Rechten per rol (Row Level Security) ----------
-- Niet-goedgekeurde accounts zien en doen niets, behalve hun eigen profiel lezen.
drop policy if exists "profiles lezen"   on profiles;
drop policy if exists "profiles beheren" on profiles;
create policy "profiles lezen"   on profiles for select to authenticated
  using (id = auth.uid() or (is_approved() and (status = 'goedgekeurd' or is_manager())));
create policy "profiles beheren" on profiles for all to authenticated using (is_manager()) with check (is_manager());

drop policy if exists "rooster lezen"   on shifts;
drop policy if exists "rooster beheren" on shifts;
create policy "rooster lezen"   on shifts for select to authenticated using (is_approved());
create policy "rooster beheren" on shifts for all    to authenticated using (is_manager()) with check (is_manager());

-- goedgekeurde onbeschikbaarheid is zichtbaar in het rooster voor iedereen (goedgekeurd)
drop policy if exists "onb lezen"     on unavailability;
drop policy if exists "onb indienen"  on unavailability;
drop policy if exists "onb intrekken" on unavailability;
drop policy if exists "onb beslissen" on unavailability;
create policy "onb lezen"     on unavailability for select to authenticated using (is_approved() and (status = 'goedgekeurd' or user_id = auth.uid() or is_manager()));
create policy "onb indienen"  on unavailability for insert to authenticated with check (is_approved() and user_id = auth.uid() and status = 'in_afwachting');
create policy "onb intrekken" on unavailability for delete to authenticated using ((is_approved() and user_id = auth.uid() and status = 'in_afwachting') or is_manager());
create policy "onb beslissen" on unavailability for update to authenticated using (is_manager());

drop policy if exists "ruil lezen"     on swap_requests;
drop policy if exists "ruil aanmaken"  on swap_requests;
drop policy if exists "ruil bijwerken" on swap_requests;
drop policy if exists "ruil intrekken" on swap_requests;
create policy "ruil lezen" on swap_requests for select to authenticated
  using (is_approved() and (from_user = auth.uid() or to_user = auth.uid() or (to_user is null and status = 'aangeboden') or is_manager()));
create policy "ruil aanmaken" on swap_requests for insert to authenticated with check (is_approved() and from_user = auth.uid());
create policy "ruil bijwerken" on swap_requests for update to authenticated
  using (is_approved() and (from_user = auth.uid() or to_user = auth.uid() or (to_user is null and status = 'aangeboden') or is_manager()));
create policy "ruil intrekken" on swap_requests for delete to authenticated using (is_approved() and (from_user = auth.uid() or is_manager()));

drop policy if exists "uren lezen"       on time_entries;
drop policy if exists "uren invoeren"    on time_entries;
drop policy if exists "uren wijzigen"    on time_entries;
drop policy if exists "uren verwijderen" on time_entries;
create policy "uren lezen"       on time_entries for select to authenticated using (is_approved() and (user_id = auth.uid() or is_manager()));
create policy "uren invoeren"    on time_entries for insert to authenticated with check (is_approved() and user_id = auth.uid());
create policy "uren wijzigen"    on time_entries for update to authenticated using (is_approved() and (user_id = auth.uid() or is_manager()));
create policy "uren verwijderen" on time_entries for delete to authenticated using (is_approved() and (user_id = auth.uid() or is_manager()));

drop policy if exists "meldingen lezen"     on notifications;
drop policy if exists "meldingen bijwerken" on notifications;
drop policy if exists "meldingen aanmaken"  on notifications;
create policy "meldingen lezen"     on notifications for select to authenticated using (user_id = auth.uid());
create policy "meldingen bijwerken" on notifications for update to authenticated using (user_id = auth.uid());
create policy "meldingen aanmaken"  on notifications for insert to authenticated with check (is_approved());

drop policy if exists "push lezen" on push_subscriptions;
create policy "push lezen" on push_subscriptions for select to authenticated using (user_id = auth.uid());

drop policy if exists "instellingen lezen"    on settings;
drop policy if exists "instellingen wijzigen" on settings;
create policy "instellingen lezen"    on settings for select to authenticated using (is_approved());
create policy "instellingen wijzigen" on settings for update to authenticated using (is_manager());

-- ---------- Profiel automatisch aanmaken bij een nieuwe inlog ----------
-- De allereerste gebruiker wordt bedrijfsmanager (goedgekeurd). Accounts die een manager via de app/Edge Function
-- aanmaakt (app_metadata.approved = true) zijn meteen goedgekeurd. Iedere andere aanmelding wacht op goedkeuring
-- en krijgt rol "medewerker"; rol en afdeling stelt de manager dan zelf in.
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare v_role text; v_status request_status; v_dept text;
begin
  if not exists (select 1 from profiles) then
    v_role := 'manager'; v_status := 'goedgekeurd'; v_dept := null;
  elsif new.raw_app_meta_data->>'approved' = 'true' then
    v_role := case when new.raw_app_meta_data->>'role' = 'manager' then 'manager' else 'medewerker' end;
    v_status := 'goedgekeurd';
    v_dept := case when v_role = 'manager' then null else nullif(new.raw_app_meta_data->>'dept', '') end;
  else
    v_role := 'medewerker'; v_status := 'in_afwachting'; v_dept := null;
  end if;
  insert into profiles (id, email, name, role, dept, status, decided_at)
  values (
    new.id, new.email,
    coalesce(nullif(new.raw_user_meta_data->>'name', ''), initcap(split_part(new.email, '@', 1))),
    v_role, v_dept, v_status, case when v_status = 'goedgekeurd' then now() end
  ) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Nieuwe aanmelding → melding voor alle managers (de app stuurt daarna de pushmelding)
create or replace function notify_managers_new_account() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'in_afwachting' then
    insert into notifications (user_id, text, link)
    select id, new.name || ' heeft een account aangemaakt en wacht op goedkeuring.', '#/goedkeuringen/aanmeldingen'
    from profiles where role = 'manager' and status = 'goedgekeurd';
  end if;
  return new;
end $$;
drop trigger if exists on_profile_created on profiles;
create trigger on_profile_created after insert on profiles for each row execute function notify_managers_new_account();

-- ---------- Diensten op voornaam, automatisch koppelen (zelfde als migrations/003_rooster_namen.sql) ----------
-- Diensten en onbeschikbaarheid mogen een voornaam hebben zonder account (person_name). Zodra er een goedgekeurd
-- account met die voornaam is, wordt person_name vervangen door user_id.
alter table shifts add column if not exists person_name text;
alter table shifts drop constraint if exists shifts_person_check;
alter table shifts add constraint shifts_person_check check (type = 'agenda' or user_id is not null or person_name is not null);

alter table unavailability alter column user_id drop not null;
alter table unavailability add column if not exists person_name text;
alter table unavailability drop constraint if exists unavailability_person_check;
alter table unavailability add constraint unavailability_person_check check (user_id is not null or person_name is not null);

create index if not exists shifts_person_idx on shifts (lower(btrim(person_name))) where user_id is null;

-- Koppelt alle nog niet gekoppelde diensten/onbeschikbaarheid aan het goedgekeurde account met dezelfde voornaam.
-- Alleen als die voornaam bij precies één goedgekeurd account hoort; bij twee accounts met dezelfde voornaam
-- blijft het ongekoppeld (de manager lost dat dan op) zodat diensten nooit bij de verkeerde persoon komen.
create or replace function link_roster_names() returns void language plpgsql security definer set search_path = public as $$
begin
  with names as (
    select lower(split_part(btrim(name), ' ', 1)) as fn, (array_agg(id))[1] as id, count(*) as n
    from profiles where status = 'goedgekeurd' group by 1
  )
  update shifts s set user_id = n.id, person_name = null
  from names n where s.user_id is null and s.person_name is not null and n.n = 1 and lower(btrim(s.person_name)) = n.fn;

  with names as (
    select lower(split_part(btrim(name), ' ', 1)) as fn, (array_agg(id))[1] as id, count(*) as n
    from profiles where status = 'goedgekeurd' group by 1
  )
  update unavailability u set user_id = n.id, person_name = null
  from names n where u.user_id is null and u.person_name is not null and n.n = 1 and lower(btrim(u.person_name)) = n.fn;
end $$;

create or replace function link_roster_names_trigger() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform link_roster_names();
  return new;
end $$;
drop trigger if exists on_profile_approved on profiles;
create trigger on_profile_approved after insert or update of status, name on profiles
  for each row when (new.status = 'goedgekeurd') execute function link_roster_names_trigger();

-- Alleen de database zelf (trigger/importscript) hoort dit aan te roepen
revoke execute on function link_roster_names() from public, anon, authenticated;

-- ---------- Vaste diensten (zelfde als migrations/004_vaste_diensten.sql) ----------
-- Een vaste dienst is een sjabloon (recurring_shifts). De echte diensten voor de komende 12 weken worden daaruit
-- aangemaakt door materialize_recurring(); elke aangemaakte dienst verwijst naar het sjabloon (shifts.recurring_id),
-- zodat hij gewoon geruild, aangepast en gebruikt voor uren kan worden. De app roept de functie bij het openen aan.
create table if not exists recurring_shifts (
  id           uuid primary key default gen_random_uuid(),
  weekday      int  not null check (weekday between 1 and 7),    -- 1 = maandag ... 7 = zondag
  type         shift_type not null,
  user_id      uuid references profiles(id) on delete cascade,
  person_name  text,                                              -- voornaam zolang er nog geen account is
  start_time   time,
  end_time     time,
  until_close  boolean not null default false,
  all_day      boolean not null default false,
  description  text not null default '',
  note         text not null default '',
  starts_on    date not null,                                     -- eerste datum waarop de reeks geldt
  ends_on      date,                                              -- laatste datum (leeg = doorlopend)
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  check (type = 'agenda' or user_id is not null or person_name is not null)
);

-- Dagen waarop een vaste dienst eenmalig is geschrapt (zodat hij niet opnieuw wordt aangemaakt)
create table if not exists recurring_skips (
  id           uuid primary key default gen_random_uuid(),
  recurring_id uuid not null references recurring_shifts(id) on delete cascade,
  date         date not null,
  unique (recurring_id, date)
);

alter table shifts add column if not exists recurring_id uuid references recurring_shifts(id) on delete set null;
create unique index if not exists shifts_recurring_uq on shifts (recurring_id, date) where recurring_id is not null;

alter table recurring_shifts enable row level security;
alter table recurring_skips  enable row level security;
drop policy if exists "vast lezen"     on recurring_shifts;
drop policy if exists "vast beheren"   on recurring_shifts;
drop policy if exists "vast skip lezen"   on recurring_skips;
drop policy if exists "vast skip beheren" on recurring_skips;
create policy "vast lezen"        on recurring_shifts for select to authenticated using (is_approved());
create policy "vast beheren"      on recurring_shifts for all    to authenticated using (is_manager()) with check (is_manager());
create policy "vast skip lezen"   on recurring_skips  for select to authenticated using (is_approved());
create policy "vast skip beheren" on recurring_skips  for all    to authenticated using (is_manager()) with check (is_manager());
grant select, insert, update, delete on recurring_shifts, recurring_skips to authenticated;

-- Maakt de diensten van de vaste diensten aan voor vandaag t/m over p_weeks weken. Veilig om vaak aan te roepen:
-- bestaande diensten en geschrapte dagen worden overgeslagen. Geeft het aantal nieuwe diensten terug.
create or replace function materialize_recurring(p_weeks int default 12) returns int
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Europe/Amsterdam')::date; v_n int;
begin
  insert into shifts (date, type, user_id, person_name, start_time, end_time, until_close, all_day, description, note, recurring_id)
  select d::date, r.type, r.user_id, r.person_name, r.start_time, r.end_time, r.until_close, r.all_day, r.description, r.note, r.id
  from recurring_shifts r
  cross join lateral generate_series(greatest(r.starts_on, v_today)::timestamp, (v_today + p_weeks * 7)::timestamp, interval '1 day') d
  where r.active and extract(isodow from d)::int = r.weekday and (r.ends_on is null or d::date <= r.ends_on)
    and not exists (select 1 from recurring_skips k where k.recurring_id = r.id and k.date = d::date)
  on conflict (recurring_id, date) where recurring_id is not null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Koppelen op voornaam geldt nu ook voor vaste diensten (vervangt de functie uit migratie 003)
create or replace function link_roster_names() returns void language plpgsql security definer set search_path = public as $$
begin
  with names as (
    select lower(split_part(btrim(name), ' ', 1)) as fn, (array_agg(id))[1] as id, count(*) as n
    from profiles where status = 'goedgekeurd' group by 1
  )
  update shifts s set user_id = n.id, person_name = null
  from names n where s.user_id is null and s.person_name is not null and n.n = 1 and lower(btrim(s.person_name)) = n.fn;

  with names as (
    select lower(split_part(btrim(name), ' ', 1)) as fn, (array_agg(id))[1] as id, count(*) as n
    from profiles where status = 'goedgekeurd' group by 1
  )
  update recurring_shifts r set user_id = n.id, person_name = null
  from names n where r.user_id is null and r.person_name is not null and n.n = 1 and lower(btrim(r.person_name)) = n.fn;

  with names as (
    select lower(split_part(btrim(name), ' ', 1)) as fn, (array_agg(id))[1] as id, count(*) as n
    from profiles where status = 'goedgekeurd' group by 1
  )
  update unavailability u set user_id = n.id, person_name = null
  from names n where u.user_id is null and u.person_name is not null and n.n = 1 and lower(btrim(u.person_name)) = n.fn;
end $$;
revoke execute on function link_roster_names() from public, anon, authenticated;

-- Opruimen: de reden "x in het Excel-rooster" bij geïmporteerde onbeschikbare dagen is niet meer nodig
update unavailability set reason = '' where reason = 'x in het Excel-rooster';

-- ---------- Volgorde van verzoeken om vrij (zelfde als migrations/006_volgorde_vrij.sql) ----------
-- Een medewerker mag de aanvragen van collega's niet lezen (alleen goedgekeurde onbeschikbaarheid is zichtbaar). Om toch
-- het volgnummer te kunnen tonen zonder namen prijs te geven, rekent de database het uit:
--  - my_request_ranks(): voor elke eigen aanvraag, per dag vanaf vandaag: het volgnummer en hoeveel aanvragen er die dag zijn.
--  - unavailability_day_counts(): hoeveel anderen er op de gekozen dagen al vrij hebben gevraagd (voor het aanvraagformulier).
-- Afgewezen aanvragen tellen niet mee. Volgorde = tijdstip van indienen.
create or replace function my_request_ranks() returns table (request_id uuid, date date, rank int, total int)
language sql stable security definer set search_path = public as $$
  with expanded as (
    select u.id, u.user_id, u.submitted_at, d::date as dt
    from unavailability u cross join lateral unnest(u.dates) d
    where u.status <> 'afgewezen' and d >= (now() at time zone 'Europe/Amsterdam')::date
  ), ranked as (
    select e.*, row_number() over (partition by e.dt order by e.submitted_at, e.id) as rk, count(*) over (partition by e.dt) as tot from expanded e
  )
  select r.id, r.dt, r.rk::int, r.tot::int from ranked r where r.user_id = auth.uid() and is_approved()
$$;

create or replace function unavailability_day_counts(p_dates date[]) returns table (date date, n int)
language sql stable security definer set search_path = public as $$
  select d::date, count(distinct u.id)::int
  from unnest(p_dates) d
  left join unavailability u on u.status <> 'afgewezen' and d = any(u.dates) and u.user_id is distinct from auth.uid()
  where is_approved()
  group by d
$$;

revoke execute on function my_request_ranks() from public, anon;
revoke execute on function unavailability_day_counts(date[]) from public, anon;
grant execute on function my_request_ranks() to authenticated;
grant execute on function unavailability_day_counts(date[]) to authenticated;

-- ---------- Wie vroeg die dag vrij (zelfde als migrations/007_wie_vrij.sql) ----------
-- day_requests(dagen): per dag alle verzoeken om vrij die niet zijn afgewezen, in volgorde van indienen, met voornaam en
-- status ("in afwachting" of "goedgekeurd"). De reden en andere gegevens blijven privé. Zo kan een medewerker bij zijn eigen
-- verzoek zien wie er die dag nog meer vrij vroeg, terwijl hij de verzoeken zelf niet kan lezen. Alleen voor goedgekeurde
-- accounts. Opmerking: door deze functie zien alle medewerkers de namen; wil je dat niet, verwijder de functie dan weer
-- (drop function day_requests(date[])) en de app toont alleen nog het volgnummer.
create or replace function day_requests(p_dates date[])
returns table (date date, request_id uuid, rank int, name text, status request_status, is_me boolean)
language sql stable security definer set search_path = public as $$
  with live as (
    select u.id, u.user_id, u.person_name, u.status, u.submitted_at, d::date as dt
    from unavailability u cross join lateral unnest(u.dates) d
    where u.status <> 'afgewezen' and d = any(p_dates)
  ), ranked as (
    select l.*, row_number() over (partition by l.dt order by l.submitted_at, l.id) as rk from live l
  )
  select r.dt, r.id, r.rk::int, coalesce(p.name, r.person_name, 'Onbekend'), r.status, r.user_id is not distinct from auth.uid()
  from ranked r left join profiles p on p.id = r.user_id
  where is_approved()
  order by r.dt, r.rk
$$;
revoke execute on function day_requests(date[]) from public, anon;
grant execute on function day_requests(date[]) to authenticated;

-- ---------- Pauze bij vaste diensten en namen zonder accenten (zelfde als migrations/008) ----------
-- 1. Pauze (onbetaald, in minuten) bij diensten en vaste diensten
alter table shifts           add column if not exists break_min int not null default 0 check (break_min >= 0);
alter table recurring_shifts add column if not exists break_min int not null default 0 check (break_min >= 0);

-- De diensten die uit een vaste dienst worden aangemaakt nemen de pauze mee
create or replace function materialize_recurring(p_weeks int default 12) returns int
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Europe/Amsterdam')::date; v_n int;
begin
  insert into shifts (date, type, user_id, person_name, start_time, end_time, until_close, all_day, description, note, break_min, recurring_id)
  select d::date, r.type, r.user_id, r.person_name, r.start_time, r.end_time, r.until_close, r.all_day, r.description, r.note, r.break_min, r.id
  from recurring_shifts r
  cross join lateral generate_series(greatest(r.starts_on, v_today)::timestamp, (v_today + p_weeks * 7)::timestamp, interval '1 day') d
  where r.active and extract(isodow from d)::int = r.weekday and (r.ends_on is null or d::date <= r.ends_on)
    and not exists (select 1 from recurring_skips k where k.recurring_id = r.id and k.date = d::date)
  on conflict (recurring_id, date) where recurring_id is not null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 2. Namen vergelijken zonder hoofdletters, spaties of accenten: "Bjorn" en "Björn" zijn dezelfde voornaam
create or replace function norm_name(t text) returns text language sql immutable as
$$ select translate(lower(btrim(t)), 'áàâäãåéèêëíìîïóòôöõúùûüýÿñçšž', 'aaaaaaeeeeiiiiooooouuuuyyncsz') $$;

create or replace function link_roster_names() returns void language plpgsql security definer set search_path = public as $$
begin
  with names as (
    select norm_name(split_part(btrim(name), ' ', 1)) as fn, (array_agg(id))[1] as id, count(*) as n
    from profiles where status = 'goedgekeurd' group by 1
  )
  update shifts s set user_id = n.id, person_name = null
  from names n where s.user_id is null and s.person_name is not null and n.n = 1 and norm_name(s.person_name) = n.fn;

  with names as (
    select norm_name(split_part(btrim(name), ' ', 1)) as fn, (array_agg(id))[1] as id, count(*) as n
    from profiles where status = 'goedgekeurd' group by 1
  )
  update recurring_shifts r set user_id = n.id, person_name = null
  from names n where r.user_id is null and r.person_name is not null and n.n = 1 and norm_name(r.person_name) = n.fn;

  with names as (
    select norm_name(split_part(btrim(name), ' ', 1)) as fn, (array_agg(id))[1] as id, count(*) as n
    from profiles where status = 'goedgekeurd' group by 1
  )
  update unavailability u set user_id = n.id, person_name = null
  from names n where u.user_id is null and u.person_name is not null and n.n = 1 and norm_name(u.person_name) = n.fn;
end $$;
revoke execute on function link_roster_names() from public, anon, authenticated;

-- 3. Koppel nu meteen: de diensten, vaste diensten en onbeschikbare dagen van "Bjorn" gaan naar het account "Björn"
select link_roster_names();

-- ---------- Toegang via de Data API ----------
-- Alleen ingelogde gebruikers (rol "authenticated"); wat ze mogen zien/doen bepalen de RLS-regels hierboven.
-- Zo werkt dit ook als "Grant API access to new tables automatically" bij het maken van het project uit stond.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
