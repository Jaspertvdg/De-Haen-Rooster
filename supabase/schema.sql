-- Rooster De Haen – databaseschema voor Supabase (Postgres + Auth + Row Level Security)
-- Plak dit hele bestand in Supabase → SQL Editor en klik op Run. Eenmalig uitvoeren op een lege database.
-- LET OP: dit schema is niet door mij tegen een echt Supabase-project uitgevoerd; controleer de uitvoer op fouten.

create type shift_type   as enum ('agenda','bediening','keuken','spoelkeuken','improductief','beschikbaar','onbeschikbaar');
create type request_status as enum ('in_afwachting','goedgekeurd','afgewezen');
create type swap_status  as enum ('aangeboden','geaccepteerd','goedgekeurd','afgewezen');

-- users: koppeling met Supabase Auth (e-mail + wachtwoord)
create table profiles (
  id        uuid primary key references auth.users(id) on delete cascade,
  name      text not null,
  email     text not null unique,
  role      text not null default 'medewerker' check (role in ('medewerker','manager')),
  dept      text check (dept in ('bediening','keuken','spoelkeuken'))
);

create table shifts (
  id          uuid primary key default gen_random_uuid(),
  date        date not null,
  start_time  time,
  end_time    time,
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
  read       boolean not null default false
);

create table settings (            -- één rij
  id boolean primary key default true check (id),
  auto_approve_hours boolean not null default true
);
insert into settings default values;

-- ---------- Row Level Security ----------
create function is_manager() returns boolean language sql stable security definer as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'manager') $$;

alter table profiles       enable row level security;
alter table shifts         enable row level security;
alter table unavailability enable row level security;
alter table swap_requests  enable row level security;
alter table time_entries   enable row level security;
alter table notifications  enable row level security;
alter table settings       enable row level security;

create policy "profiles lezen"   on profiles for select to authenticated using (true);
create policy "profiles beheren" on profiles for all    to authenticated using (is_manager()) with check (is_manager());

create policy "rooster lezen"    on shifts for select to authenticated using (true);
create policy "rooster beheren"  on shifts for all    to authenticated using (is_manager()) with check (is_manager());

-- goedgekeurde onbeschikbaarheid is zichtbaar in het rooster voor iedereen
create policy "onb lezen"   on unavailability for select to authenticated using (status = 'goedgekeurd' or user_id = auth.uid() or is_manager());
create policy "onb indienen" on unavailability for insert to authenticated with check (user_id = auth.uid() and status = 'in_afwachting');
create policy "onb intrekken" on unavailability for delete to authenticated using ((user_id = auth.uid() and status = 'in_afwachting') or is_manager());
create policy "onb beslissen" on unavailability for update to authenticated using (is_manager()) with check (is_manager());

create policy "ruil lezen" on swap_requests for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid() or (to_user is null and status = 'aangeboden') or is_manager());
create policy "ruil aanmaken" on swap_requests for insert to authenticated with check (from_user = auth.uid());
create policy "ruil bijwerken" on swap_requests for update to authenticated
  using (from_user = auth.uid() or to_user = auth.uid() or (to_user is null and status = 'aangeboden') or is_manager());
create policy "ruil intrekken" on swap_requests for delete to authenticated using (from_user = auth.uid() or is_manager());

create policy "uren lezen"   on time_entries for select to authenticated using (user_id = auth.uid() or is_manager());
create policy "uren invoeren" on time_entries for insert to authenticated with check (user_id = auth.uid());
create policy "uren wijzigen" on time_entries for update to authenticated using (user_id = auth.uid() or is_manager());
create policy "uren verwijderen" on time_entries for delete to authenticated using (user_id = auth.uid() or is_manager());

create policy "meldingen lezen"     on notifications for select to authenticated using (user_id = auth.uid());
create policy "meldingen bijwerken" on notifications for update to authenticated using (user_id = auth.uid());
create policy "meldingen aanmaken"  on notifications for insert to authenticated with check (true);

create policy "instellingen lezen"  on settings for select to authenticated using (true);
create policy "instellingen wijzigen" on settings for update to authenticated using (is_manager());

-- ---------- Profiel automatisch aanmaken bij een nieuwe inlog ----------
-- De allereerste gebruiker wordt bedrijfsmanager. Daarna: rol en afdeling komen uit app_metadata
-- (alleen instelbaar via de admin-API/Edge Function, niet door de gebruiker zelf).
create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  if not exists (select 1 from profiles) then v_role := 'manager';
  else v_role := case when new.raw_app_meta_data->>'role' = 'manager' then 'manager' else 'medewerker' end;
  end if;
  insert into profiles (id, email, name, role, dept)
  values (
    new.id, new.email,
    coalesce(nullif(new.raw_user_meta_data->>'name', ''), initcap(split_part(new.email, '@', 1))),
    v_role,
    case when v_role = 'manager' then null else nullif(new.raw_app_meta_data->>'dept', '') end
  ) on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- ---------- Toegang via de Data API ----------
-- Alleen ingelogde gebruikers (rol "authenticated"); wat ze mogen zien/doen bepalen de RLS-regels hierboven.
-- Zo werkt dit schema ook als "Grant API access to new tables automatically" bij het maken van het project uit stond.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
