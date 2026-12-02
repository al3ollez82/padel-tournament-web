-- =====================================================================================================
-- 39_americano_ranking_matches_engine.sql  -  Run after 37. Safe to re-run. No new columns, no data changes.
-- public.americano_group_ranking now orders players exactly like the app (js/engine.js americanoRanking / rankRows):
--   1. the criteria of the ranking type, compared as the app does:
--        STANDARD           Points -> Games per Match -> Games Won              (was Points -> Difference -> Games Won)
--        POINTS_FIRST       Points -> Games Won -> Difference
--        GAMES_FIRST(_3)    Games Won -> Points -> Difference
--        POINTS_MARGIN_AVG  Points per match -> Games per Match -> +/- Average -> Games Won   (0 when no match played, as the app)
--   2. head-to-head among the players who are still level: net games in the matches where they played AGAINST each other
--      (this step was missing: level players fell straight through to the name)
--   3. last resort: the name (STANDARD, POINTS_MARGIN_AVG; compared character by character like the app) or the app's fixed
--      hash of the player id (other types; the app uses FNV-1a, the old SQL used md5, so they could disagree);
--      players with the very same name keep the group's player order, as the app's stable sort does
--   Main / Plate split: top half of the group, or only the top 2 with the draw method TOP2 (as the app).
-- Nothing in the app calls this function; it serves the SQL helpers (americano_overall_ranking, americano_top_seeds) and manual checks.
-- =====================================================================================================

-- The app's hashText(): 32-bit FNV-1a over the characters of the text.
create or replace function public._fnv1a32(p text) returns bigint
language plpgsql immutable strict as $$
declare h bigint := 2166136261; i int;
begin
  for i in 1 .. length(p) loop
    h := h # ascii(substr(p, i, 1));
    h := (h * 16777619) % 4294967296;
  end loop;
  return h;
end $$;

create or replace function public.americano_group_ranking(p_tid text)
returns table (group_id text, group_name text, player_id text, rank integer, played integer, wins integer, losses integer, ties integer,
               points integer, scored integer, conceded integer, difference integer, zone text, star text, final boolean)
language sql stable security definer set search_path = public as $$
  with fin as (
    select m.*, g.id gid from public.matches m join public.groups g on g.id = m."groupId"
    where m."tournamentId" = p_tid and m.stage = 'GROUP' and m.status = 'FINISHED' and m."homeScore" is not null and m."awayScore" is not null
  ),
  sides as (
    select gid, id mid, 'H' side, unnest("homePlayerIds") pid, "homeScore" mine, "awayScore" theirs from fin
    union all
    select gid, id, 'A', unnest("awayPlayerIds"), "awayScore", "homeScore" from fin
  ),
  base as (
    select g.id gid, g.name gname, p.pid, min(p.pos)::int pos,
           count(s.pid)::int played,
           count(*) filter (where s.mine > s.theirs)::int wins,
           count(*) filter (where s.mine < s.theirs)::int losses,
           count(*) filter (where s.mine = s.theirs)::int ties,
           (coalesce(sum(s.mine), 0))::int scored, (coalesce(sum(s.theirs), 0))::int conceded,
           (count(*) filter (where s.mine > s.theirs) * 3 + count(*) filter (where s.mine = s.theirs))::int points
    from public.groups g
    cross join lateral unnest(g."playerIds") with ordinality p(pid, pos)
    left join sides s on s.gid = g.id and s.pid = p.pid
    where g."tournamentId" = p_tid
    group by g.id, g.name, p.pid
  ),
  t as (
    select coalesce(max(case when upper(trim("rankingType")) in ('STANDARD', 'GAMES_FIRST', 'POINTS_FIRST', 'GAMES_FIRST_3', 'POINTS_MARGIN_AVG')
                             then upper(trim("rankingType")) end), 'STANDARD') rt,
           coalesce(max("drawMethod"), 'GROUP') dm
    from public.tournaments where id = p_tid
  ),
  keyed as (                                 -- the app's rankKeyList, in double precision like JavaScript numbers
    select b.*, t.rt, t.dm,
           trim(coalesce(pl."firstName", '') || ' ' || coalesce(pl."lastName", '')) pname,
           case t.rt when 'POINTS_MARGIN_AVG' then case when b.played > 0 then b.points::float8 / b.played else 0 end
                     when 'STANDARD' then b.points when 'POINTS_FIRST' then b.points else b.scored end k1,
           case t.rt when 'POINTS_MARGIN_AVG' then case when b.played > 0 then b.scored::float8 / b.played else 0 end
                     when 'STANDARD' then case when b.played > 0 then b.scored::float8 / b.played else 0 end
                     when 'POINTS_FIRST' then b.scored else b.points end k2,
           case t.rt when 'POINTS_MARGIN_AVG' then case when b.played > 0 then (b.scored - b.conceded)::float8 / b.played else 0 end
                     when 'STANDARD' then b.scored else b.scored - b.conceded end k3,
           case t.rt when 'POINTS_MARGIN_AVG' then b.scored else 0 end k4
    from base b left join public.players pl on pl.id = b.pid cross join t
  ),
  tied as (                                  -- players with the same criteria share a tie block
    select k.*, dense_rank() over (partition by k.gid order by k.k1 desc, k.k2 desc, k.k3 desc, k.k4 desc) blk from keyed k
  ),
  h2h as (                                   -- net games of a player against the others in its tie block, in the matches where they were opponents
    select a.gid, a.pid, sum(sa.mine - sa.theirs)::int net
    from tied a
    join tied o on o.gid = a.gid and o.blk = a.blk and o.pid <> a.pid
    join sides sa on sa.gid = a.gid and sa.pid = a.pid
    join sides so on so.mid = sa.mid and so.pid = o.pid and so.side <> sa.side
    group by a.gid, a.pid
  ),
  ranked as (
    select k.*, row_number() over (partition by k.gid order by k.blk,
              coalesce(h.net, 0) desc,
              (case when k.rt in ('STANDARD', 'POINTS_MARGIN_AVG') then k.pname end) collate "C" asc,
              case when k.rt in ('STANDARD', 'POINTS_MARGIN_AVG') then 0 else public._fnv1a32(k.pid) end asc,
              k.pos) rk,
           count(*) over (partition by k.gid) n,
           bool_or(k.played > 0) over (partition by k.gid) started
    from tied k left join h2h h on h.gid = k.gid and h.pid = k.pid
  ),
  gstat as (
    select "groupId" gid, bool_and(status = 'FINISHED') all_done, count(*) cnt from public.matches where "tournamentId" = p_tid and stage = 'GROUP' group by "groupId"
  )
  select r.gid, r.gname, r.pid, r.rk::int, r.played, r.wins, r.losses, r.ties, r.points, r.scored, r.conceded, (r.scored - r.conceded),
         case when r.rk <= r.main then 'MAIN' else 'PLATE' end,
         case when not r.started then '' when r.rk <= r.main then 'GREEN' else 'YELLOW' end,
         coalesce(gs.cnt > 0 and gs.all_done, false)
  from (select ranked.*, case when ranked.dm = 'TOP2' then least(2, ranked.n) else ceil(ranked.n / 2.0) end main from ranked) r
  left join gstat gs on gs.gid = r.gid
  order by r.gname, r.rk
$$;
grant execute on function public.americano_group_ranking(text) to authenticated, service_role;
