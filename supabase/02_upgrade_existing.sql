-- =====================================================================================================
-- 02_upgrade_existing.sql  -  bring tables you ALREADY created (Players, Tournaments, ...) up to date.
-- Safe to run more than once. Run it, then run 01_schema.sql afterwards: it only creates what is missing
-- (draws, "drawTeams", the pairs view) and leaves your data alone.
--
-- What it does
--   1. renames "Players" -> players, "Tournaments" -> tournaments, ... (Postgres folds names to lower case;
--      PostgREST/supabase-js expect /players, not /"Players").
--   2. adds the columns your first list did not have (photoUrl, drawOption, imageUrl, status, closedAt,
--      draw, nextMatchId, nextSide, authId).
--   3. converts text columns to the right types: booleans, integers, and text[] for the comma lists.
--   4. replaces NULLs by '' and sets defaults, so the app never receives null for a text field.
-- =====================================================================================================

-- 1. rename --------------------------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select * from (values ('Players','players'),('Tournaments','tournaments'),('Teams','teams'),('Groups','groups'),
                                 ('Matches','matches'),('Courts','courts'),('Media','media'),('Alerts','alerts')) v(a, b)
  loop
    if to_regclass(format('public.%I', r.a)) is not null and to_regclass(format('public.%I', r.b)) is null then
      execute format('alter table public.%I rename to %I', r.a, r.b);
    end if;
  end loop;
end $$;

-- 2. add missing columns (only on tables that exist) -----------------------------------------------------
do $$
declare r record;
begin
  for r in select * from (values
    ('players','photoUrl','text'), ('players','authId','uuid'), ('players','ranking','integer'), ('players','email','text'),
    ('tournaments','drawOption','text'), ('tournaments','imageUrl','text'), ('tournaments','status','text'), ('tournaments','closedAt','text'), ('tournaments','whatsappGroupLink','text'), ('tournaments','category','text'), ('tournaments','leagueId','text'),
    ('matches','draw','text'), ('matches','nextMatchId','text'), ('matches','nextSide','text')
  ) v(t, c, ty)
  loop
    if to_regclass(format('public.%I', r.t)) is not null then
      execute format('alter table public.%I add column if not exists %I %s', r.t, r.c, r.ty);
    end if;
  end loop;
end $$;

-- 2a. v26g: residency, the organizer's Create Match switch and the Americano draw method (with their defaults). ---
--     Every account that exists today stays a JVT resident; the organizer marks the others afterwards.
do $$
begin
  if to_regclass('public.players') is not null then
    alter table public.players add column if not exists is_jvt_resident  boolean not null default true;
    alter table public.players add column if not exists allow_players_create_match boolean not null default false;   -- v26h (the v26g column can_create_match is no longer used)
  end if;
  if to_regclass('public.tournaments') is not null then
    alter table public.tournaments add column if not exists "drawMethod" text not null default 'GROUP';
    alter table public.tournaments add column if not exists "partnerPicks" text[] not null default '{}';   -- v26k
  end if;
end $$;

-- 2b. id columns must be text (p1, t3, ...). If you created them as bigint/uuid/varchar, convert them. --------------
--     Foreign keys you created by hand between these tables are dropped first; section 5 adds the right ones back.
do $$
declare r record;
begin
  for r in select c.conrelid::regclass::text as tbl, c.conname from pg_constraint c
           where c.contype = 'f' and c.connamespace = 'public'::regnamespace
             and c.conrelid::regclass::text in ('players','tournaments','teams','groups','matches','courts','media','alerts')
             and c.confrelid::regclass::text in ('players','tournaments','teams','groups','matches','courts','media','alerts')
  loop
    execute format('alter table public.%s drop constraint %I', r.tbl, r.conname);
  end loop;
  for r in select table_name, column_name, data_type from information_schema.columns
           where table_schema = 'public'
             and table_name in ('players','tournaments','teams','groups','matches','courts','media','alerts')
             and column_name in ('id','tournamentId','groupId','homeTeamId','awayTeamId','courtId','userId','matchId','nextMatchId')
             and data_type not in ('text')
  loop
    execute format('alter table public.%I alter column %I drop identity if exists', r.table_name, r.column_name);
    execute format('alter table public.%I alter column %I drop default', r.table_name, r.column_name);
    execute format('alter table public.%I alter column %I type text using %I::text', r.table_name, r.column_name, r.column_name);
  end loop;
  -- dates and times are plain text in this app ('2026-10-10', '16:00'): convert real date/time columns
  for r in select table_name, column_name from information_schema.columns
           where table_schema = 'public'
             and (table_name, column_name) in (('players','joinedOn'),('tournaments','date'),('tournaments','closedAt'),('teams','enrolledOn'),
                   ('matches','date'),('matches','time'),('media','date'),('media','uploadedAt'),('alerts','at'))
             and data_type not in ('text', 'character varying')
  loop
    execute format('alter table public.%I alter column %I drop default', r.table_name, r.column_name);
    execute format('alter table public.%I alter column %I type text using %I::text', r.table_name, r.column_name, r.column_name);
  end loop;
