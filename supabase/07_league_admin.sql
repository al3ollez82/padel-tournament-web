-- =====================================================================================================
-- 07_league_admin.sql  (v26m, v26n)  Edit confirmations after the matches exist, assign replacements,
-- regenerate the Americano matches until the division ENDS, rebuild the rankings. Organizer only.
--
-- Run AFTER 01 .. 06 (needs the league tables, public.is_organizer(), public._is_service(),
-- public.current_player_id()). Safe to run more than once.
--
-- These functions do the same job as the app's actions `setLeagueAttendance` and
-- `regenerateLeagueMatches` (js/engine.js), directly in Postgres. They are for the Supabase SQL Editor,
-- scripts, and anything that talks to the database through PostgREST (`supabase.rpc(...)`). The website
-- keeps using the `api` Edge Function; both paths follow the same rules and give the same ranking.
-- Not done here (done by the app): in-app notifications to the players.
--
--   League day = one row of "leagueWeeks" (one division, one date). Entries = "leagueEntries" (the places of
--   the division, Yes / No, replacementId). Matches = "leagueMatches". Table = "leagueRankings".
--
--   public.league_week_lock(week_id)                         '' until the division ENDS (v26n; it used to be the start), else the reason
--   public.league_set_attendance(entry_id, confirmed, replacement_id, correction)   Yes/No + replacement, organizer only
--   public.league_regenerate_week(week_id, allow_short, seed)           draw the matches again (until the division ends, no results yet)
--   public.league_rebuild_ranking(week_id)                   rebuilds the day's table, played matches included (v26n)
--   public.league_rebuild_rankings(league_id, from_week)     rebuilds every generated day of a league in day order (v26n)
--   public.league_award_points(division_id, position)        the points table: Ladies 24..1, League A 48..25, League B 24..1 (v26n)
--   public.league_refresh_ranking(week_id)                   old name, now the same as league_rebuild_ranking
--   public.league_americano(players, seed)                   the Americano schedule used by the regeneration
-- =====================================================================================================

-- ---------------------------------------------------------------------------- permissions
-- Only organizers (and the SQL Editor / service role) pass. A player gets error 42501.
create or replace function public.league_assert_organizer() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_organizer() or public._is_service()) then
    raise exception 'Only the organizer can do this' using errcode = '42501';
  end if;
end $$;

-- Dubai wall clock (UTC+4, no daylight saving): the time every league day is played in
create or replace function public.league_now() returns timestamp
language sql stable as $$ select (now() at time zone 'Asia/Dubai') $$;

-- ---------------------------------------------------------------------------- the end-time rule (v26n)
-- '' = the day can still change: confirmations, replacements and regeneration stay open from the moment the day opens
-- until the DIVISION END TIME (day + division endTime, Dubai time). The start time no longer locks anything.
-- After the end (or when the day is FINISHED) everything is read-only. The same rule as  WHERE division_end_time > NOW().
create or replace function public.league_week_lock(p_week_id text) returns text
language plpgsql stable security definer set search_path = public as $$
declare w record; d record; v_end timestamp;
begin
  select * into w from public."leagueWeeks" where id = p_week_id;
  if not found then return 'League day not found.'; end if;
  if w.status = 'FINISHED' then return 'This league day is finished.'; end if;
  select * into d from public."leagueDivisions" where id = w."divisionId";
  v_end := (w.date || ' ' || coalesce(nullif(d."endTime", ''), '23:59'))::timestamp;
  if public.league_now() >= v_end then
    return 'This division ended at ' || ltrim(to_char(v_end, 'HH12:MI AM'), '0') || '.';
  end if;
  return '';
end $$;

-- ---------------------------------------------------------------------------- the points table (v26n)
-- Top points per division by league code, then minus 1 per place:
--   League A (and any other league)  Div 1 48..41   Div 2 40..33   Div 3 32..25
--   League B                         Div 1 24..17   Div 2 16..9    Div 3 8..1
--   Ladies Beginner League (LADIES)  Div 1 24..17   Div 2 16..9    Div 3 8..1
-- To change a table, change the arrays here (and LEAGUE_POINTS in js/engine.js), then run
--   select public.league_rebuild_rankings('<league id>', 1);
create or replace function public.league_points_top(p_league_code text, p_division_index integer) returns integer
language sql immutable as $$
  select (case upper(coalesce(p_league_code, ''))
            when 'B'      then array[24, 16, 8]
            when 'LADIES' then array[24, 16, 8]
            else               array[48, 40, 32] end)[least(greatest(p_division_index, 0), 2) + 1]
