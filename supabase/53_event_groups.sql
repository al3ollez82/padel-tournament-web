-- =====================================================================================================
-- 53_event_groups.sql  -  Update 26ca-1: Events become independent of Tournaments, with group-level ranking. Run after 52. Safe to run twice.
--
-- From this update an event never creates or uses a tournament. Everything an event has lives in its own tables:
--   event_groups            the event's groups (squads), their captain, and the organizer's decision when groups stay level
--   event_group_members     who is in which group: ONE group per player per event (primary key event + player)
--   event_rounds            rounds (stage GROUP or FINAL)
--   event_courts            the app courts the event uses
--   event_fixtures          group A against group B in a round (a fixture holds one or more matches)
--   event_matches           one match: event, round, fixture, court, date, start, end, group A, group B, score, status
--   event_match_players     the pair on each side; every player must be a member of that side's group (foreign key + trigger)
--   event_match_results     every result entered, confirmed, edited or cleared (append-only)
--   event_group_standings   the ranking table, ONE ROW PER GROUP, rebuilt in the same transaction as every change
--   event_finals            the championship final: 1st against 2nd, the pair each captain picked, the winner
-- Points: win 3, tie 1, loss 0, given to the GROUP. Order: points, games won, game difference; groups still level are
-- flagged (tied = true) until the organizer sets their order (event_groups.tie_order). There is no individual ranking.
-- No table here references a tournament table, and no tournament table, view or function reads these tables.
--
-- events.model: GROUPS (this model) or LEGACY (an event made before 26ca, backed by a tournament; read only from now on).
-- All new tables: RLS on, no policies, no grants. Only the "api" edge function (service role) reads and writes them, and only
-- through events_write and events_result below (one transaction each).
-- =====================================================================================================

alter table public.events add column if not exists model text not null default 'GROUPS';
alter table public.events add column if not exists champion_group_id text not null default '';
alter table public.events add column if not exists champion_at timestamptz;
update public.events set model = 'LEGACY' where tournament_id <> '' and model = 'GROUPS';      -- events made on the old model
create or replace function public.evg_legacy_model() returns trigger language plpgsql as $$
begin      -- an event backed by a tournament (only the old events_commit makes one) is always on the old model
  if coalesce(new.tournament_id, '') <> '' then new.model := 'LEGACY'; end if;
  return new;
end $$;
drop trigger if exists evg_legacy_model on public.events;
create trigger evg_legacy_model before insert or update on public.events for each row execute function public.evg_legacy_model();
do $$ begin
  alter table public.events add constraint events_model_chk check (model in ('GROUPS', 'LEGACY'));
exception when duplicate_object then null; end $$;

-- ---- groups and members
create table if not exists public.event_groups (
  id          text primary key,
  event_id    text not null references public.events (id) on delete cascade,
  name        text not null,
  captain_id  text not null default '',
  color       text not null default '',
  pool        text not null default '',                    -- the document's pool, when each pair is its own group
  sort        integer not null default 0,
  tie_order   integer,                                     -- set by the organizer only to separate groups that are level on everything
  created_at  timestamptz not null default now(),
  constraint event_groups_name_chk check (length(btrim(name)) between 1 and 60),
  unique (event_id, id)
);
create unique index if not exists event_groups_name_uq on public.event_groups (event_id, lower(btrim(name)));

create table if not exists public.event_group_members (
  event_id    text not null,
  group_id    text not null,
  player_id   text not null,
  added_by    text not null default '',
  added_at    timestamptz not null default now(),
  primary key (event_id, player_id),                       -- a player is in one group of an event, never two
  unique (event_id, group_id, player_id),
  foreign key (event_id, group_id) references public.event_groups (event_id, id) on delete cascade
);
create index if not exists event_group_members_player_idx on public.event_group_members (player_id);

-- ---- rounds, courts, fixtures
create table if not exists public.event_rounds (
  id        text primary key,
  event_id  text not null references public.events (id) on delete cascade,
  number    integer not null default 1,
  name      text not null default '',
  round_date text not null default '',
  stage     text not null default 'GROUP',
  constraint event_rounds_stage_chk check (stage in ('GROUP', 'FINAL')),
  unique (event_id, id)
);

