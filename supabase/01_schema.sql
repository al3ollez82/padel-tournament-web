-- =====================================================================================================
-- 01_schema.sql  -  JVT Padel Community: the full schema (fresh install).
-- Run this in Supabase > SQL Editor ONLY if you are starting from empty tables.
-- If you already created the tables by hand, run 02_upgrade_existing.sql instead.
--
-- Conventions (so the existing app code keeps working unchanged):
--   * Column names keep their camelCase spelling and are therefore QUOTED in SQL: "tournamentId".
--   * Text columns are NOT NULL DEFAULT '' (the app uses '' for "empty", never null).
--   * Dates and times stay as text ('2026-10-10', '16:00', ISO timestamps) exactly as the app sends them.
--   * List columns (playerIds, teamIds, ...) are real arrays: text[]. supabase-js returns them as JS arrays.
-- =====================================================================================================

create table if not exists public.players (
  id              text primary key,
  username        text not null,
  "firstName"     text not null default '',
  "lastName"      text not null default '',
  gender          text not null default '',
  level           text not null default '',
  phone           text not null default '',
  address         text not null default '',
  "joinedOn"      text not null default '',
  "passwordHash"  text not null default '',      -- legacy SHA-256 hash; emptied after the player's first login on Supabase
  salt            text not null default '',
  role            text not null default 'player',
  "preferredSide" text not null default '',
  "preferredTheme" text not null default 'default',
  "photoUrl"      text not null default '',
  ranking         integer,                                    -- v9: 1 = best, NULL = not ranked yet. Used to split Main / Plate draws.
  email           text not null default '',                   -- v9: optional contact email (NOT the login; private like phone)
  is_jvt_resident  boolean not null default true,              -- v26i: every new account starts as a JVT resident; only the organizer changes it. false = Non JVT: limited access (see accessFor in js/engine.js)
  allow_players_create_match boolean not null default false,   -- v26h: the organizer switch "Enable Create Match & View Matches for Players" (kept in step on every organizer / admin row)
  "authId"        uuid unique references auth.users (id) on delete set null,   -- link to Supabase Auth
  constraint players_role_chk check (role in ('player', 'organizer', 'admin'))
);

create table if not exists public.tournaments (
  id              text primary key,
  name            text not null,
  level           text not null default '',
  date            text not null default '',
  location        text not null default '',
  "fixedPairs"    boolean not null default false,
  capacity        integer not null default 0,
  "isActive"      boolean not null default true,
  fees            numeric not null default 0,
  stage           text not null default 'REGISTRATION',
  type            text not null default 'GROUP_STAGE',
  "scoringMode"   text not null default '',
  "scoringTarget" integer not null default 0,
  "drawOption"    text not null default 'MAIN',
  "imageUrl"      text not null default '',
  status          text not null default 'active',
  "closedAt"      text not null default '',
  "whatsappGroupLink" text not null default '',               -- v9: invite link of the tournament's WhatsApp group
  "isTestTournament" boolean not null default false,          -- v26b: Americano (Test Mode): only an organizer can enter players; hidden from public lists
  category        text not null default 'MIX',                -- v11: Tournament Type - MEN, LADIES or MIX (Mix Double)
  "leagueId"      text not null default '',                   -- v11: the league this tournament belongs to ('' = none)
  "waitingList"   boolean not null default false,             -- v13: extra players can join a waiting list when the tournament is full
  "partnerPicks"  text[] not null default '{}',               -- v26k: Americano "Top 2 per group + partner selection": 'seedId>partnerId' entries
  "drawMethod"    text not null default 'GROUP',              -- v26g: Americano only. GROUP (top 50% of each group) | OVERALL (top 50% by total points) | GROUP_PRIORITY (top half of the groups)
  constraint tournaments_category_chk check (category in ('MEN', 'LADIES', 'MIX')),
  constraint tournaments_status_chk check (status in ('active', 'closed')),
  constraint tournaments_draw_chk   check ("drawOption" in ('MAIN', 'PLATE', 'BOTH'))
);

create table if not exists public.teams (
  id             text primary key,
  "tournamentId" text not null references public.tournaments (id) on delete cascade,
  "playerIds"    text[] not null default '{}',
  "enrolledOn"   text not null default ''
);

