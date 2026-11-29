-- Rooster De Haen – migratie 002: aanmelden met goedkeuring, pushmeldingen, pauze bij uren, "tot sluit"
-- Voor een database waarop je eerder supabase/schema.sql hebt uitgevoerd. Plak dit in Supabase → SQL Editor → Run.
-- Bestaande accounts blijven werken: ze krijgen de status "goedgekeurd".
-- LET OP: niet door mij tegen een echt Supabase-project uitgevoerd; controleer de uitvoer op fouten.

-- 1. Nieuwe kolommen en tabellen
alter table profiles add column if not exists status request_status not null default 'goedgekeurd';  -- bestaande accounts: goedgekeurd
alter table profiles alter column status set default 'in_afwachting';                                 -- nieuwe accounts: wachten
alter table profiles add column if not exists requested_at timestamptz not null default now();
alter table profiles add column if not exists decided_at   timestamptz;
alter table profiles add column if not exists decided_by   uuid references profiles(id);
alter table profiles add column if not exists manager_note text not null default '';
alter table shifts       add column if not exists until_close boolean not null default false;
alter table time_entries add column if not exists break_min int not null default 0 check (break_min >= 0);
alter table notifications add column if not exists pushed_at timestamptz;

alter table profiles drop constraint if exists profiles_dept_check;
alter table profiles add constraint profiles_dept_check check (dept in ('bediening','keuken','spoelkeuken'));
alter type shift_type add value if not exists 'spoelkeuken';

create table if not exists push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references profiles(id) on delete cascade,
  p256dh     text not null,
  auth_key   text not null,
  created_at timestamptz not null default now()
);
alter table push_subscriptions enable row level security;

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

-- ---------- Toegang via de Data API ----------
-- Alleen ingelogde gebruikers (rol "authenticated"); wat ze mogen zien/doen bepalen de RLS-regels hierboven.
-- Zo werkt dit ook als "Grant API access to new tables automatically" bij het maken van het project uit stond.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
