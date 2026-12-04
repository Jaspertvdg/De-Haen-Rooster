-- Rooster De Haen – migratie 008: pauze bij vaste diensten, en koppelen op voornaam zonder letten op accenten (Bjorn = Björn)
-- Voor een database waarop de eerdere migraties (t/m 007) zijn uitgevoerd. Plak dit in Supabase → SQL Editor → Run.
-- LET OP: niet door mij tegen een echt Supabase-project uitgevoerd; wel op een lokale Postgres 16 getest.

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