$$;

create or replace function public.league_award_points(p_division_id text, p_position integer) returns integer
language sql stable set search_path = public as $$
  select case when coalesce(p_position, 0) < 1 then 0
              else greatest(0, public.league_points_top(l.code, (select count(*)::int from public."leagueDivisions" x where x."leagueId" = d."leagueId" and x.number < d.number)) - (p_position - 1)) end
    from public."leagueDivisions" d join public.leagues l on l.id = d."leagueId" where d.id = p_division_id
$$;

create or replace function public.league_pname(p_id text) returns text
language sql stable set search_path = public as $$
  select btrim(coalesce("firstName", '') || ' ' || coalesce("lastName", '')) from public.players where id = p_id
$$;

-- ---------------------------------------------------------------------------- Americano schedule
-- Same method as the app: circle method for the partner pairs, rounds in random order, each round's pairs
-- matched with the opponents they have met least. Returns one row per match: round, seq, home[2], away[2].
create or replace function public.league_americano(p_players text[], p_seed double precision default null)
returns table (round int, seq int, home text[], away text[])
language plpgsql as $$
declare
  a text[]; m int; r int; i int; n int; k int; best int; bestcost int; cost int;
  rounds jsonb := '{}'::jsonb; prs jsonb; lft jsonb; p jsonb; q jsonb; opp jsonb := '{}'::jsonb;
  ms jsonb; mm record; ri int := 0; s int := 0; key text; u int; v int; rr record; x text; y text; tmp text;
begin
  if p_seed is not null then perform setseed(p_seed); end if;
  select array_agg(e order by random()) into a from unnest(p_players) e;
  if array_length(a, 1) % 2 = 1 then a := array_append(a, null); end if;
  m := array_length(a, 1);
  for r in 1 .. m - 1 loop
    prs := '[]'::jsonb;
    for i in 0 .. m / 2 - 1 loop
      x := a[i + 1]; y := a[m - i];
      if x is not null and y is not null then prs := prs || jsonb_build_array(jsonb_build_array(x, y)); end if;
    end loop;
    rounds := rounds || jsonb_build_object(r::text, prs);
    a := array[a[1]] || array[a[m]] || a[2:m - 1];                    -- take the last one, insert it after the first
  end loop;
  for rr in select (j.key)::int as rn from jsonb_each(rounds) j order by random() loop
    ri := ri + 1;
    select coalesce(jsonb_agg(e order by random()), '[]'::jsonb) into lft from jsonb_array_elements(rounds -> (rr.rn)::text) e;
    ms := '[]'::jsonb;
    while jsonb_array_length(lft) >= 2 loop
      p := lft -> 0; lft := lft - 0; best := 0; bestcost := 2147483647; n := jsonb_array_length(lft);
      for k in 0 .. n - 1 loop
        q := lft -> k; cost := 0;
        for u in 0 .. 1 loop for v in 0 .. 1 loop
          x := p ->> u; y := q ->> v;
          key := case when x < y then x || '|' || y else y || '|' || x end;
          cost := cost + coalesce((opp ->> key)::int, 0);
        end loop; end loop;
        if cost < bestcost then bestcost := cost; best := k; end if;
      end loop;
      q := lft -> best; lft := lft - best;
      for u in 0 .. 1 loop for v in 0 .. 1 loop
        x := p ->> u; y := q ->> v;
        key := case when x < y then x || '|' || y else y || '|' || x end;
        opp := jsonb_set(opp, array[key], to_jsonb(coalesce((opp ->> key)::int, 0) + 1));
      end loop; end loop;
      ms := ms || case when random() < 0.5 then jsonb_build_array(jsonb_build_array(p, q)) else jsonb_build_array(jsonb_build_array(q, p)) end;
    end loop;
    for mm in select e from jsonb_array_elements(ms) e order by random() loop
      round := ri; seq := s; s := s + 1;
      home := array[mm.e -> 0 ->> 0, mm.e -> 0 ->> 1]; away := array[mm.e -> 1 ->> 0, mm.e -> 1 ->> 1];
      return next;
    end loop;
  end loop;
end $$;