create table if not exists public.groups (
  id             text primary key,
  "tournamentId" text not null references public.tournaments (id) on delete cascade,
  name           text not null default '',
  "teamIds"      text[] not null default '{}',
  "playerIds"    text[] not null default '{}',
  capacity       integer not null default 0
);

-- v26r: a group's court, first start time, minutes per round and its group organizer (safe to run on an existing database)
alter table public.groups add column if not exists "courtId"      text not null default '';
alter table public.groups add column if not exists "startTime"    text not null default '';
alter table public.groups add column if not exists "roundMinutes" integer not null default 30;
alter table public.groups add column if not exists "organizerId"  text not null default '';
alter table public.groups add column if not exists "courtIds"     text[] not null default '{}';   -- v26s: several courts per group (rotating)
alter table public.groups add column if not exists "fromTime"     text not null default '';       -- v26s: From -> To window replaces start time + minutes per round
alter table public.groups add column if not exists "toTime"       text not null default '';
alter table public.groups add column if not exists "finishedAt"   text not null default '';       -- v26s: when the group finished (Dubai time, 'YYYY-MM-DDTHH:MM')
alter table public.groups add column if not exists "organizerExpiresAt" text not null default ''; -- v26s: finishedAt + 20 minutes: the group organizer can only view afterwards

create table if not exists public.matches (
  id               text primary key,
  "tournamentId"   text not null references public.tournaments (id) on delete cascade,
  stage            text not null default 'GROUP',
  "groupId"        text not null default '',
  slot             integer not null default 0,
  "homeTeamId"     text not null default '',
  "awayTeamId"     text not null default '',
  date             text not null default '',
  time             text not null default '',
  "courtId"        text not null default '',
  "homeScore"      integer,                                   -- null = no score yet
  "awayScore"      integer,
  round            integer not null default 0,
  "homePlayerIds"  text[] not null default '{}',
  "awayPlayerIds"  text[] not null default '{}',
  status           text not null default 'NOT_STARTED',
  draw             text not null default '',                  -- '' (group stage), 'MAIN' or 'PLATE'
  "nextMatchId"    text not null default '',                  -- where the winner goes
  "nextSide"       text not null default '',                  -- 'home' or 'away'
  constraint matches_draw_chk  check (draw in ('', 'MAIN', 'PLATE')),
  constraint matches_side_chk  check ("nextSide" in ('', 'home', 'away')),
  constraint matches_score_chk check (("homeScore" is null or "homeScore" >= 0) and ("awayScore" is null or "awayScore" >= 0))
);

