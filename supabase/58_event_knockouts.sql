-- =====================================================================================================
-- 58_event_knockouts.sql  -  Update 26ct-1: knockout matches for events, set scores, flights. Run after 53. Safe to run twice.
--
--   event_matches.stage      GROUP, FINAL (the championship final of 26ca) and now KNOCKOUT: a quarter-final, semi-final or final of a
--                            bracket the document lists. A knockout side is a slot until its pair is known:
--                              slot_a / slot_b  'F|<flight>|<groupId>|<rank>'  the pair ranked <rank> of that group in that flight
--                                               'W|<match no>'                 the winner of that match
--                            The api fills the pairs (events/knockout.js) as soon as a flight's last match or the earlier knockout
--                            match is confirmed. Until then group_a_id / group_b_id may be empty (null), and two pairs of the SAME
--                            group may meet in a knockout match. Knockout matches never count in the group standings.
--   event_matches.flight     the flight (time slot / level pool) of a group-stage match, e.g. "Men's A": its pairs are ranked
--                            inside each group by set points (1 per set won), matches won, set difference, game difference and fewest
--                            games conceded (events/knockout.js flightTables). The group standings (evg_recalc) do not change.
--   event_matches.bracket, ko_round   labels ("Men's Plate", "QF1")
--   sets_a / sets_b / set_scores  sets won and the set scores ("5-3 4-5 10-8"); a match tie-break is one game in score_a / score_b.
--                            A knockout match, and a group match with a flight, needs set scores; a knockout match needs a winner.
-- =====================================================================================================

alter table public.event_matches add column if not exists flight     text not null default '';
alter table public.event_matches add column if not exists bracket    text not null default '';
alter table public.event_matches add column if not exists ko_round   text not null default '';
alter table public.event_matches add column if not exists slot_a     text not null default '';
alter table public.event_matches add column if not exists slot_b     text not null default '';
alter table public.event_matches add column if not exists sets_a     integer;
alter table public.event_matches add column if not exists sets_b     integer;
alter table public.event_matches add column if not exists set_scores text not null default '';
alter table public.event_match_results add column if not exists set_scores text not null default '';

alter table public.event_matches alter column group_a_id drop not null;
alter table public.event_matches alter column group_b_id drop not null;
alter table public.event_matches drop constraint if exists event_matches_stage_chk;
alter table public.event_matches add constraint event_matches_stage_chk check (stage in ('GROUP', 'FINAL', 'KNOCKOUT'));
alter table public.event_matches drop constraint if exists event_matches_groups_chk;
alter table public.event_matches add constraint event_matches_groups_chk
  check (stage = 'KNOCKOUT' or (group_a_id is not null and group_b_id is not null and group_a_id <> group_b_id));
alter table public.event_matches drop constraint if exists event_matches_sets_chk;
alter table public.event_matches add constraint event_matches_sets_chk
  check ((sets_a is null) = (sets_b is null) and (sets_a is null or score_a is not null));
alter table public.event_matches drop constraint if exists event_matches_ko_chk;
alter table public.event_matches add constraint event_matches_ko_chk
  check (stage <> 'KNOCKOUT' or score_a is null or coalesce(sets_a, score_a) <> coalesce(sets_b, score_b));
alter table public.event_matches drop constraint if exists event_matches_ko_pairs_chk;
alter table public.event_matches add constraint event_matches_ko_pairs_chk
  check (status not in ('PLAYED', 'CONFIRMED', 'LIVE') or stage <> 'KNOCKOUT' or (group_a_id is not null and group_b_id is not null));

-- =====================================================================================================
-- events_result(p) as in 53, plus setsA, setsB, setScores (kept on the match and in the history).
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
  ta integer := (p->>'setsA')::integer;
  tb integer := (p->>'setsB')::integer;
  ss text := left(btrim(coalesce(p->>'setScores', '')), 60);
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
    sa := m.score_a; sb := m.score_b; ta := m.sets_a; tb := m.sets_b; ss := m.set_scores; conf := true;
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
    if (ta is null) <> (tb is null) or coalesce(ta, 0) not between 0 and 9 or coalesce(tb, 0) not between 0 and 9 then raise exception 'events_result: sets won are 0 to 9 for each pair'; end if;
    if m.stage = 'KNOCKOUT' and coalesce(ta, sa) = coalesce(tb, sb) then raise exception 'events_result: a knockout match needs a winner'; end if;
    if (m.stage = 'KNOCKOUT' or m.flight <> '') and ta is null then raise exception 'events_result: enter the set scores of this match'; end if;
  end if;

  perform set_config('evg.result', '1', true);
  st := case when act = 'CLEAR' then 'SCHEDULED' when conf then 'CONFIRMED' else 'PLAYED' end;
  update public.event_matches set score_a = case when act = 'CLEAR' then null else sa end, score_b = case when act = 'CLEAR' then null else sb end,
         sets_a = case when act = 'CLEAR' then null else ta end, sets_b = case when act = 'CLEAR' then null else tb end,
         set_scores = case when act = 'CLEAR' then '' else coalesce(ss, '') end,
         status = st, version = version + 1, updated_at = now() where id = m.id;
  perform set_config('evg.result', '', true);
  insert into public.event_match_results (event_id, match_id, action, score_a, score_b, set_scores, status, reason, by_id, by_role)
    values (eid, m.id, act, case when act = 'CLEAR' then null else sa end, case when act = 'CLEAR' then null else sb end, case when act = 'CLEAR' then '' else coalesce(ss, '') end, st, why, coalesce(p->>'actorId', ''), coalesce(p->>'actorRole', ''));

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
                               'after', case when act = 'CLEAR' then jsonb_build_array(null, null, st) else jsonb_build_array(sa, sb, st) end, 'sets', case when act = 'CLEAR' then '' else coalesce(ss, '') end, 'reason', why));
  return jsonb_build_object('ok', true, 'matchId', m.id, 'status', st, 'version', m.version + 1);
end $$;

revoke all on function public.events_result(jsonb) from public, anon, authenticated;
