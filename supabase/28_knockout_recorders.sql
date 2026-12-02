-- =====================================================================================================
-- 28_knockout_recorders.sql  -  v26am. Run after 27. Safe to re-run.
-- Recorder of the knockout qualification round: JSON text, for example {"MAIN":"<player id>","PLATE":"<player id>"}
-- =====================================================================================================
alter table public.tournaments add column if not exists "koRecorders" text not null default '';