end $$;

-- 3. helpers used for the conversion ---------------------------------------------------------------------
create or replace function public._csv_to_arr(v text) returns text[] language sql immutable as $$
  select coalesce(array(select trim(x) from unnest(string_to_array(coalesce(v, ''), ',')) as x where trim(x) <> ''), '{}'::text[])
$$;
create or replace function public._to_bool(v text) returns boolean language sql immutable as $$
  select lower(trim(coalesce(v, ''))) in ('true', 't', '1', 'yes')
$$;
create or replace function public._to_int(v text) returns integer language sql immutable as $$
  select case when trim(coalesce(v, '')) ~ '^-?[0-9]+(\.0+)?$' then trim(v)::numeric::integer else null end
$$;
create or replace function public._to_num(v text) returns numeric language sql immutable as $$
  select case when trim(coalesce(v, '')) ~ '^-?[0-9]+(\.[0-9]+)?$' then trim(v)::numeric else null end
$$;

create or replace function public._retype(p_table text, p_col text, p_target text, p_using text) returns void language plpgsql as $$
declare cur text;
begin
  select data_type into cur from information_schema.columns where table_schema = 'public' and table_name = p_table and column_name = p_col;
  if cur is null then return; end if;
  if (p_target = 'text[]' and cur = 'ARRAY') or (p_target = 'boolean' and cur = 'boolean') or (p_target = 'integer' and cur = 'integer') or (p_target = 'numeric' and cur = 'numeric') then return; end if;
  execute format('alter table public.%I alter column %I drop default', p_table, p_col);
  execute format('alter table public.%I alter column %I type %s using %s', p_table, p_col, p_target, replace(p_using, '$c', quote_ident(p_col)));
end $$;

do $$
begin
  -- lists
  perform public._retype('teams','playerIds','text[]','public._csv_to_arr($c::text)');
  perform public._retype('groups','teamIds','text[]','public._csv_to_arr($c::text)');
  perform public._retype('groups','playerIds','text[]','public._csv_to_arr($c::text)');
  perform public._retype('matches','homePlayerIds','text[]','public._csv_to_arr($c::text)');
  perform public._retype('matches','awayPlayerIds','text[]','public._csv_to_arr($c::text)');
  -- booleans
  perform public._retype('tournaments','fixedPairs','boolean','public._to_bool($c::text)');
  perform public._retype('tournaments','isActive','boolean','public._to_bool($c::text)');
  perform public._retype('courts','isActive','boolean','public._to_bool($c::text)');
  perform public._retype('alerts','isRead','boolean','public._to_bool($c::text)');
  -- numbers
  perform public._retype('tournaments','capacity','integer','coalesce(public._to_int($c::text), 0)');
  perform public._retype('tournaments','scoringTarget','integer','coalesce(public._to_int($c::text), 0)');
  perform public._retype('tournaments','fees','numeric','coalesce(public._to_num($c::text), 0)');
  perform public._retype('matches','slot','integer','coalesce(public._to_int($c::text), 0)');
  perform public._retype('matches','round','integer','coalesce(public._to_int($c::text), 0)');
  perform public._retype('matches','homeScore','integer','public._to_int($c::text)');
  perform public._retype('matches','awayScore','integer','public._to_int($c::text)');
  perform public._retype('groups','capacity','integer','coalesce(public._to_int($c::text), 0)');
end $$;

