-- 11_americano_rounds.sql (v26o). Americano tournaments: rounds with ONE Save, group ranking with stars, overall ranking for the
-- Main / Plate split. Safe to run twice. No new tables or columns: teams that are made but not yet confirmed ("draft teams") are
-- stored as a draws row with status 'DRAFT' and its drawTeams, and have no matches, so draws.status needs no change.
-- The app (Edge Function) runs the same rules in js/engine.js; these functions give you the same numbers in SQL (reports, checks).
--
--   select * from public.americano_group_ranking('<tournament id>');                -- every group, rank, points, star
--   select * from public.americano_overall_ranking('<tournament id>', 'OVERALL');   -- all players, position, Main / Plate
--   select public.americano_save_round('<group id>', 1, '[{"matchId":"m1","home":11,"away":5}, ...]');
--   select public.americano_unlock_round('<group id>', 1);
-- Points: win 3, tie 1, loss 0. Order: points, game difference, games scored, name.

create or replace function public.americano_assert_organizer() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_organizer() or public._is_service()) then
    raise exception 'Only the organizer can do this' using errcode = '42501';
  end if;
end $$;

-- Dubai wall clock as 'YYYY-MM-DDTHH:MM' (the same clock the engine uses)
create or replace function public._dubai_now() returns text language sql stable as $$
  select to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM-DD"T"HH24:MI')
$$;

-- the organizer, or the organizer assigned to that group (groups."organizerId" = auth user id), may save / unlock its rounds,
-- while the group runs and for 20 minutes after it finished (groups."organizerExpiresAt"); afterwards the group organizer can only view
create or replace function public.americano_assert_group_scorer(p_group_organizer text, p_expires text default '') returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.is_organizer() or public._is_service() then return; end if;
  if coalesce(p_group_organizer, '') <> '' and p_group_organizer = coalesce(auth.uid()::text, '') then
    if coalesce(p_expires, '') <> '' and public._dubai_now() >= p_expires then
      raise exception 'The group is finished and the 20-minute grace period is over, so the group organizer can only view it now.' using errcode = '42501';
    end if;
    return;
  end if;
  raise exception 'Only the organizer or the group organizer of this group can enter scores.' using errcode = '42501';
end $$;

-- ------------------------------------------------------------------ group ranking with stars
-- zone MAIN = top half of the group (rounded up), PLATE = the rest. star GREEN / YELLOW once a match was played; final = every match played.
create or replace function public.americano_group_ranking(p_tid text)
returns table (group_id text, group_name text, player_id text, rank integer, played integer, wins integer, losses integer, ties integer,
               points integer, scored integer, conceded integer, difference integer, zone text, star text, final boolean)
language sql stable security definer set search_path = public as $$
  with fin as (
    select m.*, g.id gid from public.matches m join public.groups g on g.id = m."groupId"
    where m."tournamentId" = p_tid and m.stage = 'GROUP' and m.status = 'FINISHED' and m."homeScore" is not null and m."awayScore" is not null
  ),
  sides as (
    select gid, unnest("homePlayerIds") pid, "homeScore" mine, "awayScore" theirs from fin
    union all
    select gid, unnest("awayPlayerIds"), "awayScore", "homeScore" from fin
  ),
  base as (
    select g.id gid, g.name gname, p.pid,
           count(s.pid)::int played,
           count(*) filter (where s.mine > s.theirs)::int wins,
           count(*) filter (where s.mine < s.theirs)::int losses,
           count(*) filter (where s.mine = s.theirs)::int ties,
           (coalesce(sum(s.mine), 0) )::int scored, (coalesce(sum(s.theirs), 0))::int conceded,
           (count(*) filter (where s.mine > s.theirs) * 3 + count(*) filter (where s.mine = s.theirs))::int points
    from public.groups g
    cross join lateral unnest(g."playerIds") p(pid)
    left join sides s on s.gid = g.id and s.pid = p.pid
    where g."tournamentId" = p_tid
    group by g.id, g.name, p.pid
  ),
  ranked as (
    select b.*, row_number() over (partition by b.gid order by b.points desc, (b.scored - b.conceded) desc, b.scored desc,
              lower(coalesce(pl."firstName", '') || ' ' || coalesce(pl."lastName", ''))) rk,
           count(*) over (partition by b.gid) n,
           bool_or(b.played > 0) over (partition by b.gid) started
    from base b left join public.players pl on pl.id = b.pid
  ),
  gstat as (
    select "groupId" gid, bool_and(status = 'FINISHED') all_done, count(*) cnt from public.matches where "tournamentId" = p_tid and stage = 'GROUP' group by "groupId"
  )
  select r.gid, r.gname, r.pid, r.rk::int, r.played, r.wins, r.losses, r.ties, r.points, r.scored, r.conceded, (r.scored - r.conceded),
         case when r.rk <= ceil(r.n / 2.0) then 'MAIN' else 'PLATE' end,
         case when not r.started then '' when r.rk <= ceil(r.n / 2.0) then 'GREEN' else 'YELLOW' end,
         coalesce(gs.cnt > 0 and gs.all_done, false)
  from ranked r left join gstat gs on gs.gid = r.gid
  order by r.gname, r.rk
