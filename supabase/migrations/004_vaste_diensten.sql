-- Rooster De Haen – migratie 004: vaste diensten (elke week herhaald)
-- Voor een database waarop de eerdere migraties al zijn uitgevoerd (002 en 003). Plak dit in Supabase → SQL Editor → Run.
-- Hierna kun je supabase/import-vaste-diensten.sql uitvoeren.
-- LET OP: niet door mij tegen een echt Supabase-project uitgevoerd; wel op een lokale Postgres 16 getest.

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