create table if not exists public.event_courts (
  event_id  text not null references public.events (id) on delete cascade,
  court_id  text not null,                                  -- one of the app's courts
  name      text not null default '',
  sort      integer not null default 0,
  primary key (event_id, court_id)
);

create table if not exists public.event_fixtures (
  id          text primary key,
  event_id    text not null references public.events (id) on delete cascade,
  round_id    text not null default '',
  group_a_id  text not null,
  group_b_id  text not null,
  constraint event_fixtures_two_groups_chk check (group_a_id <> group_b_id),
  unique (event_id, id),
  foreign key (event_id, group_a_id) references public.event_groups (event_id, id),
  foreign key (event_id, group_b_id) references public.event_groups (event_id, id)
);

-- ---- matches
create table if not exists public.event_matches (
  id          text primary key,
  event_id    text not null references public.events (id) on delete cascade,
  round_id    text not null default '',
  fixture_id  text not null default '',
  stage       text not null default 'GROUP',
  match_no    integer not null default 0,
  court_id    text not null default '',
  match_date  text not null default '',                     -- YYYY-MM-DD (Dubai)
  start_time  text not null default '',                     -- HH:MM
  end_time    text not null default '',
  group_a_id  text not null,
  group_b_id  text not null,
  score_a     integer,                                      -- games won by side A (the current result; history in event_match_results)
  score_b     integer,
  status      text not null default 'SCHEDULED',
  notes       text not null default '',
  source_line text not null default '',
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint event_matches_stage_chk  check (stage in ('GROUP', 'FINAL')),
  constraint event_matches_status_chk check (status in ('SCHEDULED', 'LIVE', 'PLAYED', 'CONFIRMED', 'CANCELLED')),
  constraint event_matches_groups_chk check (group_a_id <> group_b_id),
  constraint event_matches_score_chk  check ((score_a is null) = (score_b is null) and coalesce(score_a, 0) between 0 and 99 and coalesce(score_b, 0) between 0 and 99),
  constraint event_matches_result_chk check ((status in ('PLAYED', 'CONFIRMED')) = (score_a is not null)),
  constraint event_matches_final_chk  check (stage <> 'FINAL' or score_a is null or score_a <> score_b),
  unique (event_id, id),
  foreign key (event_id, group_a_id) references public.event_groups (event_id, id),
  foreign key (event_id, group_b_id) references public.event_groups (event_id, id)
);
create index if not exists event_matches_event_idx on public.event_matches (event_id, match_date, start_time);

create table if not exists public.event_match_players (
  match_id   text not null references public.event_matches (id) on delete cascade,
  event_id   text not null,
  side       text not null,
  slot       integer not null,
  player_id  text not null,
  group_id   text not null,
  primary key (match_id, side, slot),
  unique (match_id, player_id),                             -- nobody plays on both sides, or twice
  constraint event_match_players_side_chk check (side in ('A', 'B') and slot in (1, 2)),
  foreign key (event_id, group_id, player_id) references public.event_group_members (event_id, group_id, player_id)
);
create index if not exists event_match_players_player_idx on public.event_match_players (event_id, player_id);

-- ---- results history (append-only)
create table if not exists public.event_match_results (
  seq        bigserial primary key,
  event_id   text not null,
  match_id   text not null,
  action     text not null,
  score_a    integer,
  score_b    integer,
  status     text not null default '',
  reason     text not null default '',
  by_id      text not null default '',
  by_role    text not null default '',
  at         timestamptz not null default now(),
  constraint event_match_results_action_chk check (action in ('ENTER', 'CONFIRM', 'EDIT', 'CLEAR'))
);
create index if not exists event_match_results_match_idx on public.event_match_results (match_id, seq desc);
create index if not exists event_match_results_event_idx on public.event_match_results (event_id, seq desc);

-- ---- the ranking table: one row per group
create table if not exists public.event_group_standings (
  event_id    text not null,
  group_id    text not null,
  rank        integer not null,
  played      integer not null default 0,
  won         integer not null default 0,
  tied        integer not null default 0,
  lost        integer not null default 0,
  points      integer not null default 0,
  games_won   integer not null default 0,
  games_lost  integer not null default 0,
  diff        integer not null default 0,
  tie_flag    boolean not null default false,               -- level with another group on points, games won and difference
  updated_at  timestamptz not null default now(),
  primary key (event_id, group_id),
  foreign key (event_id, group_id) references public.event_groups (event_id, id) on delete cascade
);