-- 4. NULL -> '' and defaults for every text column -----------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select c.table_name, c.column_name from information_schema.columns c
    where c.table_schema = 'public' and c.data_type in ('text', 'character varying')
      and c.table_name in ('players','tournaments','teams','groups','matches','courts','media','alerts')
      and c.column_name not in ('id', 'username', 'name', 'uri')                -- keys and required text stay as they are
  loop
    execute format('update public.%I set %I = '''' where %I is null', r.table_name, r.column_name, r.column_name);
    execute format('alter table public.%I alter column %I set default '''', alter column %I set not null', r.table_name, r.column_name, r.column_name);
  end loop;
end $$;

do $$
begin
  -- defaults that are not ''
  alter table public.players     alter column role set default 'player';
  alter table public.tournaments alter column stage set default 'REGISTRATION';
  alter table public.tournaments alter column type set default 'GROUP_STAGE';
  alter table public.tournaments alter column "drawOption" set default 'MAIN';
  alter table public.tournaments alter column status set default 'active';
  alter table public.matches     alter column status set default 'NOT_STARTED';
  alter table public.matches     alter column stage set default 'GROUP';
  alter table public.alerts      alter column audience set default 'PLAYER';
  update public.players     set role = 'player'  where role = '';
  update public.tournaments set "drawOption" = 'MAIN' where "drawOption" = '';
  -- a tournament that already finished is closed
  update public.tournaments set status = 'closed' where stage = 'FINISHED' or status = 'closed';
  update public.tournaments set status = 'active' where status = '';
  -- list and boolean columns: defaults and not null
  alter table public.teams   alter column "playerIds" set default '{}', alter column "playerIds" set not null;
  alter table public.groups  alter column "teamIds" set default '{}',   alter column "teamIds" set not null;
  alter table public.groups  alter column "playerIds" set default '{}', alter column "playerIds" set not null;
  alter table public.matches alter column "homePlayerIds" set default '{}', alter column "homePlayerIds" set not null;
  alter table public.matches alter column "awayPlayerIds" set default '{}', alter column "awayPlayerIds" set not null;
  alter table public.tournaments alter column "isActive" set default true,  alter column "isActive" set not null;
  alter table public.tournaments alter column "fixedPairs" set default false, alter column "fixedPairs" set not null;
  alter table public.courts  alter column "isActive" set default true, alter column "isActive" set not null;
  alter table public.alerts  alter column "isRead" set default false, alter column "isRead" set not null;
end $$;

-- 5. keys, uniqueness, checks, foreign keys ---------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['players','tournaments','teams','groups','matches','courts','media','alerts'] loop
    if to_regclass('public.' || t) is not null and not exists (select 1 from pg_constraint where conrelid = ('public.' || t)::regclass and contype = 'p') then
      execute format('alter table public.%I add primary key (id)', t);
    end if;
  end loop;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'players_role_chk') then
    alter table public.players add constraint players_role_chk check (role in ('player','organizer','admin'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tournaments_status_chk') then
    alter table public.tournaments add constraint tournaments_status_chk check (status in ('active','closed'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tournaments_draw_chk') then
    alter table public.tournaments add constraint tournaments_draw_chk check ("drawOption" in ('MAIN','PLATE','BOTH'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'matches_draw_chk') then
    alter table public.matches add constraint matches_draw_chk check (draw in ('','MAIN','PLATE'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'matches_side_chk') then
    alter table public.matches add constraint matches_side_chk check ("nextSide" in ('','home','away'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'players_authid_fk') then
    alter table public.players add constraint players_authid_fk foreign key ("authId") references auth.users (id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'players_authid_key') then
    alter table public.players add constraint players_authid_key unique ("authId");
  end if;
end $$;

-- foreign keys to tournaments are added NOT VALID so a stray orphan row cannot block the script;
-- validate them once your data is clean:  alter table public.teams validate constraint teams_tournament_fk;
do $$
declare t text;
begin
  foreach t in array array['teams','groups','matches','media'] loop
    if to_regclass('public.' || t) is not null and not exists (select 1 from pg_constraint where conname = t || '_tournament_fk') then
      execute format('alter table public.%I add constraint %I foreign key ("tournamentId") references public.tournaments (id) on delete cascade not valid', t, t || '_tournament_fk');
    end if;
  end loop;
end $$;

drop function if exists public._retype(text, text, text, text);
-- (the _csv_to_arr / _to_* helpers are kept: 03_import_helpers can reuse them; drop them when you are done)
