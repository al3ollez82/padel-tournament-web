-- =====================================================================================================
-- 59_event_set_points.sql  -  Update 26cw-1: groups (squads) can score points per set won, weighted per round. Run after 58.
-- Safe to run twice.
--
--   events.settings.scoring = { "mode": "SETS", "perRound": { "round 1": 1, "round 2": 2, "": 3 } }
--     A match's round is its knockout round (event_matches.ko_round) or the name of its round (event_rounds.name, "Round <n>"
--     when empty); "" = a match with no round. Keys are lower case with single spaces. A round not in the list scores 1 per set.
--     Group AND knockout matches count (the Championship Final does not). A match is won on sets, or on games when the sets are
--     level. Order: points, matches won, set difference, game difference, fewest games conceded, then the organizer's tie_order.
--   Without that setting (mode MATCHES, every event so far) nothing changes: win 3, tie 1, loss 0, group matches only.
--   The api (events/groups.js standings) counts the same way.
-- =====================================================================================================

alter table public.event_group_standings add column if not exists sets_won  integer not null default 0;
alter table public.event_group_standings add column if not exists sets_lost integer not null default 0;

create or replace function public.evg_recalc(eid text) returns void
language plpgsql security definer set search_path = public as $$
declare
  sc jsonb;
begin
  select coalesce(settings->'scoring', '{}'::jsonb) into sc from public.events where id = eid;
  delete from public.event_group_standings where event_id = eid;

  if coalesce(sc->>'mode', '') <> 'SETS' then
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
    update public.event_group_standings a set tie_flag = true
     where a.event_id = eid and exists (
       select 1 from public.event_group_standings b
         join public.event_groups gb on gb.event_id = b.event_id and gb.id = b.group_id
         join public.event_groups ga on ga.event_id = a.event_id and ga.id = a.group_id
        where b.event_id = eid and b.group_id <> a.group_id and b.points = a.points and b.games_won = a.games_won and b.diff = a.diff
          and a.played > 0 and (ga.tie_order is null or gb.tie_order is null or ga.tie_order = gb.tie_order));
    return;
  end if;

  -- 26cw: points per set won, weighted per round; both sides of a match count (two pairs of one group may meet in a knockout)
  insert into public.event_group_standings (event_id, group_id, rank, played, won, tied, lost, points, games_won, games_lost, diff, sets_won, sets_lost)
  select eid, s.id, row_number() over (order by s.points desc, s.won desc, s.sw - s.sl desc, s.gw - s.gl desc, s.gl asc, s.tie_order asc nulls last, s.sort, s.name, s.id),
         s.played, s.won, s.tied, s.lost, s.points, s.gw, s.gl, s.gw - s.gl, s.sw, s.sl
    from (select g.id, g.name, g.sort, g.tie_order,
                 count(x.gf)::int as played,
                 count(*) filter (where x.res > 0)::int as won,
                 count(*) filter (where x.res = 0)::int as tied,
                 count(*) filter (where x.res < 0)::int as lost,
                 coalesce(sum(x.sf * x.w), 0)::int as points,
                 coalesce(sum(x.gf), 0)::int as gw, coalesce(sum(x.ga), 0)::int as gl,
                 coalesce(sum(x.sf), 0)::int as sw, coalesce(sum(x.sa), 0)::int as sl
            from public.event_groups g
            left join lateral (
              select y.gf, y.ga, y.sf, y.sa, y.w, sign(case when y.sf <> y.sa then y.sf - y.sa else y.gf - y.ga end) as res
                from (select v.gf, v.ga, coalesce(v.sf, 0) as sf, coalesce(v.sa, 0) as sa,
                             coalesce((sc->'perRound'->>lower(btrim(regexp_replace(v.label, '\s+', ' ', 'g'))))::int, 1) as w
                        from (select m.score_a as gf, m.score_b as ga, m.sets_a as sf, m.sets_b as sa,
                                     coalesce(nullif(m.ko_round, ''), nullif(r.name, ''), case when r.id is not null then 'Round ' || r.number end, '') as label
                                from public.event_matches m
                                left join public.event_rounds r on r.event_id = m.event_id and r.id = m.round_id
                               where m.event_id = eid and m.stage in ('GROUP', 'KNOCKOUT') and m.status = 'CONFIRMED' and m.group_a_id = g.id
                                 and m.score_a is not null and m.score_b is not null
                              union all
                              select m.score_b, m.score_a, m.sets_b, m.sets_a,
                                     coalesce(nullif(m.ko_round, ''), nullif(r.name, ''), case when r.id is not null then 'Round ' || r.number end, '')
                                from public.event_matches m
                                left join public.event_rounds r on r.event_id = m.event_id and r.id = m.round_id
                               where m.event_id = eid and m.stage in ('GROUP', 'KNOCKOUT') and m.status = 'CONFIRMED' and m.group_b_id = g.id
                                 and m.score_a is not null and m.score_b is not null) v) y
            ) x on true
           where g.event_id = eid
           group by g.id, g.name, g.sort, g.tie_order) s;
  update public.event_group_standings a set tie_flag = true
   where a.event_id = eid and exists (
     select 1 from public.event_group_standings b
       join public.event_groups gb on gb.event_id = b.event_id and gb.id = b.group_id
       join public.event_groups ga on ga.event_id = a.event_id and ga.id = a.group_id
      where b.event_id = eid and b.group_id <> a.group_id and b.points = a.points and b.won = a.won
        and b.sets_won - b.sets_lost = a.sets_won - a.sets_lost and b.diff = a.diff and b.games_lost = a.games_lost
        and a.played > 0 and (ga.tie_order is null or gb.tie_order is null or ga.tie_order = gb.tie_order));
end $$;

revoke all on function public.evg_recalc(text) from public, anon, authenticated;
