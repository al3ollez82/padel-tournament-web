-- =====================================================================================================
-- 31_special_format.sql  -  v26aq. Run after 30. Safe to re-run. Nothing is deleted.
-- Qualification Draw Seeding Method (OVERALL | GROUP | NONE) and the pool brackets of the special format.
-- =====================================================================================================
alter table public.tournaments add column if not exists "qualSeeding" text not null default 'OVERALL';
alter table public.tournaments add column if not exists "poolConfig" text not null default '';
alter table public.matches add column if not exists "loserNextMatchId" text not null default '';
alter table public.matches add column if not exists "loserNextSide" text not null default '';
alter table public.tournaments drop constraint if exists tournaments_qualseeding_chk;
alter table public.tournaments add constraint tournaments_qualseeding_chk check ("qualSeeding" in ('OVERALL', 'GROUP', 'NONE'));
-- pool brackets are matches of the draws POOL1 and POOL2
alter table public.matches drop constraint if exists matches_draw_chk;
alter table public.matches add constraint matches_draw_chk check (draw in ('', 'MAIN', 'PLATE', 'POOL1', 'POOL2'));

-- MIX Tournament - 28th November - UAE National Day uses the special format (only while no knockout match exists yet)
update public.tournaments t set "qualSeeding" = 'NONE', "drawOption" = 'BOTH'
 where t.name ilike '%UAE National Day%' and t."qualSeeding" <> 'NONE'
   and not exists (select 1 from public.matches m where m."tournamentId" = t.id and m.stage <> 'GROUP');
