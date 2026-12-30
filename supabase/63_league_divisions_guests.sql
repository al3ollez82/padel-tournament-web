-- 26dh: leagues with 1 to 12 divisions, a scoring format per division, guest players and the league's audit history.
-- Run once after 62 and BEFORE the functions and the website of 26dh are deployed. Safe to run twice.
-- It only adds: no existing column, row, result, ranking or point is changed or removed. The version before 26dh keeps working on it.
-- Works on Azure Database for PostgreSQL and on Supabase (nothing here needs auth.users or storage).

begin;

-- ------------------------------------------------------------------------------------------------ settings
-- 0 = no limit
alter table public.leagues add column if not exists "maxGuestsPerDivision" integer not null default 0;
alter table public.leagues add column if not exists "maxGuestAppearances"  integer not null default 0;
-- scoringTarget 0 = the division follows the league's Total games, exactly as before
alter table public."leagueDivisions" add column if not exists "scoringSystem" text    not null default 'GAMES';
alter table public."leagueDivisions" add column if not exists "scoringTarget" integer not null default 0;
-- the format a league day is played with ('' = games, every day before 26dh) and the points of 1st place when the number of divisions changed later (0 = the normal table)
alter table public."leagueWeeks" add column if not exists "scoringSystem" text    not null default '';
alter table public."leagueWeeks" add column if not exists "pointsTop"     integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'leagues_guest_limits_chk') then
    alter table public.leagues add constraint leagues_guest_limits_chk check ("maxGuestsPerDivision" between 0 and 12 and "maxGuestAppearances" between 0 and 12);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'league_divisions_scoring_chk') then
    alter table public."leagueDivisions" add constraint league_divisions_scoring_chk
      check ("scoringSystem" in ('GAMES', 'POINTS') and "scoringTarget" between 0 and 99 and ("scoringSystem" = 'GAMES' or "scoringTarget" > 0));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'league_weeks_scoring_chk') then
    alter table public."leagueWeeks" add constraint league_weeks_scoring_chk check ("scoringSystem" in ('', 'GAMES', 'POINTS') and "pointsTop" >= 0);
  end if;
end $$;

-- at most 12 divisions in a league, whatever writes the row
create or replace function public.league_division_limit() returns trigger language plpgsql set search_path = public as $$
begin
  if (select count(*) from public."leagueDivisions" d where d."leagueId" = new."leagueId" and d.id <> new.id) >= 12 then
    raise exception 'A league has at most 12 divisions.';
  end if;
  return new;
end $$;
drop trigger if exists league_division_limit on public."leagueDivisions";
create trigger league_division_limit before insert on public."leagueDivisions" for each row execute function public.league_division_limit();

-- ------------------------------------------------------------------------------------------------ guests
-- One row = one player, one league day, one division that is not the home division. The player and the permanent membership are not copied or changed.
create table if not exists public."leagueGuests" (
  id text primary key,
  "leagueId"       text not null references public.leagues (id) on delete cascade,
  "divisionId"     text not null references public."leagueDivisions" (id) on delete cascade,
  "weekId"         text not null references public."leagueWeeks" (id) on delete cascade,
  "weekNo"         integer not null default 0,
  "playerId"       text not null references public.players (id) on delete cascade,
  "homeLeagueId"   text not null default '',
  "homeDivisionId" text not null default '',
  "createdBy"      text not null default '',
  "createdAt"      text not null default '',
  constraint league_guests_once unique ("weekId", "playerId"),
  constraint league_guests_not_home check ("homeDivisionId" <> "divisionId")
);
create index if not exists league_guests_player_idx on public."leagueGuests" ("playerId");
create index if not exists league_guests_league_idx on public."leagueGuests" ("leagueId", "weekNo");

-- ------------------------------------------------------------------------------------------------ audit history (append-only)
-- Who did what, when: ids only, never a player's name. No foreign keys: the history outlives a deleted league or player.
create table if not exists public."leagueAudit" (
  id text primary key,
  "leagueId"   text not null,
  "leagueName" text not null default '',
  at           text not null,
  "byId"       text not null default '',
  action       text not null,
  "divisionId" text not null default '',
  "playerId"   text not null default '',
  detail       text not null default ''
);
create index if not exists league_audit_at_idx on public."leagueAudit" (at desc);
create or replace function public.league_audit_append_only() returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name;
end $$;
drop trigger if exists league_audit_append_only on public."leagueAudit";
create trigger league_audit_append_only before update or delete on public."leagueAudit" for each row execute function public.league_audit_append_only();

-- ------------------------------------------------------------------------------------------------ access
-- As the other league tables: organizers may read, nobody writes directly; the server function (service role) does.
alter table public."leagueGuests" enable row level security;
alter table public."leagueAudit"  enable row level security;
revoke all on public."leagueGuests", public."leagueAudit" from anon, authenticated;
grant select on public."leagueGuests", public."leagueAudit" to authenticated;
grant all on public."leagueGuests", public."leagueAudit" to service_role;      -- the trigger above keeps the history append-only for everybody
drop policy if exists lguests_read on public."leagueGuests";
create policy lguests_read on public."leagueGuests" for select to authenticated using (public.is_organizer());
drop policy if exists laudit_read on public."leagueAudit";
create policy laudit_read on public."leagueAudit" for select to authenticated using (public.is_organizer());
revoke all on function public.league_division_limit(), public.league_audit_append_only() from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------ the SQL-editor ranking helpers
-- league_rebuild_ranking (07) is a second copy of the ranking rules for use by hand; the app never calls it. It knows neither guests nor leagues
-- with more than three divisions, so it now refuses such a day instead of storing a wrong ranking.
do $$
begin
  if to_regprocedure('public.league_rebuild_ranking_internal(text)') is null then return; end if;
  if to_regprocedure('public.league_rebuild_ranking_base(text)') is null then
    alter function public.league_rebuild_ranking_internal(text) rename to league_rebuild_ranking_base;
  end if;
  execute $f$
    create or replace function public.league_rebuild_ranking_internal(p_week_id text) returns integer
    language plpgsql security definer set search_path = public as $w$
    begin
      if exists (select 1 from public."leagueGuests" g where g."weekId" = p_week_id)
         or exists (select 1 from public."leagueWeeks" w where w.id = p_week_id
                    and (w."pointsTop" > 0 or (select count(*) from public."leagueDivisions" d where d."leagueId" = w."leagueId") > 3)) then
        raise exception 'This league day has guest players or a longer points ladder. Use "Recalculate rankings" in the app (League > Rankings).';
      end if;
      return public.league_rebuild_ranking_base(p_week_id);
    end $w$ $f$;
  revoke all on function public.league_rebuild_ranking_internal(text), public.league_rebuild_ranking_base(text) from public, anon, authenticated;
end $$;

commit;
notify pgrst, 'reload schema';
