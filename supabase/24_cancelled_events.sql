-- =====================================================================================================
-- 24_cancelled_events.sql  -  v26ad. Run after 23. Safe to re-run.
-- A tournament or league can now be CANCELLED (status 'cancelled'). It is treated like a closed event: it leaves the dashboards at once and stays
-- in History (labelled Cancelled). Nothing is deleted. Also widens the status checks and rebuilds the "inHistory" flag and the views of file 23.
-- =====================================================================================================
alter table public.tournaments drop constraint if exists tournaments_status_chk;
alter table public.tournaments add constraint tournaments_status_chk check (status in ('active', 'closed', 'cancelled'));
alter table public.leagues drop constraint if exists leagues_status_chk;
alter table public.leagues add constraint leagues_status_chk check (status in ('active', 'closed', 'cancelled'));

drop view if exists public.dashboard_tournaments, public.dashboard_leagues, public.history_tournaments, public.history_leagues;
alter table public.tournaments drop column if exists "inHistory";
alter table public.leagues drop column if exists "inHistory";
alter table public.tournaments add column "inHistory" boolean generated always as (coalesce(status, '') in ('closed', 'cancelled') or coalesce(stage, '') = 'FINISHED') stored;
alter table public.leagues     add column "inHistory" boolean generated always as (coalesce(status, '') in ('closed', 'cancelled')) stored;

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