-- ---- the championship final
create table if not exists public.event_finals (
  event_id        text primary key references public.events (id) on delete cascade,
  group_a_id      text not null,                            -- ranked 1st when the final was set up
  group_b_id      text not null,                            -- ranked 2nd
  pair_a          text[] not null default '{}',
  pair_b          text[] not null default '{}',
  picked_a_by     text not null default '',
  picked_b_by     text not null default '',
  match_id        text not null default '',
  winner_group_id text not null default '',
  status          text not null default 'OPEN',
  created_by      text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint event_finals_status_chk check (status in ('OPEN', 'READY', 'PLAYED')),
  constraint event_finals_groups_chk check (group_a_id <> group_b_id)
);

-- =====================================================================================================
-- Guards. pg_trigger_depth() > 1 means the row goes because its event (or match) is being deleted: always allowed.
-- =====================================================================================================
create or replace function public.evg_guard_match() returns trigger language plpgsql as $$
declare by_result boolean := coalesce(current_setting('evg.result', true), '') = '1';
begin
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.status in ('PLAYED', 'CONFIRMED') then raise exception 'events: a played match cannot be deleted'; end if;
    return old;
  end if;
  if not by_result then
    if tg_op = 'UPDATE' and old.status in ('PLAYED', 'CONFIRMED') then raise exception 'events: a played match cannot be changed'; end if;
    if new.status in ('PLAYED', 'CONFIRMED') or new.score_a is not null then raise exception 'events: results are entered with events_result'; end if;
  end if;
  return new;
end $$;
drop trigger if exists evg_guard_match on public.event_matches;
create trigger evg_guard_match before insert or update or delete on public.event_matches for each row execute function public.evg_guard_match();

create or replace function public.evg_guard_match_player() returns trigger language plpgsql as $$
declare m record; r record := coalesce(new, old);
begin
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  select * into m from public.event_matches where id = r.match_id;
  if not found then raise exception 'events: match % not found', r.match_id; end if;
  if m.status in ('PLAYED', 'CONFIRMED') then raise exception 'events: the pairs of a played match cannot be changed'; end if;
  if tg_op <> 'DELETE' then
    if new.event_id <> m.event_id then raise exception 'events: the player and the match belong to different events'; end if;
    if new.group_id <> (case new.side when 'A' then m.group_a_id else m.group_b_id end) then
      raise exception 'events: a player on side % must be a member of that side''s group', new.side;
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists evg_guard_match_player on public.event_match_players;
create trigger evg_guard_match_player before insert or update or delete on public.event_match_players for each row execute function public.evg_guard_match_player();

create or replace function public.evg_guard_captain() returns trigger language plpgsql as $$
begin
  if new.captain_id <> '' and not exists (select 1 from public.event_group_members x where x.event_id = new.event_id and x.group_id = new.id and x.player_id = new.captain_id) then
    raise exception 'events: the captain must be a member of the group';
  end if;
  return new;
end $$;
drop trigger if exists evg_guard_captain on public.event_groups;
create trigger evg_guard_captain before insert or update on public.event_groups for each row execute function public.evg_guard_captain();

create or replace function public.evg_member_gone() returns trigger language plpgsql as $$
begin      -- a member who leaves (or moves to another group) is no longer captain of the old group
  if pg_trigger_depth() > 1 then return null; end if;
  update public.event_groups set captain_id = '' where event_id = old.event_id and id = old.group_id and captain_id = old.player_id
    and (tg_op = 'DELETE' or new.group_id <> old.group_id);
  return null;
end $$;
drop trigger if exists evg_member_gone on public.event_group_members;
create trigger evg_member_gone after update or delete on public.event_group_members for each row execute function public.evg_member_gone();

create or replace function public.evg_results_append_only() returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() > 1 then return old; end if;
  raise exception 'event_match_results is append-only';
end $$;
drop trigger if exists evg_results_append_only on public.event_match_results;
create trigger evg_results_append_only before update or delete on public.event_match_results for each row execute function public.evg_results_append_only();