-- ---------------------------------------------------------------------------- the day's table (days without results)
-- Rebuilds the "leagueRankings" rows of one day exactly as the app does when nothing has been played:
-- one row per place (Yes / No, forId = who the replacement is for), one row per replacement (SUB or GUEST),
-- weekly order (players who are out first by drop-out time, then the others by name), standing after the day.
-- the rebuild itself (v26p: no role check here; callers check)
create or replace function public.league_rebuild_ranking_internal(p_week_id text) returns integer
language plpgsql security definer set search_path = public as $$
declare w record; l record; d record; subs text[]; n integer;
begin
  select * into w from public."leagueWeeks" where id = p_week_id;
  if not found then raise exception 'League day not found.'; end if;
  select * into l from public.leagues where id = w."leagueId";
  select * into d from public."leagueDivisions" where id = w."divisionId";
  -- sub players: the league's replacement pool, plus anybody who already has a SUB row on this day
  select coalesce(array_agg(distinct pid), '{}') into subs from (
    select "playerId" pid from public."leagueMembers" where "leagueId" = w."leagueId" and kind = 'REPLACEMENT'
    union select "playerId" from public."leagueRankings" where "weekId" = w.id and kind = 'SUB') z;

  -- 1. everybody who plays today (the player, or the replacement of a player who is out) with the stats of the PLAYED matches,
  --    ordered by the day's result: match points (win 3, tie 1), game difference, games won, name
  drop table if exists pg_temp._lr_parts;
  drop table if exists pg_temp._lr_rows;
  create temp table _lr_parts on commit drop as
  with pl as (select * from public."leagueMatches"
               where "weekId" = w.id and status = 'FINISHED' and "homeScore" is not null and "awayScore" is not null),
  sides as (select unnest("homePlayerIds") pid, "homeScore" mine, "awayScore" theirs from pl
            union all
            select unnest("awayPlayerIds"), "awayScore", "homeScore" from pl),
  st as (select pid, count(*)::int played, (count(*) filter (where mine > theirs))::int wins, (count(*) filter (where mine < theirs))::int losses,
                (count(*) filter (where mine = theirs))::int ties, sum(mine)::int gf, sum(theirs)::int ga
           from sides group by pid),
  en as (select x.id eid, x."playerId" place,
                case when x.confirmed = 'YES' then x."playerId" when x.confirmed = 'NO' and x."replacementId" <> '' then x."replacementId" else '' end part
           from public."leagueEntries" x where x."weekId" = w.id)
  select en.part pid, en.place, en.eid, (en.part = en.place) own,
         coalesce(st.played, 0) played, coalesce(st.wins, 0) wins, coalesce(st.losses, 0) losses, coalesce(st.ties, 0) ties,
         coalesce(st.gf, 0) gf, coalesce(st.ga, 0) ga, coalesce(st.wins, 0) * 3 + coalesce(st.ties, 0) pts,
         (case when exists (select 1 from pl)
               then row_number() over (order by (coalesce(st.wins, 0) * 3 + coalesce(st.ties, 0)) desc, (coalesce(st.gf, 0) - coalesce(st.ga, 0)) desc,
                                                coalesce(st.gf, 0) desc, public.league_pname(en.part) collate "C", en.eid)
               else 0 end)::int pos
    from en left join st on st.pid = en.part where en.part <> '';

  -- 2. one row per place of the division (grp 1 = played its own place, 2 = out, 3 = the rest) ...
  create temp table _lr_rows on commit drop as
  select 'lr_' || w.id || '_' || x."playerId" id, x."playerId" pid, x.confirmed conf,
         case when x.confirmed = 'YES' then x."playerId" when x.confirmed = 'NO' and x."replacementId" <> '' then x."replacementId" else '' end played_by,
         'MEMBER'::text kind, case when x.confirmed = 'NO' then x."replacementId" else '' end for_id, (x.confirmed = 'NO') is_out,
         case when x.confirmed = 'NO' then 2 when coalesce(p.pos, 0) > 0 then 1 else 3 end grp,
         case when x.confirmed = 'NO' then 0 else coalesce(p.pos, 0) end day_pos,
         case when x.confirmed = 'NO' then 0 else coalesce(p.played, 0) end played, case when x.confirmed = 'NO' then 0 else coalesce(p.wins, 0) end wins,
         case when x.confirmed = 'NO' then 0 else coalesce(p.losses, 0) end losses, case when x.confirmed = 'NO' then 0 else coalesce(p.ties, 0) end ties,
         case when x.confirmed = 'NO' then 0 else coalesce(p.gf, 0) end gf, case when x.confirmed = 'NO' then 0 else coalesce(p.ga, 0) end ga,
         case when x.confirmed = 'NO' then 0 else coalesce(p.pts, 0) end pts,
         case when x.confirmed = 'NO' then (case when x."replacementId" <> '' then coalesce((select q.pos from _lr_parts q where q.pid = x."replacementId"), 0) else 1000000 end) else 0 end worth,
         x."outAt" out_at, x."lastPosition" tie_a, x."playerId" tie_b, public.league_pname(x."playerId") nm,
         0 week_pos, 0 award_pos, 0 award_pts, 0 t_pts, 0 t_diff, 0 t_gf, 0 t_award, 0 standing
    from public."leagueEntries" x left join _lr_parts p on p.pid = x."playerId" and x.confirmed <> 'NO'
   where x."weekId" = w.id;
  -- ... a roster member without an entry (joined later) still gets a row, without points
  if w."weekNo" >= coalesce(l."movedWeek", 0) then
    insert into _lr_rows
    select 'lr_' || w.id || '_' || m."playerId", m."playerId", '', '', 'MEMBER', '', false, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, '', 0, m."playerId", public.league_pname(m."playerId"),
           0, 0, 0, 0, 0, 0, 0, 0
      from public."leagueMembers" m
     where m."divisionId" = d.id and m.kind = 'MEMBER' and not exists (select 1 from _lr_rows r where r.pid = m."playerId");
  end if;

  -- 3. the weekly table: players who played their own place by result, then the ones who are out (the one whose replacement
  --    finished lowest last), then anybody else by name
  update _lr_rows t set week_pos = z.rn from (
    select id, row_number() over (order by grp,
                                  case when grp = 1 then day_pos end,
                                  case when grp = 2 then worth end, case when grp = 2 then out_at end desc, case when grp = 2 then tie_a end desc, case when grp = 2 then tie_b end desc,
                                  (case when grp = 3 then nm end) collate "C", id) rn
      from _lr_rows) z where z.id = t.id;
  -- points follow the ADJUSTED weekly position (subs and guests taken out, the others move up, the absent at the bottom)
  update _lr_rows set award_pos = case when grp in (1, 2) and exists (select 1 from _lr_parts where pos > 0) then week_pos else 0 end;
  update _lr_rows set award_pts = public.league_award_points(d.id, award_pos);

  -- 4. the standing after this day: the earlier days of the whole league (any division) + today
  update _lr_rows t set t_pts = coalesce(pv.pts, 0) + t.pts, t_diff = coalesce(pv.diff, 0) + (t.gf - t.ga), t_gf = coalesce(pv.gf, 0) + t.gf, t_award = coalesce(pv.aw, 0) + t.award_pts
    from (select r."playerId" pid, sum(r.points)::int pts, sum(r."gamesFor" - r."gamesAgainst")::int diff, sum(r."gamesFor")::int gf, sum(r."awardPoints")::int aw
            from public."leagueRankings" r
           where r."leagueId" = w."leagueId" and r."weekNo" < w."weekNo" and (r.kind = 'MEMBER' or r.kind = '') group by r."playerId") pv
   where pv.pid = t.pid;
  update _lr_rows t set t_pts = t.pts, t_diff = t.gf - t.ga, t_gf = t.gf, t_award = t.award_pts
   where not exists (select 1 from public."leagueRankings" r where r."leagueId" = w."leagueId" and r."weekNo" < w."weekNo" and (r.kind = 'MEMBER' or r.kind = '') and r."playerId" = t.pid);
  update _lr_rows t set standing = z.rn from (
    select id, row_number() over (order by t_award desc, t_pts desc, t_diff desc, t_gf desc, nm collate "C", id) rn from _lr_rows) z where z.id = t.id;

  -- 5. store: the places of the division, then the rows of the players who replace somebody
  --    (a sub player scores in the Sub Ranking only; a player of the league from another division is a guest and gets 0 points)
  delete from public."leagueRankings" where "weekId" = w.id;
  insert into public."leagueRankings" (id, "leagueId", "divisionId", "weekId", "weekNo", "playerId", "playedBy", position, "weekPosition", played, wins, losses, ties, "gamesFor", "gamesAgainst",
                                       points, "totalPoints", "totalDiff", "totalGamesFor", kind, "forId", "out", "dayPosition", "awardPosition", "awardPoints", "totalAward")
  select id, w."leagueId", w."divisionId", w.id, w."weekNo", pid, played_by, standing, week_pos, played, wins, losses, ties, gf, ga,
         pts, t_pts, t_diff, t_gf, 'MEMBER', for_id, is_out, day_pos, award_pos, award_pts, t_award
    from _lr_rows;
  get diagnostics n = row_count;
  insert into public."leagueRankings" (id, "leagueId", "divisionId", "weekId", "weekNo", "playerId", "playedBy", position, "weekPosition", played, wins, losses, ties, "gamesFor", "gamesAgainst",
                                       points, kind, "forId", "dayPosition", "awardPosition", "awardPoints")
  select 'lr_' || w.id || '_' || q.pid || case when exists (select 1 from _lr_rows r where r.id = 'lr_' || w.id || '_' || q.pid) then '_r' else '' end,
         w."leagueId", w."divisionId", w.id, w."weekNo", q.pid, q.pid, 0, q.pos, q.played, q.wins, q.losses, q.ties, q.gf, q.ga, q.pts,
         case when q.pid = any (subs) then 'SUB' else 'GUEST' end, q.place, q.pos,
         case when q.pid = any (subs) then q.pos else 0 end,
         case when q.pid = any (subs) then public.league_award_points(d.id, q.pos) else 0 end
    from _lr_parts q where not q.own;
  return n;
