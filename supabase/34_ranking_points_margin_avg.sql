-- =====================================================================================================
-- 34_ranking_points_margin_avg.sql  -  v26as. Run after 31 (scripts 32 and 33 are one-off data fixes). Safe to re-run.
-- The ranking type POINTS_MARGIN_GAMES (Points -> Goal Margin -> Games Won) is REPLACED by POINTS_MARGIN_AVG =
--   Points per match played -> G/M (games won per match) -> +/- Average (total +/- = won - lost, divided by the matches played, 21 / 4 = 5.25) -> Games Won.
-- Tournaments and leagues that used the old type are moved to the new one.
-- =====================================================================================================
alter table public.tournaments drop constraint if exists tournaments_rankingtype_chk;
update public.tournaments set "rankingType" = 'POINTS_MARGIN_AVG' where "rankingType" = 'POINTS_MARGIN_GAMES';
alter table public.tournaments add constraint tournaments_rankingtype_chk check ("rankingType" in ('STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3', 'POINTS_MARGIN_AVG'));
alter table public.leagues drop constraint if exists leagues_rankingtype_chk;
update public.leagues set "rankingType" = 'POINTS_MARGIN_AVG' where "rankingType" = 'POINTS_MARGIN_GAMES';
alter table public.leagues add constraint leagues_rankingtype_chk check ("rankingType" in ('STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3', 'POINTS_MARGIN_AVG'));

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
              case when rtp.rt in ('GAMES_FIRST', 'GAMES_FIRST_3') then b.scored when rtp.rt = 'POINTS_MARGIN_AVG' then b.points::numeric / nullif(b.played, 0) else b.points end desc nulls last,
              case when rtp.rt = 'POINTS_MARGIN_AVG' then b.scored::numeric / nullif(b.played, 0) when rtp.rt = 'STANDARD' then (b.scored - b.conceded) when rtp.rt = 'POINTS_FIRST' then b.scored else b.points end desc nulls last,
              case when rtp.rt = 'POINTS_MARGIN_AVG' then (b.scored - b.conceded)::numeric / nullif(b.played, 0) when rtp.rt = 'STANDARD' then b.scored else (b.scored - b.conceded) end desc nulls last,
              case when rtp.rt = 'POINTS_MARGIN_AVG' then b.scored end desc nulls last,
              case when rtp.rt in ('STANDARD', 'POINTS_MARGIN_AVG') then lower(coalesce(pl."firstName", '') || ' ' || coalesce(pl."lastName", '')) else md5(b.pid) end) rk,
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
