-- 18_ranking_enrollment.sql  (update 26w) - ranking type (tournaments and leagues) and the Group Stage enrollment type.
-- Safe to run more than once. Run after 01_schema.sql.
--   tournaments."rankingType"     'STANDARD' (default: match points, difference, games won) | 'GAMES_FIRST' (Option 1) | 'POINTS_FIRST' (Option 2) | 'GAMES_FIRST_3' (Option 3)
--   leagues."rankingType"         same values; orders every league day and the overall table
--   tournaments."enrollmentType"  'TEAM' (Select Your Partner) | 'INDIVIDUAL' (organizer assigns partners); Americano is always INDIVIDUAL.
--                                 fixedPairs stays in step with it (TEAM = true).
-- games_won / games_lost / match_points / games_difference are calculated from the matches (api: tournament ranking, league grid), never typed in.
-- team_id / partner_id: a team is a row of teams ("playerIds" has the two players); the partner assignment screen shows team and partner per player.
alter table public.tournaments add column if not exists "rankingType" text not null default 'STANDARD';
alter table public.tournaments add column if not exists "enrollmentType" text not null default 'INDIVIDUAL';
alter table public.leagues add column if not exists "rankingType" text not null default 'STANDARD';
update public.tournaments set "enrollmentType" = case when "fixedPairs" and type <> 'AMERICANO' then 'TEAM' else 'INDIVIDUAL' end
 where "enrollmentType" = 'INDIVIDUAL' and "fixedPairs" and type <> 'AMERICANO';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tournaments_rankingtype_chk') then
    alter table public.tournaments add constraint tournaments_rankingtype_chk check ("rankingType" in ('STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3'));
    alter table public.tournaments add constraint tournaments_enrollmenttype_chk check ("enrollmentType" in ('TEAM', 'INDIVIDUAL'));
    alter table public.leagues add constraint leagues_rankingtype_chk check ("rankingType" in ('STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3'));
  end if;
end $$;

-- the group ranking follows tournaments."rankingType" (STANDARD: points, difference, games won; GAMES_FIRST / GAMES_FIRST_3: games won, points, difference;
-- POINTS_FIRST: points, games won, difference). Equal rows: STANDARD by name, the others by a fixed hash of the player id. The head-to-head step is done by the api (engine).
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
  rtp as (select coalesce(max("rankingType"), 'STANDARD') rt from public.tournaments where id = p_tid),
  ranked as (
    select b.*, row_number() over (partition by b.gid order by
              case when rtp.rt in ('GAMES_FIRST', 'GAMES_FIRST_3') then b.scored else b.points end desc,
              case rtp.rt when 'STANDARD' then (b.scored - b.conceded) when 'POINTS_FIRST' then b.scored else b.points end desc,
              case rtp.rt when 'STANDARD' then b.scored else (b.scored - b.conceded) end desc,
              case when rtp.rt = 'STANDARD' then lower(coalesce(pl."firstName", '') || ' ' || coalesce(pl."lastName", '')) else md5(b.pid) end) rk,
           count(*) over (partition by b.gid) n,
           bool_or(b.played > 0) over (partition by b.gid) started
    from base b left join public.players pl on pl.id = b.pid cross join rtp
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
grant execute on function public.americano_group_ranking(text) to authenticated, service_role;