end $$;

-- organizer entry point (v26p): the same rebuild, with the organizer check; the Div Organizer's Save Round calls the internal one
create or replace function public.league_rebuild_ranking(p_week_id text) returns integer
language plpgsql security definer set search_path = public as $$
begin
  perform public.league_assert_organizer();
  return public.league_rebuild_ranking_internal(p_week_id);
end $$;
revoke all on function public.league_rebuild_ranking_internal(text) from public, anon, authenticated;

-- Old name kept: the earlier version only handled days without results, this one handles every day.
create or replace function public.league_refresh_ranking(p_week_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.league_rebuild_ranking(p_week_id);
end $$;

-- Rebuilds every generated day of a league from a day onwards, in day order (a day's totals build on the days before it, in every
-- division). Run it after the points table changed, after a correction, or to repair a table.   Returns the number of days rebuilt.
--   select public.league_rebuild_rankings('<league id>', 1);
create or replace function public.league_rebuild_rankings(p_league_id text, p_from_week integer default 1) returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  perform public.league_assert_organizer();
  if not exists (select 1 from public.leagues where id = p_league_id) then raise exception 'League not found.'; end if;
  for r in select id from public."leagueWeeks"
            where "leagueId" = p_league_id and "weekNo" >= greatest(coalesce(p_from_week, 1), 1) and status in ('GENERATED', 'FINISHED')
            order by "weekNo", "divisionId" collate "C" loop
    perform public.league_rebuild_ranking(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------- confirmation + replacement
-- p_confirmed: 'YES' | 'NO' | '' | null (leave as is).   p_replacement_id: a player id | '' (clear) | null (leave as is).
-- Before the matches exist this is the same as the app. After they exist (status GENERATED) the organizer can still
-- change it until the division ENDS: the replacement takes over every match slot of the player.
drop function if exists public.league_set_attendance(text, text, text);
create or replace function public.league_set_attendance(p_entry_id text, p_confirmed text default null, p_replacement_id text default null, p_correction boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e record; w record; d record; l record; lock text; conf text; rep text; before_rep text;
  old_part text; new_part text; swapped int := 0; stale boolean := false; rp record; busy text; stamp text; corr boolean; moved boolean := false;
begin
  perform public.league_assert_organizer();
  select * into e from public."leagueEntries" where id = p_entry_id for update;
  if not found then raise exception 'Entry not found.'; end if;
  select * into w from public."leagueWeeks" where id = e."weekId" for update;
  select * into d from public."leagueDivisions" where id = e."divisionId";
  select * into l from public.leagues where id = e."leagueId";

  if w.status = 'SCHEDULED' then raise exception 'This league day is not open yet.'; end if;
  -- p_correction (organizer only, already checked): fix a confirmation AFTER the division ended / the day finished.
  -- It swaps the player in EVERY match of the day (played ones too, scores stay) and rebuilds the rankings from this day on.
  corr := coalesce(p_correction, false) and w.status in ('GENERATED', 'FINISHED');
  if w.status = 'FINISHED' and not corr then raise exception 'The matches for this day are already generated.'; end if;
  if w.status = 'GENERATED' and not corr then
    lock := public.league_week_lock(w.id);
    if lock <> '' then raise exception '% Confirmations can no longer be changed.', lock; end if;
  end if;

  old_part := case when e.confirmed = 'YES' then e."playerId" when e.confirmed = 'NO' and e."replacementId" <> '' then e."replacementId" else '' end;
  conf := case when p_confirmed is null then e.confirmed else upper(p_confirmed) end;
  if conf not in ('', 'YES', 'NO') then raise exception 'Choose Yes or No.'; end if;
  rep := case when p_replacement_id is null then e."replacementId" else p_replacement_id end;
  before_rep := e."replacementId";
  if p_confirmed is not null and conf = 'YES' then rep := '';
  elsif rep <> '' then conf := 'NO'; end if;
  if conf = 'YES' then rep := ''; end if;

  if rep <> '' then
    select * into rp from public.players where id = rep;
    if not found then raise exception 'Replacement not found.'; end if;
    if l.gender = 'FEMALE' and rp.gender is distinct from 'FEMALE' then raise exception 'Only female players can join the Ladies Beginners League.'; end if;
    if rep = e."playerId" then raise exception 'A player cannot replace themselves.'; end if;
    if exists (select 1 from public."leagueEntries" x where x."weekId" = w.id and x.id <> e.id
                  and ((x."playerId" = rep and x.confirmed <> 'NO') or x."replacementId" = rep)) then
      raise exception '% already plays in this division this day.', btrim(rp."firstName" || ' ' || rp."lastName");
    end if;
    select string_agg(dx.name, ', ') into busy
      from public."leagueEntries" x join public."leagueWeeks" wx on wx.id = x."weekId" join public."leagueDivisions" dx on dx.id = wx."divisionId"
     where wx.id <> w.id and wx.date = w.date and wx.status in ('OPEN', 'GENERATED')
       and ((x.confirmed = 'YES' and x."playerId" = rep) or (x.confirmed = 'NO' and x."replacementId" = rep))
       and split_part(dx."startTime", ':', 1)::int * 60 + split_part(dx."startTime", ':', 2)::int < split_part(d."endTime", ':', 1)::int * 60 + split_part(d."endTime", ':', 2)::int
       and split_part(d."startTime", ':', 1)::int * 60 + split_part(d."startTime", ':', 2)::int < split_part(dx."endTime", ':', 1)::int * 60 + split_part(dx."endTime", ':', 2)::int;
    if busy is not null then raise exception '% already plays another division at that time.', btrim(rp."firstName" || ' ' || rp."lastName"); end if;
    if exists (select 1 from public."leagueMembers" m where m."divisionId" = d.id and m.kind = 'MEMBER' and m."playerId" = rep) then
      raise exception '% belongs to this division, so cannot replace in it.', btrim(rp."firstName" || ' ' || rp."lastName");
    end if;
    conf := 'NO';
  end if;

  stamp := to_char(public.league_now(), 'YYYY-MM-DD"T"HH24:MI:SS');
  new_part := case when conf = 'YES' then e."playerId" when conf = 'NO' and rep <> '' then rep else '' end;
  update public."leagueEntries"
     set confirmed = conf, "replacementId" = rep,
         "outAt" = case when conf = 'NO' then case when e."outAt" = '' then stamp else e."outAt" end else '' end,
         "changedBy" = coalesce(public.current_player_id(), ''), "changedAt" = stamp
   where id = e.id;

  if w.status = 'GENERATED' or (w.status = 'FINISHED' and corr) then
    if old_part <> '' and new_part <> '' and old_part <> new_part then
      with u as (
        update public."leagueMatches"
           set "homePlayerIds" = array_replace("homePlayerIds", old_part, new_part),
               "awayPlayerIds" = array_replace("awayPlayerIds", old_part, new_part)
         where "weekId" = w.id and (corr or status not in ('LIVE', 'FINISHED'))
           and (old_part = any ("homePlayerIds") or old_part = any ("awayPlayerIds"))
        returning 1)
      select count(*) into swapped from u;
    end if;
    if corr then
      perform public.league_rebuild_rankings(w."leagueId", w."weekNo");
      moved := coalesce(l."movedWeek", 0) > w."weekNo";
    else
      perform public.league_rebuild_ranking(w.id);
    end if;
    select exists (
      select 1 from (select distinct unnest("homePlayerIds" || "awayPlayerIds") pid from public."leagueMatches" where "weekId" = w.id) mp
       where mp.pid not in (select case when confirmed = 'YES' then "playerId" when confirmed = 'NO' then "replacementId" end from public."leagueEntries" where "weekId" = w.id and (confirmed = 'YES' or (confirmed = 'NO' and "replacementId" <> '')))
    ) or exists (
      select 1 from public."leagueEntries" x where x."weekId" = w.id
         and (case when x.confirmed = 'YES' then x."playerId" when x.confirmed = 'NO' and x."replacementId" <> '' then x."replacementId" end) is not null
         and not exists (select 1 from public."leagueMatches" m where m."weekId" = w.id
                           and (case when x.confirmed = 'YES' then x."playerId" else x."replacementId" end) = any (m."homePlayerIds" || m."awayPlayerIds"))
    ) into stale;
  end if;
  return jsonb_build_object('swapped', swapped, 'matchesStale', stale, 'participant', new_part, 'corrected', corr, 'movementApplied', corr and moved);
end $$;

-- ---------------------------------------------------------------------------- regenerate the matches
-- Only while  division_end_time > now  (the lock above) and no match has a result yet. Deletes the day's matches, draws the Americano matches
-- again for the players who are in, keeps the courts of the day, spreads the times over the same window and
-- gives every player the same number of matches. A time slot never holds two rounds, so nobody plays twice at once.
-- Then the day's table is rebuilt. Live-score placeholders: the new matches have no score and NOT_STARTED.
create or replace function public.league_regenerate_week(p_week_id text, p_allow_short boolean default false, p_seed double precision default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w record; d record; l record; lock text; pending int; absent int; parts text[]; courts text[]; nc int; slots int := 0; slot_min int;
  start_min int; end_min int; f record; cnt int := 0; me text := coalesce(public.current_player_id(), '');
begin
  perform public.league_assert_organizer();
  select * into w from public."leagueWeeks" where id = p_week_id for update;
  if not found then raise exception 'League day not found.'; end if;
  if w.status in ('SCHEDULED', 'OPEN') then raise exception 'No matches exist yet for this day. Use Generate Americano Matches.'; end if;
  lock := public.league_week_lock(w.id);
  if lock <> '' then raise exception 'Regeneration only allowed before the division end time. %', lock; end if;
  if exists (select 1 from public."leagueMatches" where "weekId" = w.id and status in ('LIVE', 'FINISHED')) then
    raise exception 'Matches of this day already have results, so they cannot be drawn again. Use the replacement for the players still to play.';
  end if;
  select * into d from public."leagueDivisions" where id = w."divisionId";
  select * into l from public.leagues where id = w."leagueId";

  select count(*) filter (where confirmed = ''), count(*) filter (where confirmed = 'NO' and "replacementId" = '') into pending, absent
    from public."leagueEntries" where "weekId" = w.id;
  if pending > 0 then raise exception '% player(s) have not confirmed yet. Set Yes or No for everyone.', pending; end if;
  if absent > 0 and not p_allow_short then raise exception '% player(s) are out without a replacement. Pick replacements, or regenerate with fewer players.', absent; end if;
  select array_agg(distinct pid order by pid) into parts from (
    select case when confirmed = 'YES' then "playerId" else "replacementId" end pid from public."leagueEntries"
     where "weekId" = w.id and (confirmed = 'YES' or (confirmed = 'NO' and "replacementId" <> ''))) z;
  if parts is null or array_length(parts, 1) < 4 then raise exception 'At least 4 players are needed.'; end if;

  select coalesce(array_agg(c.id order by array_position(src, c.id)), '{}') into courts from public.courts c,
    lateral (select case when cardinality(w."courtIds") > 0 then w."courtIds" when cardinality(d."courtIds") > 0 then d."courtIds" else l."courtIds" end src) s
   where c.id = any (src);
  nc := greatest(coalesce(array_length(courts, 1), 0), 1);

  create temp table if not exists _fx (round int, seq int, home text[], away text[], slot int, court text) on commit drop;
  truncate _fx;
  insert into _fx (round, seq, home, away) select * from public.league_americano(parts, p_seed);
  if not exists (select 1 from _fx) then raise exception 'No matches could be generated.'; end if;
  -- slots: a round fills the courts, a larger round takes extra slots, a slot never mixes two rounds
  for f in select round r, count(*) c from _fx group by round order by round loop
    update _fx t set slot = slots + (z.j / nc), court = courts[(z.j % nc) + 1]
      from (select seq, row_number() over (order by seq) - 1 j from _fx where round = f.r) z where t.seq = z.seq;
    slots := slots + ceil(f.c::numeric / nc)::int;
  end loop;
  start_min := split_part(d."startTime", ':', 1)::int * 60 + split_part(d."startTime", ':', 2)::int;
  end_min := split_part(d."endTime", ':', 1)::int * 60 + split_part(d."endTime", ':', 2)::int;
  slot_min := greatest(5, (end_min - start_min) / slots);

  delete from public."leagueMatches" where "weekId" = w.id;
  insert into public."leagueMatches" (id, "leagueId", "divisionId", "weekId", "weekNo", round, slot, date, time, "courtId", "homePlayerIds", "awayPlayerIds", "homeScore", "awayScore", status)
  select 'lmt_' || substr(md5(random()::text || clock_timestamp()::text || seq::text), 1, 12), w."leagueId", w."divisionId", w.id, w."weekNo", round, seq, w.date,
         to_char(make_time((((start_min + slot_min * slot) % 1440) / 60), ((start_min + slot_min * slot) % 60), 0), 'HH24:MI'),
         coalesce(court, ''), home, away, null, null, 'NOT_STARTED'
    from _fx order by seq;
  get diagnostics cnt = row_count;
  update public."leagueWeeks" set status = 'GENERATED', "totalGames" = l."totalGames", "regeneratedAt" = to_char(public.league_now(), 'YYYY-MM-DD"T"HH24:MI:SS'), "regeneratedBy" = me where id = w.id;
  perform public.league_rebuild_ranking(w.id);
  return jsonb_build_object('count', cnt, 'players', array_length(parts, 1), 'courts', nc, 'slots', slots, 'slotMinutes', slot_min);
end $$;

-- ---------------------------------------------------------------------------- who may call what
-- Everybody signed in may CALL the functions, but each one starts with league_assert_organizer(), so a player's
-- call fails with 42501. The tables themselves stay read-only for players (04_rls.sql): there is no insert /
-- update / delete policy for non-organizers on the league tables.
revoke all on function public.league_set_attendance(text, text, text, boolean) from public, anon;
revoke all on function public.league_rebuild_ranking(text) from public, anon;
revoke all on function public.league_rebuild_rankings(text, integer) from public, anon;
revoke all on function public.league_regenerate_week(text, boolean, double precision) from public, anon;
revoke all on function public.league_refresh_ranking(text) from public, anon;
grant execute on function public.league_set_attendance(text, text, text, boolean) to authenticated;
grant execute on function public.league_rebuild_ranking(text) to authenticated;
grant execute on function public.league_rebuild_rankings(text, integer) to authenticated;
grant execute on function public.league_award_points(text, integer) to authenticated;
grant execute on function public.league_regenerate_week(text, boolean, double precision) to authenticated;
grant execute on function public.league_refresh_ranking(text) to authenticated;
grant execute on function public.league_week_lock(text) to authenticated;

-- ---------------------------------------------------------------------------- usage (SQL Editor)
--   select public.league_week_lock('<weekId>');                                  -- '' = still editable (until the division ENDS)
--   select public.league_set_attendance('le_<weekId>_<playerId>', 'NO', '<replacement player id>');
--   select public.league_set_attendance('le_<weekId>_<playerId>', 'YES');         -- bring the player back
--   select public.league_set_attendance('le_<weekId>_<playerId>', 'NO', '<replacement id>', true);   -- CORRECTION after the day ended / finished
--   select public.league_regenerate_week('<weekId>');                             -- all confirmed / replaced
--   select public.league_regenerate_week('<weekId>', true);                       -- allow fewer players
--   select public.league_rebuild_ranking('<weekId>');                             -- one day's table
--   select public.league_rebuild_rankings('<leagueId>', 1);                       -- the whole league from week 1 (after a points change)
--   -- preview without saving:
--   begin; select public.league_regenerate_week('<weekId>'); select * from "leagueMatches" where "weekId" = '<weekId>' order by slot; rollback;
--   -- from the website / scripts:  supabase.rpc('league_set_attendance', { p_entry_id, p_confirmed, p_replacement_id, p_correction })
