-- =====================================================================================================
-- 09_ladies_points_24_to_1.sql  (v26n)  Ladies Beginners League ranking points 24 -> 1 and recalculation
--
-- The points table lives in public.league_points_top() (07_league_admin.sql) and in LEAGUE_POINTS in js/engine.js:
--     Ladies Div 1: 24 23 22 21 20 19 18 17      Div 2: 16 15 14 13 12 11 10 9      Div 3: 8 7 6 5 4 3 2 1
--     (it used to be 48 -> 25, as League A)      League A 48 -> 25 and League B 24 -> 1 are unchanged.
-- Americano scoring (win 3, tie 1, game difference, games won) is unchanged: only the points paid per finishing place changed.
--
-- Run AFTER 07_league_admin.sql. Safe to run any number of times. Recalculates the weekly and the overall ranking of the Ladies
-- league from week 1 (every generated or finished day, in day order); other leagues are not touched.
-- =====================================================================================================
select public.league_rebuild_rankings(id, 1) as league_days_rebuilt
  from public.leagues where name = 'Ladies Beginners League';

-- Check (read only): the points the Ladies divisions pay per place
-- select d.name, p as place, public.league_award_points(d.id, p) as points
--   from public."leagueDivisions" d, generate_series(1, 8) p
--  where d."leagueId" = (select id from leagues where name = 'Ladies Beginners League') order by d.number, p;