-- =====================================================================================================
-- The ranking. Only CONFIRMED group-stage matches count. Every match counts for the two groups that played it, whichever
-- pair represented them. Kept identical to standings() in supabase/functions/api/events/groups.js (a test compares them).
-- =====================================================================================================
create or replace function public.evg_recalc(eid text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.event_group_standings where event_id = eid;
  insert into public.event_group_standings (event_id, group_id, rank, played, won, tied, lost, points, games_won, games_lost, diff)
  select eid, s.id, row_number() over (order by s.points desc, s.gw desc, s.gw - s.gl desc, s.tie_order asc nulls last, s.sort, s.name, s.id),
         s.played, s.won, s.tied, s.lost, s.points, s.gw, s.gl, s.gw - s.gl
    from (select g.id, g.name, g.sort, g.tie_order,
                 count(x.gf)::int as played,
                 count(*) filter (where x.gf > x.ga)::int as won,
                 count(*) filter (where x.gf = x.ga)::int as tied,
                 count(*) filter (where x.gf < x.ga)::int as lost,
                 (3 * count(*) filter (where x.gf > x.ga) + count(*) filter (where x.gf = x.ga))::int as points,
                 coalesce(sum(x.gf), 0)::int as gw, coalesce(sum(x.ga), 0)::int as gl
            from public.event_groups g
            left join lateral (
              select case when m.group_a_id = g.id then m.score_a else m.score_b end as gf,
                     case when m.group_a_id = g.id then m.score_b else m.score_a end as ga
                from public.event_matches m
               where m.event_id = eid and m.stage = 'GROUP' and m.status = 'CONFIRMED' and (m.group_a_id = g.id or m.group_b_id = g.id)
            ) x on true
           where g.event_id = eid
           group by g.id, g.name, g.sort, g.tie_order) s;
  -- level on points, games won and difference, and not separated by the organizer's order
  update public.event_group_standings a set tie_flag = true
   where a.event_id = eid and exists (
     select 1 from public.event_group_standings b
       join public.event_groups gb on gb.event_id = b.event_id and gb.id = b.group_id
       join public.event_groups ga on ga.event_id = a.event_id and ga.id = a.group_id
      where b.event_id = eid and b.group_id <> a.group_id and b.points = a.points and b.games_won = a.games_won and b.diff = a.diff
        and a.played > 0 and (ga.tie_order is null or gb.tie_order is null or ga.tie_order = gb.tie_order));
end $$;

-- ---- one row of a whitelisted table from JSON (only the keys present)
create or replace function public._evg_insert(tbl text, rec jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare cols text;
begin
  select string_agg(format('%I', k), ',') into cols
    from jsonb_object_keys(rec) k
   where exists (select 1 from information_schema.columns c
                  where c.table_schema = 'public' and c.table_name = tbl and c.column_name = k and c.is_generated = 'NEVER');
  if cols is null then raise exception 'events: empty row for %', tbl; end if;
  execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)', tbl, cols, cols, tbl) using rec;
end $$;

-- =====================================================================================================
-- events_write(p): every change to an event's groups, members, rounds, courts, fixtures, matches, pairs, players, final and
-- information, in ONE transaction, then the ranking is rebuilt.
-- p = { eventId, version?, bump?, actorId, actorRole, create?: { commitKey, importId?, draftHash?, event }, apply?: { importId, draftHash },
--       ops: [...], audit: [...] }
--   op = { op: insert|update|delete, table, key: { column: value }, row: { ... } }   (every row is forced into / checked against the event)
--   create: a new event (model GROUPS, status DRAFT), safe against double submission by commitKey; with an importId the import must
--   still be READY with the same draft. apply: a revised document's import (kind UPDATE, READY, same draft) becomes APPLIED.
--   version: the event must still be at that version. bump: the version goes up.
-- Results never go through here (events_result). A played match, its pairs and its score cannot be changed here (triggers).
-- =====================================================================================================
create or replace function public.events_write(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  eid text := coalesce(p->>'eventId', '');
  e record;
  imp record;
  ck text;
  existing text;
  o jsonb; tbl text; op text; rec jsonb; k jsonb; cols text; cond text; n integer;
  allowed text[] := array['event_groups', 'event_group_members', 'event_rounds', 'event_courts', 'event_fixtures', 'event_matches',
                          'event_match_players', 'event_players', 'event_finals', 'events'];
  ev_cols text[] := array['name', 'description', 'format', 'category', 'event_date', 'end_date', 'start_time', 'end_time', 'venue',
    'players_count', 'max_players', 'courts_count', 'teams_count', 'max_teams', 'groups_count', 'registration_deadline', 'organizer_id',
    'match_format', 'scoring_rules', 'ranking_system', 'rules', 'special_instructions', 'notes', 'image_url', 'match_minutes', 'settings', 'court_ids'];
begin
  if eid = '' then raise exception 'events_write: event id is required'; end if;
  if p ? 'create' then
    ck := nullif(p->'create'->>'commitKey', '');
    if ck is null then raise exception 'events_write: commitKey is required'; end if;
    perform pg_advisory_xact_lock(hashtext('events_write:' || ck));
    select id into existing from public.events where commit_key = ck;
    if existing is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'eventId', existing); end if;
    if coalesce(p->'create'->>'importId', '') <> '' then
      select * into imp from public.event_imports where id = p->'create'->>'importId' for update;
      if not found then raise exception 'events_write: import not found'; end if;
      if imp.status <> 'READY' then raise exception 'events_write: this import was already %', lower(imp.status); end if;
      if imp.draft_hash <> coalesce(p->'create'->>'draftHash', '') then raise exception 'events_write: the preview changed, check it again'; end if;
    end if;
    perform public._evg_insert('events', (p->'create'->'event') || jsonb_build_object('id', eid, 'commit_key', ck, 'status', 'DRAFT', 'model', 'GROUPS',
      'tournament_id', '', 'created_by', coalesce(p->>'actorId', ''), 'updated_by', coalesce(p->>'actorId', ''), 'source_import_id', coalesce(p->'create'->>'importId', '')));
    if coalesce(p->'create'->>'importId', '') <> '' then
      update public.event_imports set status = 'APPLIED', applied_at = now(), updated_at = now(), event_id = eid where id = p->'create'->>'importId';
    end if;
  end if;

  select * into e from public.events where id = eid for update;
  if not found then raise exception 'events_write: event not found'; end if;
  if e.model <> 'GROUPS' then raise exception 'events_write: this event uses the old format and is read only'; end if;
  if p ? 'version' and e.version <> (p->>'version')::integer then raise exception 'events_write: the event changed meanwhile, open it again'; end if;
  if p ? 'apply' then      -- a revised document: the import must still be READY, an update of this event, with the same draft
    select * into imp from public.event_imports where id = coalesce(p->'apply'->>'importId', '') for update;
    if not found then raise exception 'events_write: import not found'; end if;
    if imp.kind <> 'UPDATE' or coalesce(imp.event_id, '') <> eid then raise exception 'events_write: this import is not an update of this event'; end if;
    if imp.status <> 'READY' then raise exception 'events_write: this import was already %', lower(imp.status); end if;
    if imp.draft_hash <> coalesce(p->'apply'->>'draftHash', '') then raise exception 'events_write: the import changed, check it again'; end if;
    update public.event_imports set status = 'APPLIED', applied_at = now(), updated_at = now() where id = imp.id;
  end if;

  for o in select * from jsonb_array_elements(coalesce(p->'ops', '[]'::jsonb)) loop
    tbl := o->>'table'; op := o->>'op'; rec := coalesce(o->'row', '{}'::jsonb); k := coalesce(o->'key', '{}'::jsonb);
    if not (tbl = any (allowed)) then raise exception 'events_write: table % is not allowed', tbl; end if;
    if op not in ('insert', 'update', 'delete') then raise exception 'events_write: unknown operation %', op; end if;
    if tbl = 'events' then
      if op <> 'update' then raise exception 'events_write: the event itself can only be updated'; end if;
      select string_agg(format('%I', c), ',') into cols from jsonb_object_keys(rec) c where c = any (ev_cols);
      if cols is not null then
        execute format('update public.events set (%s) = (select %s from jsonb_populate_record(null::public.events, $1)) where id = $2', cols, cols) using rec, eid;
      end if;
      continue;
    end if;
    if op = 'insert' then
      perform public._evg_insert(tbl, rec || jsonb_build_object('event_id', eid));
      continue;
    end if;
    select string_agg(format('%I::text = ($1->>%L)', c, c), ' and ') into cond from jsonb_object_keys(k) c where c <> 'event_id';
    if cond is null then raise exception 'events_write: % needs a key', tbl; end if;
    if op = 'delete' then
      execute format('delete from public.%I where event_id = $2 and %s', tbl, cond) using k, eid;
    else
      select string_agg(format('%I', c), ',') into cols from jsonb_object_keys(rec) c
       where c not in ('event_id', 'id', 'created_at') and exists (select 1 from information_schema.columns ic where ic.table_schema = 'public' and ic.table_name = tbl and ic.column_name = c);
      if cols is null then continue; end if;
      execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $3)) where event_id = $2 and %s', tbl, cols, cols, tbl, cond) using k, eid, rec;
    end if;
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'events_write: % % not found in this event', tbl, k::text; end if;
  end loop;

  perform public.evg_recalc(eid);
  update public.events set updated_at = now(), updated_by = coalesce(p->>'actorId', ''),
         version = version + (case when coalesce((p->>'bump')::boolean, false) then 1 else 0 end) where id = eid;
  insert into public.event_audit (event_id, import_id, actor_id, actor_role, action, detail)
    select eid, coalesce(p->'create'->>'importId', p->'apply'->>'importId', ''), coalesce(p->>'actorId', ''), coalesce(p->>'actorRole', ''), a->>'action', coalesce(a->'detail', '{}'::jsonb)
      from jsonb_array_elements(coalesce(p->'audit', '[]'::jsonb)) a where coalesce(a->>'action', '') <> '';
  return jsonb_build_object('ok', true, 'duplicate', false, 'eventId', eid, 'version', (select version from public.events where id = eid));
