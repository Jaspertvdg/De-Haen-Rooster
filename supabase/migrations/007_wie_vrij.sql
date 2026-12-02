-- Rooster De Haen – migratie 007: zien wie er op een dag al vrij heeft gevraagd
-- Voor een database waarop de eerdere migraties (t/m 006) zijn uitgevoerd. Plak dit in Supabase → SQL Editor → Run.
-- LET OP: niet door mij tegen een echt Supabase-project uitgevoerd; wel op een lokale Postgres 16 getest.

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