-- v11/v12: leagues. A league has divisions of 8, weekly league days, a weekly list with confirmations/replacements,
-- Americano matches and a ranking stored per week, per league and per division. Written only by the api Edge Function
-- (service role); players never read these tables directly, the api returns only what the visibility rules allow.
create table if not exists public.leagues (
  id          text primary key,
  name        text not null,
  season      text not null default '',
  status      text not null default 'active',
  "createdAt" text not null default '',
  constraint leagues_status_chk check (status in ('active', 'closed'))
);
alter table public.leagues add column if not exists code         text    not null default '';
alter table public.leagues add column if not exists "imageUrl"    text    not null default '';   -- v26: league profile picture (link)
alter table public.leagues add column if not exists gender       text    not null default 'MIXED';
alter table public.leagues add column if not exists "startDate"  text    not null default '';
alter table public.leagues add column if not exists weeks        integer not null default 9;
alter table public.leagues add column if not exists "totalGames" integer not null default 5;
alter table public.leagues add column if not exists weekday      integer not null default 1;   -- 0 = Sunday ... 6 = Saturday
alter table public.leagues add column if not exists "startTime"  text    not null default '';   -- 'HH:MM'
alter table public.leagues add column if not exists "endTime"    text    not null default '';
alter table public.leagues add column if not exists "courtIds"   text[]  not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'leagues_gender_chk') then
    alter table public.leagues add constraint leagues_gender_chk check (gender in ('MIXED', 'FEMALE'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'leagues_weeks_chk') then
    alter table public.leagues add constraint leagues_weeks_chk check (weeks between 1 and 60 and "totalGames" between 1 and 50 and weekday between 0 and 6);
  end if;
end $$;

create table if not exists public."leagueDivisions" (
  id          text primary key,
  "leagueId"  text not null references public.leagues (id) on delete cascade,
  name        text not null default '',
  number      integer not null default 1,
  "startTime" text not null default '',
  "endTime"   text not null default '',
  size        integer not null default 8,
  "courtIds"  text[] not null default '{}'      -- empty = the league's courts
);

create table if not exists public."leagueMembers" (
  id           text primary key,
  "leagueId"   text not null references public.leagues (id) on delete cascade,
  "divisionId" text not null default '',        -- '' for the replacement pool
  "playerId"   text not null,
  kind         text not null default 'MEMBER',
  "joinedOn"   text not null default '',
  constraint leaguemembers_kind_chk check (kind in ('MEMBER', 'REPLACEMENT'))
);
-- v19: the waiting list (kind WAITING, queue place in seed) and the start place after the weekly promotion / demotion (kind MEMBER, seed).
alter table public."leagueMembers" add column if not exists seed integer not null default 0;
alter table public."leagueMembers" drop constraint if exists leaguemembers_kind_chk;
alter table public."leagueMembers" add constraint leaguemembers_kind_chk check (kind in ('MEMBER', 'REPLACEMENT', 'WAITING'));
-- v19: promotion / demotion players per week and division, and the last league day whose movement was applied.
-- Left empty (null) until the engine fills the defaults (top division 0/2, middle 2/3, bottom 3/4), so existing leagues get them automatically.
alter table public."leagueDivisions" add column if not exists promote integer;
alter table public."leagueDivisions" add column if not exists demote  integer;
alter table public.leagues add column if not exists "movedWeek" integer;
alter table public.leagues add column if not exists "movementWeek" integer;

create table if not exists public."leagueWeeks" (
  id           text primary key,
  "leagueId"   text not null references public.leagues (id) on delete cascade,
  "divisionId" text not null references public."leagueDivisions" (id) on delete cascade,
  "weekNo"     integer not null,
  date         text not null default '',
  status       text not null default 'SCHEDULED',
  "courtIds"   text[] not null default '{}',
  "totalGames" integer not null default 0,
  constraint leagueweeks_status_chk check (status in ('SCHEDULED', 'OPEN', 'GENERATED', 'FINISHED'))
);
alter table public.players add column if not exists "preferredTheme" text not null default 'default';
alter table public."leagueWeeks" add column if not exists "divOrganizerId" text not null default '';
-- v26m: who regenerated the day's matches, and when
alter table public."leagueWeeks" add column if not exists "regeneratedAt" text not null default '';
alter table public."leagueWeeks" add column if not exists "regeneratedBy" text not null default '';

create table if not exists public."leagueEntries" (
  id              text primary key,
  "leagueId"      text not null references public.leagues (id) on delete cascade,
  "divisionId"    text not null references public."leagueDivisions" (id) on delete cascade,
  "weekId"        text not null references public."leagueWeeks" (id) on delete cascade,
  "playerId"      text not null,                 -- the place in the division
  confirmed       text not null default '',      -- '' | 'YES' | 'NO'
  "replacementId" text not null default '',
  "lastPosition"  integer not null default 0,
  "outAt"         text not null default '',      -- v13: when the player went out (orders the forced last places)
  constraint leagueentries_confirmed_chk check (confirmed in ('', 'YES', 'NO'))
);

create table if not exists public."leagueMatches" (
  id              text primary key,
  "leagueId"      text not null references public.leagues (id) on delete cascade,
  "divisionId"    text not null references public."leagueDivisions" (id) on delete cascade,
  "weekId"        text not null references public."leagueWeeks" (id) on delete cascade,
  "weekNo"        integer not null default 0,
  round           integer not null default 0,
  slot            integer not null default 0,
  date            text not null default '',
  time            text not null default '',
  "courtId"       text not null default '',
  "homePlayerIds" text[] not null default '{}',
  "awayPlayerIds" text[] not null default '{}',
  "homeScore"     integer,
  "awayScore"     integer,
  status          text not null default 'NOT_STARTED',
  constraint leaguematches_score_chk check (("homeScore" is null or "homeScore" >= 0) and ("awayScore" is null or "awayScore" >= 0))
);

create table if not exists public."leagueRankings" (
  id             text primary key,               -- lr_<weekId>_<playerId>
  "leagueId"     text not null references public.leagues (id) on delete cascade,
  "divisionId"   text not null references public."leagueDivisions" (id) on delete cascade,
  "weekId"       text not null references public."leagueWeeks" (id) on delete cascade,
  "weekNo"       integer not null default 0,
  "playerId"     text not null,
  "playedBy"     text not null default '',
  position       integer not null default 0,     -- 1..8 standing after this league day
  "weekPosition" integer not null default 0,     -- 1..8 on this league day alone
  played         integer not null default 0,
  wins           integer not null default 0,
  losses         integer not null default 0,
  ties           integer not null default 0,
  "gamesFor"     integer not null default 0,
  "gamesAgainst" integer not null default 0,
  points         integer not null default 0,
  "totalPoints"  integer not null default 0,
  "totalDiff"    integer not null default 0,
  "totalGamesFor" integer not null default 0,
  kind           text not null default 'MEMBER', -- v13: MEMBER | SUB | GUEST
  "forId"        text not null default '',
  "out"          boolean not null default false,
  "dayPosition"  integer not null default 0,
  "awardPosition" integer not null default 0,
  "awardPoints"  integer not null default 0,
  "totalAward"   integer not null default 0
);

alter table public.tournaments add column if not exists theme text not null default 'default';   -- v26s: starts with the organizer's default theme

create table if not exists public.courts (
  id         text primary key,
  name       text not null,
  surface    text not null default '',
  "isActive" boolean not null default true
);

create table if not exists public.media (
  id             text primary key,
  "tournamentId" text not null references public.tournaments (id) on delete cascade,
  uri            text not null,
  caption        text not null default '',
  stage          text not null default 'GROUP',
  date           text not null default '',
  "courtId"      text not null default '',
  "uploadedAt"   text not null default '',
  path           text not null default ''          -- v25: file path inside the "tournament-gallery" bucket (<tournament-folder>/<file>)
);
alter table public.media add column if not exists path text not null default '';

create table if not exists public.alerts (
  id             text primary key,
  audience       text not null default 'PLAYER',              -- 'PLAYER' or 'ADMIN'
  "userId"       text not null default '',                    -- '' = broadcast
  kind           text not null default '',
  title          text not null default '',
  body           text not null default '',
  at             text not null default '',
  "isRead"       boolean not null default false,
  "tournamentId" text not null default '',
  "matchId"      text not null default ''
);

-- Tables the current app version also needs (they are not in your original list) -----------------------
create table if not exists public.draws (
  id             text primary key,
  "tournamentId" text not null references public.tournaments (id) on delete cascade,
  kind           text not null,                               -- 'MAIN' or 'PLATE'
  size           integer not null default 0,
  entries        integer not null default 0,
  manual         boolean not null default false,
  status         text not null default 'ACTIVE',
  "championId"   text not null default '',
  "createdAt"    text not null default '',
  constraint draws_kind_chk check (kind in ('MAIN', 'PLATE')),
  constraint draws_unique unique ("tournamentId", kind)
);

create table if not exists public."drawTeams" (
  id             text primary key,
  "drawId"       text not null references public.draws (id) on delete cascade,
  "tournamentId" text not null references public.tournaments (id) on delete cascade,
  "playerIds"    text[] not null default '{}',
  seed           integer not null default 0
);

-- "Pairs" was a mirror of Teams in the sheet. In Postgres it is simply a view: nothing to keep in sync.
create or replace view public.pairs with (security_invoker = true) as
  select t.id as pair_id, t."playerIds"[1] as player1_id, t."playerIds"[2] as player2_id,
         t."tournamentId" as tournament_id, t."enrolledOn" as created_at
  from public.teams t
  where cardinality(t."playerIds") >= 2;

-- v9: databases created before this version get the new columns here (safe to re-run) -------------------------
alter table public.players     add column if not exists ranking integer;
alter table public.players     add column if not exists email text not null default '';
alter table public.tournaments add column if not exists "whatsappGroupLink" text not null default '';
alter table public.tournaments add column if not exists "isTestTournament" boolean not null default false;   -- v26b: Americano (Test Mode), organizer-only enrolment
-- v26g: JVT residency, the organizer's Create Match switch and the Americano draw method (GROUP | OVERALL | GROUP_PRIORITY). Safe to re-run.
alter table public.players     add column if not exists is_jvt_resident  boolean not null default true;
alter table public.players     add column if not exists allow_players_create_match boolean not null default false;
alter table public.tournaments add column if not exists "drawMethod" text not null default 'GROUP';
alter table public.tournaments add column if not exists "partnerPicks" text[] not null default '{}';   -- v26k: Top-2 format, 'seedId>partnerId'
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'players_ranking_chk') then
    alter table public.players add constraint players_ranking_chk check (ranking is null or ranking >= 1);
  end if;
