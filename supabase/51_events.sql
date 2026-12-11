-- =====================================================================================================
-- 51_events.sql  -  Update 26br-1: the Events module, core (phase 2 of the AI Events plan). Run after 50. Safe to run twice.
--
-- An event is a record in "events" with the standard event information. When it has matches, it is backed by ONE normal
-- tournament (events.tournament_id), so its teams, groups, matches and courts live in the existing tables and the existing
-- scoring, standings, live view, draws and WhatsApp notifications work for it unchanged. What is new lives here:
--   events            the event record (Event ID = code, generated)
--   event_players     who is in the event, including names from a document that match no account (UNRESOLVED, never enrolled)
--   event_squads      Team Challenge squads (more than two players)
--   event_match_meta  what "matches" has no column for: the document's match number, end time, format, notes
--   event_imports     every AI analysis of a document (used from phase 3)
--   event_staff       organizers assigned to an event
--   event_access      admin switch per organizer: may create events (no row = allowed)
--   event_updates     announcements shown on the event page
--   event_audit       append-only history (a trigger refuses update and delete)
-- tournaments gains "eventId" and "isDraft". A draft tournament is hidden from players (engine + the read policies below) and
-- never produces a message. Existing tournaments get isDraft = false, so nothing changes for them.
--
-- All new tables: RLS on, no policies, no grants. Only the "api" edge function (service role) reads and writes them.
-- NOTE: 04_rls.sql drops and recreates every policy. If you run 04 again, run this file again afterwards.
-- =====================================================================================================

-- ---- tournaments: the link back to the event, and the draft flag
alter table public.tournaments add column if not exists "eventId" text not null default '';
alter table public.tournaments add column if not exists "isDraft" boolean not null default false;
create index if not exists tournaments_event_idx on public.tournaments ("eventId") where "eventId" <> '';

