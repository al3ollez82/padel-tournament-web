-- =====================================================================================================
-- 08_ladies_div3_week1_fix.sql  (v26n)  ONE-OFF: Ladies Beginners League, Div 3, Week 1
--   Amira Ramadan  -> confirmation No, replacement Rima Katkhada
--   In every Week 1 Div 3 match Amira is replaced by Rima (same slot, same partner, same opponents, same scores)
--   Amira is placed last in Div 3 for Week 1, Rima (from another division of the same league) gets 0 points
--   The weekly and the overall ranking of the whole league are rebuilt with the Ladies points table 24..1
--
-- Run AFTER 07_league_admin.sql (needs league_rebuild_rankings), in the Supabase SQL Editor. Safe to run twice
-- (the second run finds the work already done and changes nothing). All or nothing: any problem aborts and rolls back.
-- Change the five constants if your names differ.
-- =====================================================================================================
do $$
declare
  c_league   constant text    := 'Ladies Beginners League';
  c_division constant integer := 3;                      -- Ladies Div 3 (division number inside the league)
  c_week     constant integer := 1;
  c_out      constant text    := 'Amira Ramadan';
  c_in       constant text    := 'Rima Katkhada';
  v_league text; v_div text; v_week text; v_entry text; v_out text; v_in text; v_n integer; v_days integer; v_stamp text;
begin
  select id into v_league from public.leagues where name = c_league;
  if v_league is null then raise exception 'League "%" not found.', c_league; end if;
  select id into v_div from public."leagueDivisions" where "leagueId" = v_league and number = c_division;
  if v_div is null then raise exception 'Division % not found in %.', c_division, c_league; end if;
  select id into v_week from public."leagueWeeks" where "leagueId" = v_league and "divisionId" = v_div and "weekNo" = c_week;
  if v_week is null then raise exception 'Week % of that division not found.', c_week; end if;

  -- the two players, by name (must be exactly one each)
  select count(*), min(id) into v_n, v_out from public.players where lower(btrim("firstName" || ' ' || "lastName")) = lower(c_out);
  if v_n <> 1 then raise exception '% player(s) are called "%" (need exactly one).', v_n, c_out; end if;
  select count(*), min(id) into v_n, v_in  from public.players where lower(btrim("firstName" || ' ' || "lastName")) = lower(c_in);
  if v_n <> 1 then raise exception '% player(s) are called "%" (need exactly one).', v_n, c_in; end if;
  if not exists (select 1 from public."leagueMembers" where "leagueId" = v_league and "playerId" = v_in and kind in ('MEMBER', 'REPLACEMENT')) then
    raise exception '% is not a player of %.', c_in, c_league;
  end if;
  if exists (select 1 from public."leagueEntries" where "weekId" = v_week and ("playerId" = v_in and confirmed <> 'NO' or "replacementId" = v_in and "playerId" <> v_out)) then
    raise exception '% already plays in this division this week.', c_in;
  end if;
  select id into v_entry from public."leagueEntries" where "weekId" = v_week and "playerId" = v_out;
  if v_entry is null then raise exception '% has no place in Div % Week %.', c_out, c_division, c_week; end if;

  v_stamp := to_char((now() at time zone 'Asia/Dubai'), 'YYYY-MM-DD"T"HH24:MI:SS');

  -- 1. SQL update for the confirmation  +  2. SQL update for the replacement assignment
  update public."leagueEntries"
     set confirmed = 'NO', "replacementId" = v_in,
         "outAt" = case when "outAt" = '' then v_stamp else "outAt" end,
         "changedBy" = 'sql-26n', "changedAt" = v_stamp
   where id = v_entry;

  -- 3. SQL update to replace the player in the matches: every Week 1 Div 3 match, played or not, scores untouched
  update public."leagueMatches"
     set "homePlayerIds" = array_replace("homePlayerIds", v_out, v_in),
         "awayPlayerIds" = array_replace("awayPlayerIds", v_out, v_in)
   where "weekId" = v_week and (v_out = any ("homePlayerIds") or v_out = any ("awayPlayerIds"));
  get diagnostics v_n = row_count;

  -- 4. weekly + overall ranking of the whole league, in day order, with the points table of league_award_points()
  v_days := public.league_rebuild_rankings(v_league, 1);
  raise notice 'Done: % match(es) now list % instead of %; % league day(s) rebuilt.', v_n, c_in, c_out, v_days;
end $$;

-- Check (read only): Week 1, Div 3 table after the fix. Amira must be 8th with 1 point, Rima has kind GUEST and 0 points.
-- select r."weekPosition", public.league_pname(r."playerId") as player, r.kind, r."out", r.points as match_points, r."awardPoints", r."totalAward", r.position
--   from "leagueRankings" r join "leagueWeeks" w on w.id = r."weekId" join "leagueDivisions" d on d.id = w."divisionId"
--  where w."weekNo" = 1 and d.number = 3 and d."leagueId" = (select id from leagues where name = 'Ladies Beginners League')
--  order by r.kind, r."weekPosition";
