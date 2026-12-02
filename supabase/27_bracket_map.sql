-- =====================================================================================================
-- 27_bracket_map.sql  -  v26ak. Run after 26. Safe to re-run.
-- The predefined Main / Plate bracket map of a Group Stage tournament: JSON text, for example
--   {"MAIN":{"size":8,"slots":["1.1","2.3","1.4","2.2","1.2","2.4","1.3","2.1"]},"PLATE":{"size":16,"slots":["1.5","BYE", ...]}}
-- A slot is "<group number>.<rank>" (groups in name order), "BYE" or "" (open).
-- =====================================================================================================
alter table public.tournaments add column if not exists "bracketMap" text not null default '';