end $$;

-- v11: Tournament Type (Men / Ladies / Mix Double) and league link. Existing tournaments become Mix Double. Safe to re-run.
alter table public.tournaments add column if not exists category text;
alter table public.tournaments add column if not exists "leagueId" text;
update public.tournaments set category = 'MIX' where category is null or category not in ('MEN', 'LADIES', 'MIX');
update public.tournaments set "leagueId" = '' where "leagueId" is null;
alter table public.tournaments alter column category set default 'MIX';
alter table public.tournaments alter column category set not null;
alter table public.tournaments alter column "leagueId" set default '';
alter table public.tournaments alter column "leagueId" set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_category_chk') then
    alter table public.tournaments add constraint tournaments_category_chk check (category in ('MEN', 'LADIES', 'MIX'));
  end if;
end $$;

-- v10: skill levels are now BEGINNER / D (D / D+) / C (C- / C) / C_PLUS (C Strong / C+). Old rows are converted once (safe to re-run):
--      INTERMEDIATE -> C, ADVANCED -> C_PLUS. preferredSide may now also be BOTH (no change needed, the column is plain text).
update public.players     set level = 'C'      where upper(level) = 'INTERMEDIATE';
update public.players     set level = 'C_PLUS' where upper(level) = 'ADVANCED';
update public.tournaments set level = 'C'      where upper(level) = 'INTERMEDIATE';
update public.tournaments set level = 'C_PLUS' where upper(level) = 'ADVANCED';


