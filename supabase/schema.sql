-- Rooster De Haen – databaseschema voor Supabase (Postgres + Auth + RLS)
-- LET OP: dit schema is een uitgewerkt ontwerp dat bij de datastructuur van js/store.js hoort,
-- maar is NIET uitgevoerd of getest tegen een echte Supabase-omgeving.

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
  break_min   int  not null default 0 check (break_min >= 0),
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
  break_min     int  not null default 0,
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

-- Pas na goedkeuring wordt het rooster aangepast: doe dit atomair in de database.
create function approve_swap(p_id uuid, p_note text default '') returns void
language plpgsql security definer as $$
declare r swap_requests%rowtype;
begin
  if not is_manager() then raise exception 'Alleen een bedrijfsmanager mag ruilverzoeken goedkeuren'; end if;
  select * into r from swap_requests where id = p_id and status = 'geaccepteerd' for update;
  if not found then raise exception 'Verzoek niet gevonden of al afgehandeld'; end if;
  update shifts set user_id = r.to_user   where id = r.shift_id and user_id = r.from_user;
  if not found then raise exception 'Het rooster is intussen gewijzigd'; end if;
  if r.swap_shift_id is not null then
    update shifts set user_id = r.from_user where id = r.swap_shift_id and user_id = r.to_user;
    if not found then raise exception 'Het rooster is intussen gewijzigd'; end if;
  end if;
  update swap_requests set status = 'goedgekeurd', decided_at = now(), decided_by = auth.uid(), manager_note = p_note where id = p_id;
end $$;
