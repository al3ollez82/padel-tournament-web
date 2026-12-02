-- =====================================================================================================
-- 30_knockout_formats.sql  -  v26ap. Run after 29. Safe to re-run. Nothing is deleted or changed.
-- tournaments."koFormats": JSON text, the match format of every knockout stage, for example
--   {"SEMI":{"sets":2,"tiebreak":true,"target":10},"FINAL":{"sets":2,"tiebreak":true,"target":10}}   (empty = one set everywhere, as before)
-- matches."setScores": JSON text with the set by set result of a knockout match, for example {"sets":[[6,4],[3,6]],"tb":[10,8]}
-- =====================================================================================================
alter table public.tournaments add column if not exists "koFormats" text not null default '';
alter table public.matches add column if not exists "setScores" text not null default '';
