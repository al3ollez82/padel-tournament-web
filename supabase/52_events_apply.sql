-- 52_events_apply.sql (26by-1, phase 9 of the AI Events plan): apply the accepted changes of a revised document to an event.
-- Run after 51_events.sql. Safe to run again.
--
-- events_apply(p) writes the changes the admin accepted, and nothing else, in ONE transaction:
--   * the event must still be at the version the change report was made from (p.version), and the import must still be READY
--     with the same draft (p.draftHash); otherwise nothing is written
--   * only these rows can be touched: the event itself (information fields only), its event_players and event_match_meta, and
--     the teams, groups and matches of the event's own tournament
--   * a match that has been played or is being played (status FINISHED or LIVE, or a score) is never changed or deleted
--   * the import becomes APPLIED, the event's version goes up, and the audit rows (accepted and rejected changes) are added
-- p = { importId, draftHash, eventId, version, actorId, actorRole, ops: [{ op: insert|update|delete, table, id, row }], audit: [] }

create or replace function public.events_apply(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  eid text := coalesce(p->>'eventId', '');
  e record;
  imp record;
  o jsonb;
  tbl text;
  op text;
  rid text;
  rec jsonb;
  pk text;
  cols text;
  owner text;
  m record;
  n integer := 0;
  ev_cols text[] := array['name', 'description', 'format', 'category', 'event_date', 'end_date', 'start_time', 'end_time', 'venue',
    'players_count', 'max_players', 'courts_count', 'teams_count', 'max_teams', 'groups_count', 'registration_deadline',
    'match_format', 'scoring_rules', 'ranking_system', 'rules', 'special_instructions', 'notes', 'match_minutes'];
begin
  select * into e from public.events where id = eid for update;
  if not found then raise exception 'events_apply: event not found'; end if;
  if e.status in ('COMPLETED', 'CANCELLED') then raise exception 'events_apply: a % event cannot be changed', lower(e.status); end if;
  if e.version <> coalesce((p->>'version')::integer, -1) then raise exception 'events_apply: the event changed since the change report was made, check it again'; end if;
  select * into imp from public.event_imports where id = coalesce(p->>'importId', '') for update;
  if not found then raise exception 'events_apply: import not found'; end if;
  if imp.kind <> 'UPDATE' or coalesce(imp.event_id, '') <> eid then raise exception 'events_apply: this import is not an update of this event'; end if;
  if imp.status <> 'READY' then raise exception 'events_apply: this import was already %', lower(imp.status); end if;
  if imp.draft_hash <> coalesce(p->>'draftHash', '') then raise exception 'events_apply: the import changed, check it again'; end if;

  for o in select * from jsonb_array_elements(coalesce(p->'ops', '[]'::jsonb)) loop
    tbl := o->>'table'; op := o->>'op'; rid := coalesce(o->>'id', ''); rec := coalesce(o->'row', '{}'::jsonb);
    if op not in ('insert', 'update', 'delete') then raise exception 'events_apply: unknown operation %', op; end if;
    if tbl = 'events' then
      if op <> 'update' or rid <> eid then raise exception 'events_apply: the event can only be updated'; end if;
      select string_agg(format('%I', k), ',') into cols from jsonb_object_keys(rec) k where k = any (ev_cols);
      if cols is not null then
        execute format('update public.events set (%s) = (select %s from jsonb_populate_record(null::public.events, $1)) where id = $2', cols, cols) using rec, eid;
      end if;
      continue;
    end if;
    if tbl in ('teams', 'groups', 'matches') then
      if e.tournament_id = '' then raise exception 'events_apply: this event has no tournament'; end if;
      pk := 'id';
      if op = 'insert' then rec := rec || jsonb_build_object('tournamentId', e.tournament_id); end if;
      if op <> 'insert' then
        execute format('select "tournamentId" from public.%I where id = $1', tbl) into owner using rid;
        if owner is distinct from e.tournament_id then raise exception 'events_apply: % % is not part of this event', tbl, rid; end if;
      end if;
      if tbl = 'matches' and op <> 'insert' then
        select * into m from public.matches where id = rid for update;
        if m.status in ('FINISHED', 'LIVE') or m."homeScore" is not null or m."awayScore" is not null then
          raise exception 'events_apply: a match that has been played cannot be changed';
        end if;
      end if;
    elsif tbl in ('event_players', 'event_match_meta') then
      pk := case when tbl = 'event_match_meta' then 'match_id' else 'id' end;
      if op = 'insert' then rec := rec || jsonb_build_object('event_id', eid); end if;
      if op <> 'insert' then
        execute format('select event_id from public.%I where %I = $1', tbl, pk) into owner using rid;
        if owner is distinct from eid then raise exception 'events_apply: % % is not part of this event', tbl, rid; end if;
      end if;
      if tbl = 'event_players' and op = 'delete' then raise exception 'events_apply: players are marked as removed, never deleted'; end if;
    else
      raise exception 'events_apply: table % is not allowed', tbl;
    end if;

    if op = 'insert' then
      perform public._events_insert_row(tbl, rec);
    elsif op = 'delete' then
      execute format('delete from public.%I where %I = $1', tbl, pk) using rid;
    else
      select string_agg(format('%I', k), ',') into cols
        from jsonb_object_keys(rec) k
       where k not in ('id', 'tournamentId', 'event_id', 'match_id')
         and exists (select 1 from information_schema.columns c
                      where c.table_schema = 'public' and c.table_name = tbl and c.column_name = k and c.is_generated = 'NEVER');
      if cols is not null then
        execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where %I = $2', tbl, cols, cols, tbl, pk) using rec, rid;
      end if;
    end if;
    n := n + 1;
  end loop;

  update public.events set version = version + 1, updated_by = coalesce(p->>'actorId', ''), updated_at = now() where id = eid;
  update public.event_imports set status = 'APPLIED', applied_at = now(), updated_at = now() where id = imp.id;
  insert into public.event_audit (event_id, import_id, actor_id, actor_role, action, detail)
    select eid, imp.id, coalesce(p->>'actorId', ''), coalesce(p->>'actorRole', ''), coalesce(a->>'action', 'EVENT_REIMPORT_APPLIED'), coalesce(a->'detail', '{}'::jsonb)
      from jsonb_array_elements(coalesce(p->'audit', '[{"action":"EVENT_REIMPORT_APPLIED"}]'::jsonb)) a;
  return jsonb_build_object('ok', true, 'rows', n, 'version', e.version + 1);
end $$;

revoke all on function public.events_apply(jsonb) from public, anon, authenticated;