end $$;

-- =====================================================================================================
-- events_result(p): enter, confirm, edit or clear the result of one match, in ONE transaction: the match, the history row,
-- the ranking and, for the final, the event's champion.
-- p = { eventId, matchId, version, action: ENTER|CONFIRM|EDIT|CLEAR, scoreA, scoreB, confirm, reason, actorId, actorRole }
--   ENTER    a match with no result gets one (PLAYED, or CONFIRMED when confirm = true)
--   CONFIRM  a PLAYED result becomes official (CONFIRMED)
--   EDIT     a result changes (a CONFIRMED one needs a reason)
--   CLEAR    the result is removed (a CONFIRMED one needs a reason)
-- Both sides must have their full pair. A final cannot end level.
-- =====================================================================================================
create or replace function public.events_result(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  eid text := coalesce(p->>'eventId', '');
  e record; m record; f record;
  act text := upper(coalesce(p->>'action', ''));
  sa integer := (p->>'scoreA')::integer;
  sb integer := (p->>'scoreB')::integer;
  conf boolean := coalesce((p->>'confirm')::boolean, false);
  why text := btrim(coalesce(p->>'reason', ''));
  st text;
  na integer; nb integer;
begin
  select * into e from public.events where id = eid for update;
  if not found then raise exception 'events_result: event not found'; end if;
  if e.model <> 'GROUPS' then raise exception 'events_result: this event uses the old format and is read only'; end if;
  select * into m from public.event_matches where id = coalesce(p->>'matchId', '') and event_id = eid for update;
  if not found then raise exception 'events_result: match not found in this event'; end if;
  if m.version <> coalesce((p->>'version')::integer, -1) then raise exception 'events_result: this match changed meanwhile, open it again'; end if;
  if m.status = 'CANCELLED' then raise exception 'events_result: this match is cancelled'; end if;
  select count(*) filter (where side = 'A'), count(*) filter (where side = 'B') into na, nb from public.event_match_players where match_id = m.id;
  if act in ('ENTER', 'EDIT', 'CONFIRM') and (na <> 2 or nb <> 2) then raise exception 'events_result: both pairs must be set before a result is entered'; end if;

  if act = 'ENTER' then
    if m.status in ('PLAYED', 'CONFIRMED') then raise exception 'events_result: this match already has a result, edit it instead'; end if;
  elsif act = 'CONFIRM' then
    if m.status <> 'PLAYED' then raise exception 'events_result: only an entered result can be confirmed'; end if;
    sa := m.score_a; sb := m.score_b; conf := true;
  elsif act = 'EDIT' then
    if m.status not in ('PLAYED', 'CONFIRMED') then raise exception 'events_result: this match has no result yet'; end if;
    if m.status = 'CONFIRMED' and why = '' then raise exception 'events_result: say why a confirmed result changes'; end if;
  elsif act = 'CLEAR' then
    if m.status not in ('PLAYED', 'CONFIRMED') then raise exception 'events_result: this match has no result'; end if;
    if m.status = 'CONFIRMED' and why = '' then raise exception 'events_result: say why a confirmed result is removed'; end if;
  else
    raise exception 'events_result: unknown action %', act;
  end if;
  if act <> 'CLEAR' then
    if sa is null or sb is null or sa < 0 or sb < 0 or sa > 99 or sb > 99 then raise exception 'events_result: a score is the games each pair won, 0 to 99'; end if;
    if m.stage = 'FINAL' and sa = sb then raise exception 'events_result: a final cannot end level'; end if;
  end if;

  perform set_config('evg.result', '1', true);
  st := case when act = 'CLEAR' then 'SCHEDULED' when conf then 'CONFIRMED' else 'PLAYED' end;
  update public.event_matches set score_a = case when act = 'CLEAR' then null else sa end, score_b = case when act = 'CLEAR' then null else sb end,
         status = st, version = version + 1, updated_at = now() where id = m.id;
  perform set_config('evg.result', '', true);
  insert into public.event_match_results (event_id, match_id, action, score_a, score_b, status, reason, by_id, by_role)
    values (eid, m.id, act, case when act = 'CLEAR' then null else sa end, case when act = 'CLEAR' then null else sb end, st, why, coalesce(p->>'actorId', ''), coalesce(p->>'actorRole', ''));

  if m.stage = 'FINAL' then
    select * into f from public.event_finals where event_id = eid for update;
    if found then
      if st = 'CONFIRMED' then
        update public.event_finals set winner_group_id = case when sa > sb then m.group_a_id else m.group_b_id end, status = 'PLAYED', updated_at = now() where event_id = eid;
        update public.events set champion_group_id = case when sa > sb then m.group_a_id else m.group_b_id end, champion_at = now() where id = eid;
      else
        update public.event_finals set winner_group_id = '', status = 'READY', updated_at = now() where event_id = eid;
        update public.events set champion_group_id = '', champion_at = null where id = eid;
      end if;
    end if;
  end if;
  perform public.evg_recalc(eid);
  update public.events set updated_at = now(), updated_by = coalesce(p->>'actorId', '') where id = eid;
  insert into public.event_audit (event_id, actor_id, actor_role, action, detail)
    values (eid, coalesce(p->>'actorId', ''), coalesce(p->>'actorRole', ''), 'RESULT_' || act,
            jsonb_build_object('matchId', m.id, 'matchNo', m.match_no, 'stage', m.stage, 'before', jsonb_build_array(m.score_a, m.score_b, m.status),
                               'after', case when act = 'CLEAR' then jsonb_build_array(null, null, st) else jsonb_build_array(sa, sb, st) end, 'reason', why));
  return jsonb_build_object('ok', true, 'matchId', m.id, 'status', st, 'version', m.version + 1);
end $$;

-- ---- deleting an event also removes its new rows (cascade); the old events_delete keeps working for both models
-- ---- nobody but the service role
alter table public.event_groups enable row level security;
alter table public.event_group_members enable row level security;
alter table public.event_rounds enable row level security;
alter table public.event_courts enable row level security;
alter table public.event_fixtures enable row level security;
alter table public.event_matches enable row level security;
alter table public.event_match_players enable row level security;
alter table public.event_match_results enable row level security;
alter table public.event_group_standings enable row level security;
alter table public.event_finals enable row level security;
revoke all on public.event_groups, public.event_group_members, public.event_rounds, public.event_courts, public.event_fixtures, public.event_matches,
              public.event_match_players, public.event_match_results, public.event_group_standings, public.event_finals from anon, authenticated;
revoke all on sequence public.event_match_results_seq_seq from anon, authenticated;
revoke all on function public.events_write(jsonb), public.events_result(jsonb), public.evg_recalc(text), public._evg_insert(text, jsonb) from public, anon, authenticated;
