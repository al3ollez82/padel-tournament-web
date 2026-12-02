-- 33_ladies_28nov_group_c_anna.sql - ONE-OFF: "LADIES Tournament - 28th November - UAE National Day", Group C
--   "Mahnoor Abbasi & Fajr Shora"  ->  "Anna Khamelevskaia & Fajr Shora"
-- Run it in the Supabase SQL editor (as postgres). ONE transaction: if a name is missing or a check at the end fails, nothing changes.
-- Safe to run twice (a replacement that is already done is skipped). To rehearse, change the last line "commit;" to "rollback;".
--
-- HOW IT WORKS. A team is its id plus its two player ids. Fixtures, scores, group standings, the Overall Ranking, the qualification
-- draws (Main / Plate) and the knockout map all point at the TEAM ID, so the script keeps the team id and swaps Mahnoor for Anna inside it.
-- That keeps the team's place in the group and every match time, court, score, result and bracket link exactly as they are.
-- Where the app stores the players a second time it is updated too:
--   teams."playerIds"                          the team itself
--   groups."teamIds" / groups."playerIds"      Group C's lists (Anna's single entry, if she has one, is used up)
--   matches."homePlayerIds" / "awayPlayerIds"  every match of the team: group stage AND knockout / Main / Plate (only where the list is filled in)
--   "drawTeams"."playerIds"                    the team's entry in the Main / Plate draws and their seeding
--   group_rankings                             stored ranking rows of the group (only if there are some): recalculated in the same mode
-- Standings, the Overall Ranking and the draw seeding are calculated live by the app from these records, so they pick up the new name at once.
-- Mahnoor Abbasi stays registered and goes back to a single entry of this tournament (like "Replace team member" in the app).
-- Anna Khamelevskaia must be registered in the app.
--
-- ONE PLAYER, ONE TEAM. Fajr Shora stays in this team. If she is ALSO in another team of this tournament (for example the Group D
-- replacement of script 32 was run and put her in "Fajr Shora & Lauren Gonsalves"), the app would have her in two groups at once, so the
-- script stops with a clear message and changes nothing. Decide who plays where, or set allow_player_in_two_teams to true below.

begin;

-- ---------------------------------------------------------------- helpers (temporary: they disappear when the session ends)
create or replace function pg_temp.norm(p text) returns text language sql immutable as $$
  select lower(btrim(regexp_replace(coalesce(p, ''), '[\s.]+', ' ', 'g')))
$$;

create or replace function pg_temp.pid(p_name text) returns text language plpgsql as $$
declare ids text[]; seen text;
begin
  select array_agg(id) into ids from public.players where pg_temp.norm(coalesce("firstName", '') || ' ' || coalesce("lastName", '')) = pg_temp.norm(p_name);
  if ids is null then
    select string_agg(format('%s %s (id %s)', "firstName", "lastName", id), E'\n') into seen from public.players
     where pg_temp.norm("firstName") = pg_temp.norm(split_part(btrim(p_name), ' ', 1)) or pg_temp.norm("lastName") = pg_temp.norm(split_part(btrim(p_name), ' ', 1));
    raise exception E'No registered player named "%". Register the player first, or fix the name. Players with a similar first or last name:\n%', p_name, coalesce(seen, '(none)');
  end if;
  if array_length(ids, 1) > 1 then raise exception 'More than one registered player is named "%" (ids: %). Use the player id instead.', p_name, array_to_string(ids, ', '); end if;
  return ids[1];
end $$;

create or replace function pg_temp.names(p_ids text[]) returns text language sql stable as $$
  select coalesce(string_agg(coalesce(nullif(btrim(p."firstName" || ' ' || p."lastName"), ''), u.id), ' & ' order by u.ord), '')
    from unnest(p_ids) with ordinality u(id, ord) left join public.players p on p.id = u.id
$$;

-- replaces the players of the team (old names) in the given group of the tournament by the new names, keeping the team id
create or replace function pg_temp.replace_team(p_tid text, p_group text, p_old text[], p_new text[], p_keep_single boolean) returns void language plpgsql as $$
declare
  old_ids text[] := array(select pg_temp.pid(n) from unnest(p_old) n);
  new_ids text[] := array(select pg_temp.pid(n) from unnest(p_new) n);
  g public.groups%rowtype; tm public.teams%rowtype; n integer; removed text[]; pid text; mode text; had_rows boolean := false;
  mapped text[];