-- v13: waiting list, sub-player league ranking rows, forced positions. Safe to re-run.
alter table public.tournaments add column if not exists "waitingList" boolean not null default false;
alter table public."leagueEntries" add column if not exists "outAt" text not null default '';
-- v26m: who last changed this confirmation / replacement (the organizer after the matches exist), and when
alter table public."leagueEntries" add column if not exists "changedBy" text not null default '';
alter table public."leagueEntries" add column if not exists "changedAt" text not null default '';
alter table public."leagueRankings" add column if not exists kind text not null default 'MEMBER';
alter table public."leagueRankings" add column if not exists "forId" text not null default '';
alter table public."leagueRankings" add column if not exists "out" boolean not null default false;
alter table public."leagueRankings" add column if not exists "dayPosition" integer not null default 0;
alter table public."leagueRankings" add column if not exists "awardPosition" integer not null default 0;
alter table public."leagueRankings" add column if not exists "awardPoints" integer not null default 0;
alter table public."leagueRankings" add column if not exists "totalAward" integer not null default 0;
-- v26c: Create Match. A match any player creates: date, time, court, two sides of two players, result (locked once submitted).
create table if not exists public."playerMatches" (
  id           text primary key,
  type         text not null default 'TEAM',                 -- v26d: TEAM (doubles) | INDIVIDUAL (one-on-one)
  date         text not null default '',
  time         text not null default '',
  "courtId"    text not null default '',
  "teamA"      text[] not null default '{}',
  "teamB"      text[] not null default '{}',
  result       text not null default '',
  "resultBlocks" text[] not null default '{}',               -- v26d: one entry per set, e.g. {6-4,3-6,6-2}
  winner       text not null default '',
  "winnerId"   text not null default '',                     -- player id (singles) or the pair's two ids joined by a comma
  "loserId"    text not null default '',
  "gamesA"     integer not null default 0,
  "gamesB"     integer not null default 0,
  "createdBy"  text not null default '',
  "createdAt"  text not null default '',
  "sharedLink" text not null default '',
  "isLocked"   boolean not null default false,
  "lockedAt"   text not null default '',
  "lockedBy"   text not null default ''
);
create table if not exists public."waitingList" (
  id              text primary key,
  "tournamentId"  text not null references public.tournaments (id) on delete cascade,
  "playerIds"     text[] not null default '{}',
  at              text not null default '',
  seq             integer not null default 0
);

-- v26d: Create Match upgrades (safe to re-run)
alter table public."playerMatches" add column if not exists type text not null default 'TEAM';
alter table public."playerMatches" add column if not exists "resultBlocks" text[] not null default '{}';
alter table public."playerMatches" add column if not exists "winnerId" text not null default '';
alter table public."playerMatches" add column if not exists "loserId" text not null default '';
