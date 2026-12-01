-- Rooster De Haen – migratie 005: diensten met alleen een begintijd hebben nog geen eindtijd (en zijn dus niet "tot sluit")
-- Voor een database waarop het rooster en de vaste diensten al zijn geïmporteerd (migraties 003 en 004 gedraaid).
-- Plak dit in Supabase → SQL Editor → Run. De manager ziet deze diensten daarna in de app met "eindtijd invullen".
-- LET OP: niet door mij tegen een echt Supabase-project uitgevoerd; wel op een lokale Postgres 16 getest.

-- 1. Vier diensten uit het rooster waar alleen een begintijd stond
with v(fn, d, st) as (values ('Sharon', date '2026-10-02', time '08:00'), ('Ivone', date '2026-11-04', time '12:00'),
                             ('Benine', date '2026-12-19', time '12:00'), ('Fay', date '2026-12-19', time '12:00'))
update shifts s set until_close = false
from v
where s.date = v.d and s.start_time = v.st and s.until_close and s.end_time is null and not s.all_day and s.type <> 'agenda'
  and (lower(btrim(s.person_name)) = lower(v.fn)
       or s.user_id in (select id from profiles where lower(split_part(btrim(name), ' ', 1)) = lower(v.fn)));

-- 2. Vaste diensten van Benine en Fay op zaterdag 12:00, en de diensten die daaruit al zijn aangemaakt
with t as (
  select r.id from recurring_shifts r
  where r.weekday = 6 and r.start_time = time '12:00' and r.until_close and r.end_time is null and r.type <> 'agenda'
    and (lower(btrim(r.person_name)) in ('benine', 'fay')
         or r.user_id in (select id from profiles where lower(split_part(btrim(name), ' ', 1)) in ('benine', 'fay')))
), u as (
  update recurring_shifts set until_close = false where id in (select id from t) returning id
)
update shifts set until_close = false where recurring_id in (select id from t) and until_close and end_time is null;
