-- =====================================================================================================
-- 26_league_close_knockout.sql  -  v26ag. Run after 25. Safe to re-run.
-- League closing (closing time + the final top three stored for good) and the knockout settings of a tournament
-- (knockout size, bracket confirmation).
-- =====================================================================================================
alter table public.leagues add column if not exists "closedAt" text not null default '';
alter table public.leagues add column if not exists "podium"   text not null default '';
alter table public.tournaments add column if not exists "knockoutSize"     text not null default '';
alter table public.tournaments add column if not exists "bracketConfirmed" text not null default '';