-- ---- events
create sequence if not exists public.events_code_seq;
create table if not exists public.events (
  id                    text primary key,
  code                  text not null unique default ('EV-' || lpad(nextval('public.events_code_seq')::text, 4, '0')),   -- the Event ID people see
  name                  text not null,
  description           text not null default '',
  format                text not null default 'TOURNAMENT',
  category              text not null default 'OPEN',
  status                text not null default 'DRAFT',
  event_date            text not null default '',          -- YYYY-MM-DD (Dubai), text like the rest of the app
  end_date              text not null default '',
  start_time            text not null default '',          -- HH:MM
  end_time              text not null default '',
  venue                 text not null default '',
  players_count         integer,
  max_players           integer,
  courts_count          integer,
  court_ids             text[] not null default '{}',
  teams_count           integer,
  max_teams             integer,
  groups_count          integer,
  registration_deadline text not null default '',          -- YYYY-MM-DD or YYYY-MM-DDTHH:MM
  organizer_id          text not null default '',
  match_format          text not null default '',
  scoring_rules         text not null default '',
  ranking_system        text not null default '',
  rules                 text not null default '',
  special_instructions  text not null default '',
  notes                 text not null default '',
  image_url             text not null default '',
  match_minutes         integer,
  settings              jsonb not null default '{}'::jsonb,
  tournament_id         text not null default '',
  source_import_id      text not null default '',
  commit_key            text unique,                         -- makes a create safe against double submission
  is_test               boolean not null default false,
  version               integer not null default 1,
  created_by            text not null default '',
  created_at            timestamptz not null default now(),
  updated_by            text not null default '',
  updated_at            timestamptz not null default now(),
  submitted_by          text not null default '',
  submitted_at          timestamptz,
  published_by          text not null default '',
  published_at          timestamptz,
  completed_at          timestamptz,
  cancelled_by          text not null default '',
  cancelled_at          timestamptz,
  cancel_reason         text not null default '',
  constraint events_format_chk   check (format in ('TOURNAMENT', 'LEAGUE', 'TEAM_CHALLENGE', 'FRIENDLY', 'SOCIAL', 'CUSTOM')),
  constraint events_category_chk check (category in ('LADIES', 'MEN', 'MIXED', 'OPEN')),
  constraint events_status_chk   check (status in ('DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'ACTIVE', 'COMPLETED', 'CANCELLED')),
  constraint events_counts_chk   check (coalesce(players_count, 0) >= 0 and coalesce(max_players, 0) >= 0 and coalesce(courts_count, 0) >= 0
                                        and coalesce(teams_count, 0) >= 0 and coalesce(max_teams, 0) >= 0 and coalesce(groups_count, 0) >= 0
                                        and coalesce(match_minutes, 0) >= 0)
);
create index if not exists events_status_idx on public.events (status, event_date);
create index if not exists events_tournament_idx on public.events (tournament_id) where tournament_id <> '';

-- ---- who is in the event
create table if not exists public.event_players (
  id           text primary key,
  event_id     text not null references public.events (id) on delete cascade,
  player_id    text,                                         -- null while UNRESOLVED
  source_name  text not null default '',                     -- the name exactly as the document wrote it
  status       text not null default 'ENROLLED',
  match_kind   text not null default 'MANUAL',               -- MATCHED | CONFIRMED (admin confirmed a possible match) | MANUAL
  group_name   text not null default '',
  team_id      text not null default '',
  squad_id     text not null default '',
  ranking      text not null default '',                     -- the event-specific ranking from the document
  level        text not null default '',
  resolved_by  text not null default '',
  resolved_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint event_players_status_chk check (status in ('ENROLLED', 'UNRESOLVED', 'REMOVED')),
  constraint event_players_kind_chk   check (match_kind in ('MATCHED', 'CONFIRMED', 'MANUAL')),
  constraint event_players_resolved_chk check (status = 'UNRESOLVED' or player_id is not null)
);
create unique index if not exists event_players_one_per_event on public.event_players (event_id, player_id) where player_id is not null;
create index if not exists event_players_player_idx on public.event_players (player_id) where player_id is not null;

create table if not exists public.event_squads (
  id          text primary key,
  event_id    text not null references public.events (id) on delete cascade,
  name        text not null,
  captain_id  text not null default '',
  player_ids  text[] not null default '{}',
  sort        integer not null default 0
);

create table if not exists public.event_match_meta (
  match_id     text primary key,
  event_id     text not null references public.events (id) on delete cascade,
  match_no     text not null default '',
  end_time     text not null default '',
  format       text not null default '',
  notes        text not null default '',
  source_line  text not null default ''
);
create index if not exists event_match_meta_event_idx on public.event_match_meta (event_id);

create table if not exists public.event_imports (
  id           text primary key,
  event_id     text references public.events (id) on delete set null,      -- null = a new event
  kind         text not null default 'NEW',
  source       text not null default 'PASTE',
  file_name    text not null default '',
  source_text  text not null default '',
  source_hash  text not null default '',
  model        text not null default '',
  extraction   jsonb not null default '{}'::jsonb,           -- the AI's structured output, untouched
  draft        jsonb not null default '{}'::jsonb,           -- after matching and the admin's corrections
  draft_hash   text not null default '',
  report       jsonb not null default '{}'::jsonb,           -- the validation report
  status       text not null default 'READY',
  error        text not null default '',
  created_by   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  applied_at   timestamptz,
  constraint event_imports_kind_chk   check (kind in ('NEW', 'UPDATE')),
  constraint event_imports_source_chk check (source in ('MD', 'PASTE')),
  constraint event_imports_status_chk check (status in ('READY', 'APPLIED', 'DISCARDED', 'FAILED'))
);
create index if not exists event_imports_event_idx on public.event_imports (event_id, created_at desc);

create table if not exists public.event_staff (
  event_id   text not null references public.events (id) on delete cascade,
  player_id  text not null,
  role       text not null default 'MANAGER',
  added_by   text not null default '',
  added_at   timestamptz not null default now(),
  primary key (event_id, player_id),
  constraint event_staff_role_chk check (role in ('MANAGER'))
);

create table if not exists public.event_access (
  player_id   text primary key,
  enabled     boolean not null default true,
  changed_by  text not null default '',
  changed_at  timestamptz not null default now()
);

create table if not exists public.event_updates (
  id          text primary key,
  event_id    text not null references public.events (id) on delete cascade,
  title       text not null,
  body        text not null default '',
  audience    text[] not null default '{}',                  -- empty = every enrolled player
  notified    boolean not null default false,
  by_id       text not null default '',
  at          timestamptz not null default now()
);
create index if not exists event_updates_event_idx on public.event_updates (event_id, at desc);

-- ---- append-only history (no foreign key: the history of a deleted event is kept)
create table if not exists public.event_audit (
  seq        bigserial primary key,
  event_id   text not null default '',
  import_id  text not null default '',
  actor_id   text not null default '',
  actor_role text not null default '',
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  at         timestamptz not null default now()
);
create index if not exists event_audit_event_idx on public.event_audit (event_id, seq desc);

create or replace function public.event_audit_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'event_audit is append-only';
end $$;
drop trigger if exists event_audit_append_only on public.event_audit;
create trigger event_audit_append_only before update or delete on public.event_audit for each row execute function public.event_audit_append_only();

-- ---- is this tournament an unpublished event's draft? (used by the read policies; definer so it works for anon)
create or replace function public.tournament_is_draft(tid text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select t."isDraft" from public.tournaments t where t.id = tid), false)
$$;

-- ---- read policies: unchanged for every existing tournament; a draft is visible to organizers and admins only
drop policy if exists tournaments_read on public.tournaments;
create policy tournaments_read on public.tournaments for select to anon, authenticated using (not "isDraft" or public.is_organizer());
drop policy if exists teams_read on public.teams;
create policy teams_read on public.teams for select to anon, authenticated using (not public.tournament_is_draft("tournamentId") or public.is_organizer());
drop policy if exists groups_read on public.groups;
create policy groups_read on public.groups for select to anon, authenticated using (not public.tournament_is_draft("tournamentId") or public.is_organizer());
drop policy if exists matches_read on public.matches;
create policy matches_read on public.matches for select to anon, authenticated using (not public.tournament_is_draft("tournamentId") or public.is_organizer());
drop policy if exists draws_read on public.draws;
create policy draws_read on public.draws for select to anon, authenticated using (not public.tournament_is_draft("tournamentId") or public.is_organizer());
drop policy if exists drawteams_read on public."drawTeams";
create policy drawteams_read on public."drawTeams" for select to anon, authenticated using (not public.tournament_is_draft("tournamentId") or public.is_organizer());
drop policy if exists waitinglist_read on public."waitingList";
create policy waitinglist_read on public."waitingList" for select to anon, authenticated using (not public.tournament_is_draft("tournamentId") or public.is_organizer());

-- ---- one row of a whitelisted table from JSON (only the keys present; text[] and jsonb are converted by Postgres)
create or replace function public._events_insert_row(tbl text, rec jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare cols text;
begin
  if tbl not in ('tournaments', 'teams', 'groups', 'matches', 'events', 'event_players', 'event_squads', 'event_match_meta', 'event_staff', 'event_updates') then
    raise exception 'events: table % is not allowed', tbl;
  end if;
  select string_agg(format('%I', k), ',') into cols
    from jsonb_object_keys(rec) k
   where exists (select 1 from information_schema.columns c
                  where c.table_schema = 'public' and c.table_name = tbl and c.column_name = k and c.is_generated = 'NEVER');
  if cols is null then raise exception 'events: empty row for %', tbl; end if;
  execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)', tbl, cols, cols, tbl) using rec;
end $$;

-- ---- create a whole event in ONE transaction. Safe against double submission:
--   * the same commitKey twice returns the first event (duplicate = true) and writes nothing
--   * with an importId, the import must still be READY and its draft unchanged since the preview (draftHash)
-- p = { commitKey, importId?, draftHash?, actorId, actorRole, event, tournament?, teams[], groups[], matches[], matchMeta[], players[], squads[], staff[], audit[] }
create or replace function public.events_commit(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  ck text := nullif(p->>'commitKey', '');
  ev jsonb := p->'event';
  eid text := p->'event'->>'id';
  tid text := coalesce(p->'tournament'->>'id', '');
  imp record;
  existing text;
  r jsonb;
begin
  if ck is null then raise exception 'events_commit: commitKey is required'; end if;
  if eid is null or eid = '' then raise exception 'events_commit: event id is required'; end if;
  perform pg_advisory_xact_lock(hashtext('events_commit:' || ck));
  select id into existing from public.events where commit_key = ck;
  if existing is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'eventId', existing); end if;

  if coalesce(p->>'importId', '') <> '' then
    select * into imp from public.event_imports where id = p->>'importId' for update;
    if not found then raise exception 'events_commit: import not found'; end if;
    if imp.status <> 'READY' then raise exception 'events_commit: this import was already %', lower(imp.status); end if;
    if imp.draft_hash <> coalesce(p->>'draftHash', '') then raise exception 'events_commit: the preview changed, check it again'; end if;
  end if;

  ev := ev || jsonb_build_object('commit_key', ck, 'status', 'DRAFT', 'tournament_id', tid,
                                 'created_by', coalesce(p->>'actorId', ''), 'updated_by', coalesce(p->>'actorId', ''),
                                 'source_import_id', coalesce(p->>'importId', ''));
  perform public._events_insert_row('events', ev);

  if tid <> '' then      -- the backing tournament always starts as a hidden draft that points back to the event
    perform public._events_insert_row('tournaments', (p->'tournament') || jsonb_build_object('eventId', eid, 'isDraft', true));
    for r in select * from jsonb_array_elements(coalesce(p->'teams', '[]'::jsonb)) loop
      perform public._events_insert_row('teams', r || jsonb_build_object('tournamentId', tid)); end loop;
    for r in select * from jsonb_array_elements(coalesce(p->'groups', '[]'::jsonb)) loop
      perform public._events_insert_row('groups', r || jsonb_build_object('tournamentId', tid)); end loop;
    for r in select * from jsonb_array_elements(coalesce(p->'matches', '[]'::jsonb)) loop
      perform public._events_insert_row('matches', r || jsonb_build_object('tournamentId', tid)); end loop;
  end if;
  for r in select * from jsonb_array_elements(coalesce(p->'matchMeta', '[]'::jsonb)) loop
    perform public._events_insert_row('event_match_meta', r || jsonb_build_object('event_id', eid)); end loop;
  for r in select * from jsonb_array_elements(coalesce(p->'squads', '[]'::jsonb)) loop
    perform public._events_insert_row('event_squads', r || jsonb_build_object('event_id', eid)); end loop;
  for r in select * from jsonb_array_elements(coalesce(p->'players', '[]'::jsonb)) loop
    perform public._events_insert_row('event_players', r || jsonb_build_object('event_id', eid)); end loop;
  for r in select * from jsonb_array_elements(coalesce(p->'staff', '[]'::jsonb)) loop
    perform public._events_insert_row('event_staff', r || jsonb_build_object('event_id', eid)); end loop;

  if coalesce(p->>'importId', '') <> '' then
    update public.event_imports set status = 'APPLIED', applied_at = now(), updated_at = now(), event_id = eid where id = p->>'importId';
  end if;
  insert into public.event_audit (event_id, import_id, actor_id, actor_role, action, detail)
    select eid, coalesce(p->>'importId', ''), coalesce(p->>'actorId', ''), coalesce(p->>'actorRole', ''), coalesce(a->>'action', 'EVENT_CREATED'), coalesce(a->'detail', '{}'::jsonb)
      from jsonb_array_elements(coalesce(p->'audit', '[{"action":"EVENT_CREATED"}]'::jsonb)) a;
  return jsonb_build_object('ok', true, 'duplicate', false, 'eventId', eid);
end $$;

-- ---- delete a Draft or Cancelled event in one transaction. Its draft tournament goes with it; a tournament that was
--      published stays (it is part of History) and only loses the link. The audit history is kept.
create or replace function public.events_delete(p_id text, p_actor text, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e record; t record;
begin
  select * into e from public.events where id = p_id for update;
  if not found then raise exception 'events_delete: event not found'; end if;
  if e.status not in ('DRAFT', 'CANCELLED') then raise exception 'events_delete: only a draft or cancelled event can be deleted'; end if;
  if e.tournament_id <> '' then
    select * into t from public.tournaments where id = e.tournament_id;
    if found and t."isDraft" then delete from public.tournaments where id = t.id;
    elsif found then update public.tournaments set "eventId" = '' where id = t.id; end if;
  end if;
  delete from public.events where id = p_id;
  insert into public.event_audit (event_id, actor_id, actor_role, action, detail)
    values (p_id, coalesce(p_actor, ''), coalesce(p_role, ''), 'EVENT_DELETED', jsonb_build_object('code', e.code, 'name', e.name, 'status', e.status, 'tournamentId', e.tournament_id));
  return jsonb_build_object('ok', true);
end $$;

-- ---- nobody but the service role
alter table public.events enable row level security;
alter table public.event_players enable row level security;
alter table public.event_squads enable row level security;
alter table public.event_match_meta enable row level security;
alter table public.event_imports enable row level security;
alter table public.event_staff enable row level security;
alter table public.event_access enable row level security;
alter table public.event_updates enable row level security;
alter table public.event_audit enable row level security;
revoke all on public.events, public.event_players, public.event_squads, public.event_match_meta, public.event_imports,
              public.event_staff, public.event_access, public.event_updates, public.event_audit from anon, authenticated;
revoke all on sequence public.events_code_seq, public.event_audit_seq_seq from anon, authenticated;
revoke all on function public.events_commit(jsonb), public.events_delete(text, text, text), public._events_insert_row(text, jsonb) from public, anon, authenticated;
