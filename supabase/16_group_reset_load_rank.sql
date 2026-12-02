-- 16_group_reset_load_rank.sql - reset a group's matches, load matches with results, recalculate a stored ranking.
-- Safe to run more than once. Run after 01_schema.sql, 11_americano_rounds.sql and 14_group_courts_theme.sql.
-- YOUR TABLES: matches (home/away = team 1/team 2): "homePlayerIds"[1..2] = team1_player1/2, "awayPlayerIds"[1..2] = team2_player1/2,
--   "homeScore" = score_team1, "awayScore" = score_team2, round = round_number, "groupId" = group_id, "tournamentId" = tournament_id,
--   the category (Men) and date live on tournaments (category 'MEN', date). There was no ranking table (the app calculates it live),
--   so group_rankings is created here with player_id, total_points, goal_difference, rank_position.
-- Run as the SQL editor / service role (postgres) or as an organizer.

create table if not exists public.group_rankings (
  group_id        text not null references public.groups (id) on delete cascade,
  player_id       text not null,
  total_points    integer not null default 0,
  goals_against   integer not null default 0,
  goal_difference integer not null default 0,
  rank_position   integer not null default 0,
  points_mode     text not null default 'GOALS',
  updated_at      timestamptz not null default now(),
  primary key (group_id, player_id)
);
alter table public.group_rankings enable row level security;
grant select on public.group_rankings to anon, authenticated;
drop policy if exists group_rankings_read on public.group_rankings;
create policy group_rankings_read on public.group_rankings for select to anon, authenticated using (true);

-- ------------------------------------------------------------------ find the group: tournament date + category + group name
create or replace function public.find_group_id(p_date text, p_category text, p_group_name text) returns text
language plpgsql stable security definer set search_path = public as $$
declare ids text[]; seen text;
begin
  -- tolerant match: date may carry a time, category may be 'Men' / 'MEN' / 'Men Double', group may be 'D' or 'Group D'
  select array_agg(g.id) into ids from public.groups g join public.tournaments t on t.id = g."tournamentId"
   where left(btrim(t.date), 10) = left(btrim(p_date), 10)
     and upper(btrim(t.category)) like upper(btrim(p_category)) || '%'
     and upper(regexp_replace(btrim(g.name), '^group\s+', '', 'i')) = upper(btrim(p_group_name));
  if ids is null then
    select string_agg(format('%s | date=%s | category=%s | group=%s | id=%s', t.name, t.date, t.category, g.name, g.id), E'\n') into seen
      from public.groups g join public.tournaments t on t.id = g."tournamentId" where upper(g.name) like '%' || upper(p_group_name);
    raise exception E'No group % found for % tournament on %. Groups named like that:\n%', p_group_name, p_category, p_date, coalesce(seen, '(none)');
  end if;
  if array_length(ids, 1) > 1 then raise exception 'More than one group matches (% found). Use the group id directly.', array_length(ids, 1); end if;
  return ids[1];
end $$;

