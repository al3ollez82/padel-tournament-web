-- 12_league_round_save.sql (v26p). League days: ONE Save per round, in SQL. Safe to run twice. No new tables or columns.
--   select public.league_save_round('<week id>', 2, '[{"matchId":"lmt_1","home":3,"away":2}, ...]');   -- every match of round 2
--   select public.league_unlock_round('<week id>', 2);                                                   -- organizer correction
-- Same rules as js/engine.js saveLeagueRound: every match of the round needs both scores, whole numbers, adding up to the day's total
-- games; all are checked before anything is written; the round is then FINISHED at once and the day's ranking is rebuilt ONCE.
-- Needs 07_league_admin.sql (league_rebuild_ranking). The organizer or the Div Organizer of that day may save; only the organizer unlocks.

create or replace function public.league_week_total_games(p_week_id text) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(w."totalGames", 0), l."totalGames") from public."leagueWeeks" w join public.leagues l on l.id = w."leagueId" where w.id = p_week_id
$$;

-- week status after a change: FINISHED when every match is FINISHED, otherwise GENERATED
create or replace function public.league_sync_week_status(p_week_id text) returns text
language plpgsql security definer set search_path = public as $$
declare v_done boolean; v_status text; v_lid text; v_lstatus text;
begin
  select bool_and(status = 'FINISHED') into v_done from public."leagueMatches" where "weekId" = p_week_id;
  v_status := case when coalesce(v_done, false) then 'FINISHED' else 'GENERATED' end;
  update public."leagueWeeks" set status = v_status where id = p_week_id;
  select lg.id, lg.status into v_lid, v_lstatus from public.leagues lg join public."leagueWeeks" w on w."leagueId" = lg.id where w.id = p_week_id;
  if v_status = 'GENERATED' and v_lstatus = 'closed' then update public.leagues set status = 'active' where id = v_lid; end if;
  if v_status = 'FINISHED' and not exists (select 1 from public."leagueWeeks" where "leagueId" = v_lid and status <> 'FINISHED') then
    update public.leagues set status = 'closed' where id = v_lid;
  end if;
  return v_status;
end $$;

create or replace function public.league_save_round(p_week_id text, p_round integer, p_scores jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w record; m record; x jsonb; v_T integer; v_h integer; v_a integer; v_n integer; v_i integer := 0; v_total integer; v_status text;
begin
  select * into w from public."leagueWeeks" where id = p_week_id;
  if not found then raise exception 'League day not found.'; end if;
  if not (public.is_organizer() or public._is_service() or w."divOrganizerId" = coalesce(auth.uid()::text, '')) then
    raise exception 'Only the organizer or the Div Organizer of this division can enter scores.' using errcode = '42501';
  end if;
  if w.status in ('SCHEDULED', 'OPEN') then raise exception 'The matches of this day have not been generated yet.'; end if;
  select count(*) into v_total from public."leagueMatches" where "weekId" = p_week_id and round = p_round;
  if v_total = 0 then raise exception 'Round not found.'; end if;
  if not exists (select 1 from public."leagueMatches" where "weekId" = p_week_id and round = p_round and status <> 'FINISHED') then
    raise exception 'Round % is saved and locked. The organizer can unlock it to correct a score.', p_round;
  end if;
  v_T := public.league_week_total_games(p_week_id);
  if p_scores is null or jsonb_typeof(p_scores) <> 'array' then raise exception 'Enter the score of every match first.'; end if;
  -- 1) check every match before writing anything
  for m in select * from public."leagueMatches" where "weekId" = p_week_id and round = p_round order by slot loop
    v_i := v_i + 1;
    select e into x from jsonb_array_elements(p_scores) e where e ->> 'matchId' = m.id limit 1;
    if x is null or coalesce(x ->> 'home', '') = '' or coalesce(x ->> 'away', '') = '' then
      raise exception 'Enter the score of every match first. Save Round needs all % scores.', v_total;
    end if;
    if (x ->> 'home') !~ '^\d+$' or (x ->> 'away') !~ '^\d+$' then raise exception 'Match %: enter the scores as whole numbers.', v_i; end if;
    v_h := (x ->> 'home')::int; v_a := (x ->> 'away')::int;
    if v_h > v_T or v_a > v_T then raise exception 'Match %: a score cannot be more than % games.', v_i, v_T; end if;
    if v_h + v_a <> v_T then raise exception 'Match %: a finished match has % games in total. These scores add up to %.', v_i, v_T, v_h + v_a; end if;
  end loop;
  -- 2) write them all
  v_n := 0;
  for m in select * from public."leagueMatches" where "weekId" = p_week_id and round = p_round order by slot loop
    select e into x from jsonb_array_elements(p_scores) e where e ->> 'matchId' = m.id limit 1;
    update public."leagueMatches" set "homeScore" = (x ->> 'home')::int, "awayScore" = (x ->> 'away')::int, status = 'FINISHED' where id = m.id;
    v_n := v_n + 1;
  end loop;
  -- 3) the day's status and its ranking, once (league_rebuild_ranking is organizer-only: run it as the service role from here)
  v_status := public.league_sync_week_status(p_week_id);
  perform public.league_rebuild_ranking_internal(p_week_id);
  return jsonb_build_object('saved', v_n, 'dayFinished', v_status = 'FINISHED',
    'nextRound', case when exists (select 1 from public."leagueMatches" where "weekId" = p_week_id and round = p_round + 1) then p_round + 1 else 0 end);
end $$;

create or replace function public.league_unlock_round(p_week_id text, p_round integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  perform public.league_assert_organizer();
  if not exists (select 1 from public."leagueWeeks" where id = p_week_id) then raise exception 'League day not found.'; end if;
  if not exists (select 1 from public."leagueMatches" where "weekId" = p_week_id and round = p_round) then raise exception 'Round not found.'; end if;
  if exists (select 1 from public."leagueMatches" where "weekId" = p_week_id and round = p_round and status <> 'FINISHED') then raise exception 'This round is not saved yet.'; end if;
  update public."leagueMatches" set status = 'NOT_STARTED' where "weekId" = p_week_id and round = p_round;   -- the scores stay in the boxes
  get diagnostics v_n = row_count;
  perform public.league_sync_week_status(p_week_id);
  perform public.league_rebuild_ranking_internal(p_week_id);
  return v_n;
end $$;

grant execute on function public.league_save_round(text, integer, jsonb), public.league_unlock_round(text, integer) to authenticated, service_role;
