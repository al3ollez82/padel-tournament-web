-- =====================================================================================================
-- 35_rank_overrides.sql  -  v26at. Run after 34. Safe to re-run.
-- tournaments."rankOverrides": JSON { "<teamId>": rank } = teams the organizer fixed at a rank of the Overall Ranking (a special exception).
-- =====================================================================================================
alter table public.tournaments add column if not exists "rankOverrides" text not null default '';
