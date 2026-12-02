-- Rooster De Haen – migratie 006: volgorde van verzoeken om vrij ("jij bent de 3e die op deze dag vrij vraagt")
-- Voor een database waarop de eerdere migraties al zijn uitgevoerd. Plak dit in Supabase → SQL Editor → Run.
-- LET OP: niet door mij tegen een echt Supabase-project uitgevoerd; wel op een lokale Postgres 16 getest.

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
