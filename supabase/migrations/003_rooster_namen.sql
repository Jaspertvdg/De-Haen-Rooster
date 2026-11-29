-- Rooster De Haen – migratie 003: diensten op voornaam bewaren en automatisch koppelen aan het account
-- Voor een database waarop schema.sql (of migratie 002) al is uitgevoerd. Plak dit in Supabase → SQL Editor → Run.
-- Hierna kun je supabase/import-rooster.sql uitvoeren.
-- LET OP: niet door mij tegen een echt Supabase-project uitgevoerd; wel op een lokale Postgres 16 getest.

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