begin
  select * into g from public.groups x where x."tournamentId" = p_tid and upper(regexp_replace(btrim(x.name), '^group\s+', '', 'i')) = upper(btrim(p_group));
  if not found then raise exception 'Group % not found in this tournament.', p_group; end if;

  select * into tm from public.teams t where t.id = any (g."teamIds") and t."playerIds" @> old_ids and t."playerIds" <@ old_ids and cardinality(t."playerIds") = cardinality(old_ids);
  if not found then
    if exists (select 1 from public.teams t where t.id = any (g."teamIds") and t."playerIds" @> new_ids and t."playerIds" <@ new_ids) then
      raise notice 'Group %: "%" is already in place - skipped.', p_group, pg_temp.names(new_ids); return;
    end if;
    raise exception 'Group %: no team "%" found. Teams of the group: %', p_group, pg_temp.names(old_ids),
      (select coalesce(string_agg(pg_temp.names(t."playerIds"), ' | '), '(none)') from public.teams t where t.id = any (g."teamIds"));
  end if;
  removed := array(select x from unnest(old_ids) x where x <> all (new_ids));

  -- 1. the team: same id, new players
  update public.teams set "playerIds" = new_ids where id = tm.id;

  -- 2. the new players' single entries are used up (taken out of the groups and the team list)
  update public.groups set "teamIds" = array(select x from unnest("teamIds") x where x not in (select s.id from public.teams s where s."tournamentId" = p_tid and cardinality(s."playerIds") = 1 and s."playerIds"[1] = any (new_ids)))
   where "tournamentId" = p_tid;
  delete from public.teams s where s."tournamentId" = p_tid and cardinality(s."playerIds") = 1 and s."playerIds"[1] = any (new_ids);

  -- 3. the group's player list: old player -> new player at the same place, then make sure every new player is listed once
  select coalesce(array_agg(x order by ord), '{}') into mapped from (
    select distinct on (x) x, ord from (
      select coalesce(new_ids[array_position(old_ids, e.v)], e.v) x, e.ord from unnest(g."playerIds") with ordinality e(v, ord)
    ) m order by x, ord
  ) d;
  if cardinality(g."playerIds") > 0 then
    mapped := mapped || array(select x from unnest(new_ids) x where x <> all (mapped));
  end if;
  update public.groups set "playerIds" = mapped where id = g.id;

  -- 4. every match of the team (group stage and knockout): the players stored on the match
  update public.matches set "homePlayerIds" = new_ids where "tournamentId" = p_tid and "homeTeamId" = tm.id and cardinality("homePlayerIds") > 0;
  get diagnostics n = row_count;
  update public.matches set "awayPlayerIds" = new_ids where "tournamentId" = p_tid and "awayTeamId" = tm.id and cardinality("awayPlayerIds") > 0;
  raise notice 'Group %: % -> %  (team %, % match side(s) updated)', p_group, pg_temp.names(old_ids), pg_temp.names(new_ids), tm.id,
    n + (select count(*) from public.matches where "tournamentId" = p_tid and "awayTeamId" = tm.id and "awayPlayerIds" = new_ids);

  -- 5. draw / bracket entries of this pair
  update public."drawTeams" set "playerIds" = new_ids where "tournamentId" = p_tid and "playerIds" @> old_ids and "playerIds" <@ old_ids and cardinality("playerIds") = cardinality(old_ids);

  -- 6. the players that left go back to a single entry (like "Replace team member"), unless they play in another team of the tournament
  if p_keep_single then
    foreach pid in array removed loop
      if not exists (select 1 from public.teams s where s."tournamentId" = p_tid and pid = any (s."playerIds")) then
        insert into public.teams (id, "tournamentId", "playerIds", "enrolledOn") values ('tm_' || replace(gen_random_uuid()::text, '-', ''), p_tid, array[pid], tm."enrolledOn");
      end if;
    end loop;
  end if;

  -- 7. stored ranking rows of the group (if it has any): drop the players that left, recalculate in the same mode
  if to_regclass('public.group_rankings') is not null then
    select max(points_mode), count(*) > 0 into mode, had_rows from public.group_rankings where group_id = g.id;
    delete from public.group_rankings where group_id = g.id and player_id = any (removed);
    if had_rows then perform public.recalculate_group_ranking(g.id, coalesce(mode, 'GOALS')); end if;
  end if;
end $$;

-- ---------------------------------------------------------------- the replacement
do $$
declare
  t_name text := 'LADIES Tournament - 28th November - UAE National Day';
  keep_removed_as_single boolean := true;
  allow_player_in_two_teams boolean := false;
  tid text; ids text[]; seen text; gc text;
  mahnoor text := pg_temp.pid('Mahnoor Abbasi'); fajr text := pg_temp.pid('Fajr Shora'); anna text := pg_temp.pid('Anna Khamelevskaia');
  bad text;
