-- Rooster De Haen – vaste diensten (elke week herhaald) volgens het vaste weekpatroon
-- Voer EERST supabase/migrations/004_vaste_diensten.sql uit. Daarna plak je dit bestand in Supabase → SQL Editor → Run.
--
-- De vaste diensten gelden vanaf maandag 21 december 2026 (daarvoor staat het rooster al in de database).
-- De diensten zelf worden door de app automatisch voor de komende 12 weken aangemaakt en blijven elke week terugkomen,
-- totdat de manager de vaste dienst stopt (menu → Vaste diensten). Namen zonder account worden gekoppeld zodra het
-- account met die voornaam is goedgekeurd, net als bij het gewone rooster.
-- Veiligheid: bestaan er al vaste diensten, dan stopt het script zonder iets toe te voegen.
do $$ begin
  if exists (select 1 from recurring_shifts) then
    raise exception 'Er bestaan al vaste diensten. Import afgebroken om dubbele diensten te voorkomen.';
  end if;
end $$;

-- 27 vaste diensten
insert into recurring_shifts (weekday, type, person_name, start_time, end_time, until_close, starts_on) values
  (2, 'bediening', 'Anita', '09:00', '14:00', false, '2026-12-21'),
  (2, 'bediening', 'Lucas', '18:00', null, true, '2026-12-21'),
  (2, 'keuken', 'Tom', '12:00', '21:00', false, '2026-12-21'),
  (2, 'bediening', 'Zoe', '12:00', '18:00', false, '2026-12-21'),
  (3, 'bediening', 'Anita', '09:00', '14:00', false, '2026-12-21'),
  (3, 'bediening', 'Bjorn', '12:00', '18:00', false, '2026-12-21'),
  (3, 'spoelkeuken', 'Lize', '18:00', null, true, '2026-12-21'),
  (3, 'keuken', 'Nils', '11:00', '21:00', false, '2026-12-21'),
  (3, 'bediening', 'Ole', '18:00', '22:00', false, '2026-12-21'),
  (3, 'bediening', 'Zoe', '18:00', null, true, '2026-12-21'),
  (4, 'bediening', 'Anita', '09:00', '14:00', false, '2026-12-21'),
  (4, 'bediening', 'Dana', '17:00', null, true, '2026-12-21'),
  (4, 'spoelkeuken', 'Lize', '20:00', null, true, '2026-12-21'),
  (4, 'keuken', 'Nils', '12:00', '21:00', false, '2026-12-21'),
  (4, 'bediening', 'Romy', '18:00', null, true, '2026-12-21'),
  (4, 'keuken', 'Tom', '12:00', '21:00', false, '2026-12-21'),
  (4, 'bediening', 'Yvonne', '12:00', '18:00', false, '2026-12-21'),
  (5, 'bediening', 'Dana', '15:00', '21:00', false, '2026-12-21'),
  (5, 'bediening', 'Fay', '12:00', '18:00', false, '2026-12-21'),
  (5, 'keuken', 'Tom', '12:00', '21:00', false, '2026-12-21'),
  (5, 'bediening', 'Yvonne', '09:00', '14:00', false, '2026-12-21'),
  (6, 'bediening', 'Benine', '12:00', null, false, '2026-12-21'),
  (6, 'bediening', 'Dana', '10:00', '18:00', false, '2026-12-21'),
  (6, 'bediening', 'Fay', '12:00', null, false, '2026-12-21'),
  (6, 'bediening', 'Kate', '12:00', '17:00', false, '2026-12-21'),
  (6, 'spoelkeuken', 'Lize', '18:00', null, true, '2026-12-21'),
  (6, 'keuken', 'Nils', '17:00', '21:00', false, '2026-12-21');

-- 4 vaste agenda-items (hele dag)
insert into recurring_shifts (weekday, type, all_day, description, starts_on) values
  (1, 'agenda', true, 'Gesloten', '2026-12-21'),
  (3, 'agenda', true, 'Big band', '2026-12-21'),
  (6, 'agenda', true, 'Repair club', '2026-12-21'),
  (7, 'agenda', true, 'Gesloten', '2026-12-21');

-- Koppel aan bestaande, goedgekeurde accounts met dezelfde voornaam en maak de eerste diensten aan
select link_roster_names();
select materialize_recurring(12);