$$;

-- ------------------------------------------------------------------ overall ranking and the Main / Plate split
-- method GROUP   : the top half of each group (rounded up) goes to MAIN, the rest to PLATE.
-- method OVERALL : the best half of ALL players by total points (then difference, games scored, name) goes to MAIN, the rest to PLATE.
create or replace function public.americano_overall_ranking(p_tid text, p_method text default 'GROUP')
returns table (overall_pos integer, player_id text, group_id text, group_name text, group_rank integer, points integer, difference integer, scored integer, zone text)
language sql stable security definer set search_path = public as $$
  with r as (
    select gr.*, count(*) over () total,
           row_number() over (order by gr.points desc, gr.difference desc, gr.scored desc, lower(coalesce(pl."firstName", '') || ' ' || coalesce(pl."lastName", ''))) pos
    from public.americano_group_ranking(p_tid) gr left join public.players pl on pl.id = gr.player_id
  )
  select r.pos::int, r.player_id, r.group_id, r.group_name, r.rank, r.points, r.difference, r.scored,
         case when upper(coalesce(p_method, 'GROUP')) = 'OVERALL' then (case when r.pos <= ceil(r.total / 2.0) then 'MAIN' else 'PLATE' end) else r.zone end
  from r order by r.pos
$$;

-- ------------------------------------------------------------------ Save Round (one button, all scores, locks the round)
-- p_scores = [{"matchId": "...", "home": 11, "away": 5}, ...] for EVERY match of the round. All or nothing.
-- Rules: the earlier round of the group must be saved; a finished match adds up to the scoring target; knockout draws must not exist.
create or replace function public.americano_save_round(p_group_id text, p_round integer, p_scores jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare g record; t record; m record; x jsonb; v_h integer; v_a integer; v_n integer := 0; v_total integer;
begin
  select * into g from public.groups where id = p_group_id;
  if not found then raise exception 'Group not found.'; end if;
  perform public.americano_assert_group_scorer(g."organizerId", g."organizerExpiresAt");
  select * into t from public.tournaments where id = g."tournamentId";
  if t.type <> 'AMERICANO' then raise exception 'Tournament not found.'; end if;
  if t.status = 'closed' or t.stage = 'FINISHED' then raise exception 'This tournament is finished, so it is read-only.'; end if;
  if t.stage <> 'GROUP' then raise exception 'The group stage is over: the knockout draws exist. Scores can no longer be saved here.'; end if;
  select count(*) into v_total from public.matches where "groupId" = p_group_id and round = p_round and stage = 'GROUP';
  if v_total = 0 then raise exception 'Round not found.'; end if;
  if not exists (select 1 from public.matches where "groupId" = p_group_id and round = p_round and stage = 'GROUP' and status <> 'FINISHED') then
    raise exception 'This round is saved and locked. Unlock it to correct a score.';
  end if;
  if exists (select 1 from public.matches where "groupId" = p_group_id and stage = 'GROUP' and round < p_round and status <> 'FINISHED') then
    raise exception 'Save the earlier round of this group first.';
  end if;
  if p_scores is null or jsonb_typeof(p_scores) <> 'array' or jsonb_array_length(p_scores) < v_total then
    raise exception 'Enter the score of every match first. Save Round needs all % scores.', v_total;
  end if;
  -- validate every match before writing anything
  for m in select * from public.matches where "groupId" = p_group_id and round = p_round and stage = 'GROUP' order by slot loop
    select e into x from jsonb_array_elements(p_scores) e where e ->> 'matchId' = m.id limit 1;
    if x is null or coalesce(x ->> 'home', '') = '' or coalesce(x ->> 'away', '') = '' then raise exception 'Enter the score of every match first.'; end if;
    if (x ->> 'home') !~ '^\d+$' or (x ->> 'away') !~ '^\d+$' then raise exception 'Enter both scores as whole numbers.'; end if;
    v_h := (x ->> 'home')::int; v_a := (x ->> 'away')::int;
    if v_h + v_a <> t."scoringTarget" then
      raise exception 'A finished match has % in total. These scores add up to %.', t."scoringTarget", v_h + v_a;
    end if;
  end loop;
  for m in select * from public.matches where "groupId" = p_group_id and round = p_round and stage = 'GROUP' order by slot loop
    select e into x from jsonb_array_elements(p_scores) e where e ->> 'matchId' = m.id limit 1;
    update public.matches set "homeScore" = (x ->> 'home')::int, "awayScore" = (x ->> 'away')::int, status = 'FINISHED' where id = m.id;
    v_n := v_n + 1;
  end loop;
  -- teams that were made from the old table are no longer valid
  delete from public."drawTeams" where "drawId" in (select id from public.draws where "tournamentId" = t.id and status = 'DRAFT');
  delete from public.draws where "tournamentId" = t.id and status = 'DRAFT';
  return v_n;
end $$;

-- ------------------------------------------------------------------ unlock the last saved round to correct a score
create or replace function public.americano_unlock_round(p_group_id text, p_round integer) returns integer
language plpgsql security definer set search_path = public as $$
declare g record; t record; v_n integer;
begin
  select * into g from public.groups where id = p_group_id;
  if not found then raise exception 'Group not found.'; end if;
  perform public.americano_assert_group_scorer(g."organizerId", g."organizerExpiresAt");
  select * into t from public.tournaments where id = g."tournamentId";
  if t.status = 'closed' or t.stage = 'FINISHED' then raise exception 'This tournament is finished, so it is read-only.'; end if;
  if t.stage <> 'GROUP' then raise exception 'The knockout draws exist, so the group rounds are final.'; end if;
  if exists (select 1 from public.matches where "groupId" = p_group_id and round = p_round and stage = 'GROUP' and status <> 'FINISHED') then
    raise exception 'This round is not saved yet.';
  end if;
  if exists (select 1 from public.matches where "groupId" = p_group_id and stage = 'GROUP' and round > p_round and status in ('FINISHED', 'LIVE')) then
    raise exception 'A later round already has results. Unlock that round first.';
  end if;
  update public.matches set status = 'NOT_STARTED' where "groupId" = p_group_id and round = p_round and stage = 'GROUP';
  get diagnostics v_n = row_count;
  delete from public."drawTeams" where "drawId" in (select id from public.draws where "tournamentId" = t.id and status = 'DRAFT');
  delete from public.draws where "tournamentId" = t.id and status = 'DRAFT';
  return v_n;
end $$;

grant execute on function public.americano_group_ranking(text), public.americano_overall_ranking(text, text) to authenticated, service_role;
grant execute on function public.americano_assert_group_scorer(text, text) to authenticated, service_role;
grant execute on function public.americano_save_round(text, integer, jsonb), public.americano_unlock_round(text, integer) to authenticated, service_role;