-- ------------------------------------------------------------------ 1. reset_group_matches(group_id)
-- Deletes every group-stage match of the group (the scores are columns of the match, so they go with it), clears the group's finished stamp,
-- empties its ranking rows and throws away unconfirmed draft draws. Refuses once the knockout stage started, unless p_force is true.
create or replace function public.reset_group_matches(p_group_id text, p_force boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare g record; t record; n integer;
begin
  if not (public.is_organizer() or public._is_service()) then raise exception 'Only the organizer can do this' using errcode = '42501'; end if;
  select * into g from public.groups where id = p_group_id;
  if not found then raise exception 'Group not found.'; end if;
  select * into t from public.tournaments where id = g."tournamentId";
  if not p_force and (t.status = 'closed' or t.stage <> 'GROUP') then
    raise exception 'The tournament is past the group stage (stage %, status %). Pass p_force => true to reset anyway.', t.stage, t.status;
  end if;
  delete from public.matches where "groupId" = p_group_id and stage = 'GROUP';
  get diagnostics n = row_count;
  delete from public.group_rankings where group_id = p_group_id;
  update public.groups set "finishedAt" = '', "organizerExpiresAt" = '' where id = p_group_id;
  delete from public."drawTeams" where "drawId" in (select id from public.draws where "tournamentId" = t.id and status = 'DRAFT');
  delete from public.draws where "tournamentId" = t.id and status = 'DRAFT';
  return n;
end $$;

-- ------------------------------------------------------------------ helper: a player of the group by id, full name or a unique first name
create or replace function public._group_player(p_group_id text, p_ref text) returns text
language plpgsql stable security definer set search_path = public as $$
declare ref text := lower(regexp_replace(trim(coalesce(p_ref, '')), '\s+', ' ', 'g')); ids text[];
begin
  if ref = '' then raise exception 'A match needs four players.'; end if;
  select array_agg(p.id) into ids from public.groups g, unnest(g."playerIds") pid join public.players p on p.id = pid
   where g.id = p_group_id and (lower(p.id) = ref or lower(trim(coalesce(p."firstName", '') || ' ' || coalesce(p."lastName", ''))) = ref);
  if array_length(ids, 1) = 1 then return ids[1]; end if;
  select array_agg(p.id) into ids from public.groups g, unnest(g."playerIds") pid join public.players p on p.id = pid
   where g.id = p_group_id and lower(trim(coalesce(p."firstName", ''))) = ref;
  if array_length(ids, 1) = 1 then return ids[1]; end if;
  raise exception 'Player "%" was not found (or is ambiguous) in this group.', p_ref;
end $$;

-- ------------------------------------------------------------------ 2. insert_group_matches_with_results(group_id, matches[])
-- p_matches is a jsonb array. Each item:
--   { "round": 1, "team1": ["Quentin Dutartre","Farid Khalife"], "team2": ["Patrick Saba","Tony Saade"], "score": "02-14" }
-- team players may be names or player ids; the score text is parsed ("02-14", also with a non-breaking hyphen or en dash) into score_team1 / score_team2.
-- Instead of "score" you may pass "score_team1" and "score_team2". The group must have no group-stage matches yet (run reset_group_matches first).
-- Every match must add up to the tournament's scoring target (16). Returns the number of matches inserted.
create or replace function public.insert_group_matches_with_results(p_group_id text, p_matches jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare g record; t record; x jsonb; s1 int; s2 int; rnd int; pl text[]; parts text[]; k int := 0; slot_in_round int; last_round int := -1; i int;
begin
  if not (public.is_organizer() or public._is_service()) then raise exception 'Only the organizer can do this' using errcode = '42501'; end if;
  select * into g from public.groups where id = p_group_id;
  if not found then raise exception 'Group not found.'; end if;
  select * into t from public.tournaments where id = g."tournamentId";
  if p_matches is null or jsonb_typeof(p_matches) <> 'array' or jsonb_array_length(p_matches) = 0 then raise exception 'p_matches must be a non-empty json array.'; end if;
  if exists (select 1 from public.matches where "groupId" = p_group_id and stage = 'GROUP') then
    raise exception 'The group still has matches. Run reset_group_matches first.';
  end if;
  for x in select e from jsonb_array_elements(p_matches) e loop
    rnd := coalesce(nullif(x ->> 'round', ''), x ->> 'round_number')::int;
    if rnd is null then raise exception 'Every match needs a round.'; end if;
    if x ? 'score' then
      parts := regexp_split_to_array(regexp_replace(trim(x ->> 'score'), '[^0-9]+', '-', 'g'), '-');
      if array_length(parts, 1) <> 2 then raise exception 'Cannot read the score "%".', x ->> 'score'; end if;
      s1 := parts[1]::int; s2 := parts[2]::int;
    else s1 := (x ->> 'score_team1')::int; s2 := (x ->> 'score_team2')::int; end if;
    if s1 is null or s2 is null or s1 < 0 or s2 < 0 then raise exception 'Round %: a match needs both scores.', rnd; end if;
    if s1 + s2 <> t."scoringTarget" then raise exception 'Round %: % + % = %, but a match has % in total.', rnd, s1, s2, s1 + s2, t."scoringTarget"; end if;
    pl := array[ public._group_player(p_group_id, coalesce(x -> 'team1' ->> 0, x ->> 'team1_player1_id')), public._group_player(p_group_id, coalesce(x -> 'team1' ->> 1, x ->> 'team1_player2_id')),
                 public._group_player(p_group_id, coalesce(x -> 'team2' ->> 0, x ->> 'team2_player1_id')), public._group_player(p_group_id, coalesce(x -> 'team2' ->> 1, x ->> 'team2_player2_id')) ];
    if (select count(distinct v) from unnest(pl) v) <> 4 then raise exception 'Round %: the four players of a match must all be different.', rnd; end if;
    if rnd <> last_round then slot_in_round := 0; last_round := rnd; end if;
    insert into public.matches (id, "tournamentId", stage, "groupId", slot, date, round, "homePlayerIds", "awayPlayerIds", "homeScore", "awayScore", status)
    values ('m_' || replace(gen_random_uuid()::text, '-', ''), t.id, 'GROUP', p_group_id, k, coalesce(t.date, ''), rnd, array[pl[1], pl[2]], array[pl[3], pl[4]], s1, s2, 'FINISHED');
    k := k + 1; slot_in_round := slot_in_round + 1;
  end loop;
  delete from public."drawTeams" where "drawId" in (select id from public.draws where "tournamentId" = t.id and status = 'DRAFT');
  delete from public.draws where "tournamentId" = t.id and status = 'DRAFT';
  return k;
end $$;

-- ------------------------------------------------------------------ 3. recalculate_group_ranking(group_id)
-- total_points = all goals the player scored in the group's finished matches (p_mode 'GOALS', your rule).
-- p_mode 'WINS' = the app's own rule (3 per win, 1 per tie) - the live tables inside the app always use that rule.
-- Order: points desc, goal difference desc, head-to-head desc (goals for - against in matches against the players tied on points and difference),
-- then a random uuid. Writes group_rankings and returns it.
create or replace function public.recalculate_group_ranking(p_group_id text, p_mode text default 'GOALS')
returns table (player_id text, total_points integer, goal_difference integer, rank_position integer)
language plpgsql security definer set search_path = public as $$
declare mode text := upper(coalesce(p_mode, 'GOALS'));
begin
  if not (public.is_organizer() or public._is_service()) then raise exception 'Only the organizer can do this' using errcode = '42501'; end if;
  if not exists (select 1 from public.groups where id = p_group_id) then raise exception 'Group not found.'; end if;
  if mode not in ('GOALS', 'WINS') then raise exception 'Mode must be GOALS or WINS.'; end if;
  delete from public.group_rankings where group_id = p_group_id;
  insert into public.group_rankings (group_id, player_id, total_points, goals_against, goal_difference, rank_position, points_mode)
  with fin as (
    select m.id mid, m."homePlayerIds" h, m."awayPlayerIds" a, m."homeScore" hs, m."awayScore" asc_
    from public.matches m where m."groupId" = p_group_id and m.stage = 'GROUP' and m.status = 'FINISHED' and m."homeScore" is not null and m."awayScore" is not null
  ),
  ps as (   -- one row per player per match: side, own score, opponent score
    select mid, unnest(h) pid, 'H' side, hs mine, asc_ theirs from fin
    union all select mid, unnest(a), 'A', asc_, hs from fin
  ),
  base as (
    select p.pid,
           coalesce(sum(ps.mine), 0)::int scored, coalesce(sum(ps.theirs), 0)::int conceded,
           (coalesce(sum(ps.mine), 0) - coalesce(sum(ps.theirs), 0))::int diff,
           (count(*) filter (where ps.mine > ps.theirs) * 3 + count(*) filter (where ps.mine = ps.theirs))::int winpts
    from public.groups g cross join lateral unnest(g."playerIds") p(pid) left join ps on ps.pid = p.pid
    where g.id = p_group_id group by p.pid
  ),
  scored as (select b.*, case when mode = 'WINS' then b.winpts else b.scored end pts from base b),
  h2h as (   -- net goals against the players that are level on points and difference
    select a.pid, coalesce(sum(a.mine - a.theirs), 0)::int net
    from ps a join ps b on b.mid = a.mid and b.side <> a.side
         join scored sa on sa.pid = a.pid join scored sb on sb.pid = b.pid and sb.pts = sa.pts and sb.diff = sa.diff
    group by a.pid
  )
  select p_group_id, s.pid, s.pts, s.conceded, s.diff,
         (row_number() over (order by s.pts desc, s.diff desc, coalesce(h.net, 0) desc, gen_random_uuid()))::int, mode
  from scored s left join h2h h on h.pid = s.pid;
  return query select r.player_id, r.total_points, r.goal_difference, r.rank_position from public.group_rankings r where r.group_id = p_group_id order by r.rank_position;
end $$;

grant execute on function public.find_group_id(text, text, text), public.reset_group_matches(text, boolean),
  public.insert_group_matches_with_results(text, jsonb), public.recalculate_group_ranking(text, text) to authenticated, service_role;
