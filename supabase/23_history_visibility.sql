-- =====================================================================================================
-- 23_history_visibility.sql  -  v26ab. Run after 22. Safe to re-run.
-- Lifecycle: coming (starts in the future) -> active (running) -> closed (finished) -> History.
--   "inHistory"           generated flag on tournaments and leagues: true exactly when the event is closed
--   dashboard_tournaments / dashboard_leagues : ONLY active and coming events, with phase = 'active' | 'coming'
--   history_tournaments / history_leagues     : ONLY closed events (the History page and /api/tournaments/history, /api/leagues/history)
-- A closed tournament has status 'closed' and stage 'FINISHED'; a closed league has status 'closed'. The app moves them there by itself
-- (last final played / last league day finished / organizer "Mark as Closed").
-- =====================================================================================================
alter table public.tournaments add column if not exists "inHistory" boolean generated always as (coalesce(status, '') = 'closed' or coalesce(stage, '') = 'FINISHED') stored;
alter table public.leagues     add column if not exists "inHistory" boolean generated always as (coalesce(status, '') = 'closed') stored;

create or replace view public.dashboard_tournaments as
select t.id, t.name, t.date, t.category, t.type, t.stage, t.status, t."isActive", t."inHistory",
       case when t.date > to_char(current_date, 'YYYY-MM-DD') then 'coming' else 'active' end as phase
  from public.tournaments t
 where not t."inHistory";

create or replace view public.dashboard_leagues as
select l.id, l.name, l."startDate", l.gender, l.status, l."inHistory",
       case when l."startDate" > to_char(current_date, 'YYYY-MM-DD')
             and not exists (select 1 from public."leagueWeeks" w where w."leagueId" = l.id and w.status <> 'SCHEDULED')
            then 'coming' else 'active' end as phase
  from public.leagues l
 where not l."inHistory";

create or replace view public.history_tournaments as
select t.id, t.name, t.date, t.category, t.type, t.theme, t."closedAt", true as in_history from public.tournaments t where t."inHistory";

create or replace view public.history_leagues as
select l.id, l.name, l."startDate" as date, l.gender, true as in_history from public.leagues l where l."inHistory";

revoke all on public.dashboard_tournaments, public.dashboard_leagues, public.history_tournaments, public.history_leagues from anon, authenticated;