begin
  select array_agg(id) into ids from public.tournaments where regexp_replace(lower(name), '[^a-z0-9]+', ' ', 'g') = regexp_replace(lower(t_name), '[^a-z0-9]+', ' ', 'g');
  if ids is null then
    select string_agg(format('%s | %s | id=%s', name, date, id), E'\n') into seen from public.tournaments where name ilike '%ladies%';
    raise exception E'Tournament "%" not found. Tournaments with "ladies" in the name:\n%', t_name, coalesce(seen, '(none)');
  end if;
  if array_length(ids, 1) > 1 then raise exception 'More than one tournament is named "%" (ids: %).', t_name, array_to_string(ids, ', '); end if;
  tid := ids[1];
  raise notice 'Tournament: % (id %)', t_name, tid;

  perform pg_temp.replace_team(tid, 'C', array['Mahnoor Abbasi', 'Fajr Shora'], array['Anna Khamelevskaia', 'Fajr Shora'], keep_removed_as_single);

  -- ------------------------------------------------------------ checks: any failure rolls everything back
  select g.id into gc from public.groups g where g."tournamentId" = tid and upper(regexp_replace(btrim(g.name), '^group\s+', '', 'i')) = 'C';
  if (select count(*) from public.teams t where t.id in (select unnest("teamIds") from public.groups where id = gc) and t."playerIds" @> array[anna, fajr] and cardinality(t."playerIds") = 2) <> 1 then
    raise exception 'CHECK FAILED: Group C must contain Anna Khamelevskaia & Fajr Shora exactly once.'; end if;
  select string_agg(pg_temp.names(array[x.p]) || ' (' || x.n || ' teams)', ', ') into bad from (
    select p, count(*) n from public.teams t, unnest(t."playerIds") p where t."tournamentId" = tid and cardinality(t."playerIds") >= 2 group by p having count(*) > 1) x;
  if bad is not null and not allow_player_in_two_teams then
    raise exception E'CHECK FAILED (nothing was changed): % would play in more than one team of this tournament.\nA player can only be in one team. Move her out of the other team first, or set allow_player_in_two_teams to true if that is really intended.', bad;
  end if;
  -- no reference to the old pair anywhere in the tournament: teams, draw entries, matches
  if exists (select 1 from public.teams t where t."tournamentId" = tid and t."playerIds" @> array[mahnoor, fajr] and cardinality(t."playerIds") >= 2) then raise exception 'CHECK FAILED: the pair Mahnoor Abbasi & Fajr Shora still exists as a team.'; end if;
  if exists (select 1 from public."drawTeams" d where d."tournamentId" = tid and d."playerIds" @> array[mahnoor, fajr]) then raise exception 'CHECK FAILED: the old pair is still in a draw entry.'; end if;
  if exists (select 1 from public.matches m where m."tournamentId" = tid and (m."homePlayerIds" @> array[mahnoor, fajr] or m."awayPlayerIds" @> array[mahnoor, fajr])) then raise exception 'CHECK FAILED: the old pair is still on a match.'; end if;
  -- Mahnoor is gone from Group C and from every match / draw entry of the tournament
  if exists (select 1 from public.groups where id = gc and ("playerIds" @> array[mahnoor] or exists (select 1 from public.teams t where t.id = any ("teamIds") and mahnoor = any (t."playerIds")))) then raise exception 'CHECK FAILED: Mahnoor Abbasi is still in Group C.'; end if;
  if exists (select 1 from public.matches m where m."tournamentId" = tid and (mahnoor = any (m."homePlayerIds") or mahnoor = any (m."awayPlayerIds"))) then raise exception 'CHECK FAILED: Mahnoor Abbasi is still on a match.'; end if;
  if exists (select 1 from public."drawTeams" d where d."tournamentId" = tid and mahnoor = any (d."playerIds")) then raise exception 'CHECK FAILED: Mahnoor Abbasi is still in a draw entry.'; end if;
  -- every match of the team shows the new players (group stage, Main draw, Plate draw)
  if exists (select 1 from public.matches m join public.teams t on t.id in (m."homeTeamId", m."awayTeamId") where m."tournamentId" = tid and t."playerIds" @> array[anna, fajr]
              and ((m."homeTeamId" = t.id and cardinality(m."homePlayerIds") > 0 and m."homePlayerIds" <> t."playerIds") or (m."awayTeamId" = t.id and cardinality(m."awayPlayerIds") > 0 and m."awayPlayerIds" <> t."playerIds"))) then
    raise exception 'CHECK FAILED: a match of the team still shows different players than the team.';
  end if;
  raise notice 'All checks passed.';
end $$;

-- ---------------------------------------------------------------- what the app will now show (read this before you commit)
select g.name as grp, pg_temp.names(t."playerIds") as team, t.id as team_id
  from public.groups g join public.teams t on t.id = any (g."teamIds")
 where g."tournamentId" = (select id from public.tournaments where regexp_replace(lower(name), '[^a-z0-9]+', ' ', 'g') = 'ladies tournament 28th november uae national day')
   and upper(regexp_replace(btrim(g.name), '^group\s+', '', 'i')) = 'C' order by team;

-- every match of the team: Group C fixtures, and any Main / Plate / qualification match it already has
select coalesce(nullif(m.stage, ''), '-') as stage, m.draw, m.round, m.time, pg_temp.names(th."playerIds") as home, m."homeScore" as hs, m."awayScore" as "as", pg_temp.names(ta."playerIds") as away, m.status
  from public.matches m left join public.teams th on th.id = m."homeTeamId" left join public.teams ta on ta.id = m."awayTeamId"
 where m."tournamentId" = (select id from public.tournaments where regexp_replace(lower(name), '[^a-z0-9]+', ' ', 'g') = 'ladies tournament 28th november uae national day')
   and (th."playerIds" @> array[pg_temp.pid('Anna Khamelevskaia')] or ta."playerIds" @> array[pg_temp.pid('Anna Khamelevskaia')])
 order by m.stage, m.round, m.slot;

commit;   -- change to "rollback;" to rehearse without saving
