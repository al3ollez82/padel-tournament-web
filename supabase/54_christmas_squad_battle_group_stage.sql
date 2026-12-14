-- 54_christmas_squad_battle_group_stage.sql - ONE-OFF. Run it once in the Supabase SQL editor (Dashboard -> SQL Editor -> New query -> paste -> Run).
-- Changes the format of the tournament "Men's Christmas Squad Battle" from Mini Tournament (type MINI) to Group Stage (type GROUP_STAGE),
-- so the organizer can then set up the groups, schedule and draws in the app.
--
-- What it KEEPS (never touched): the tournament row itself (name, date, location, fee, capacity, category, picture, WhatsApp link, theme,
-- active flag, enrollment type TEAM), every registered team and its players, the waiting list, gallery media and alerts.
-- What it REMOVES: only what the Mini Tournament format built by itself when the tournament was created: its empty knockout bracket
-- (the MAIN draw and its bracket matches). A Group Stage tournament builds its own bracket later from the group results, and the app
-- refuses to change the format while those bracket matches exist.
-- What it RESETS on the tournament: type -> GROUP_STAGE, stage -> REGISTRATION, and the bracket settings that belonged to the Mini bracket
-- (bracket confirmed / bracket map / knockout recorders / knockout size / pool config) -> empty.
--
-- Safety checks (it stops and changes nothing if any fails):
--   * exactly one tournament has this name (or set t_id below to pick one by id),
--   * it is not closed or cancelled,
--   * no bracket match has a score, is live or was really played (a "bye", one team that went through on its own, is fine),
--   * it has no groups yet,
--   * after the change the number of teams, team players and waiting list entries is exactly what it was before.
-- Safe to run twice: when the tournament is already Group Stage it says so and changes nothing.
-- One transaction. To rehearse without saving, change the last line "commit;" to "rollback;".
begin;

do $$
declare
  t_name text := 'Men''s Christmas Squad Battle';   -- the tournament's name (case and a curly apostrophe do not matter)
  t_id   text := '';                                -- <- optional: the tournament id, if two tournaments share the name
  norm   text := lower(btrim(replace(t_name, '’', '''')));
  ids text[]; tid text; t record; seen text; bad integer;
  teams_before integer; players_before integer; waiting_before integer;
  teams_after integer;  players_after integer;  waiting_after integer;
  n_matches integer; n_draws integer;
begin
  select array_agg(id) into ids from public.tournaments
   where (t_id <> '' and id = t_id) or (t_id = '' and lower(btrim(replace(name, '’', ''''))) = norm);
  if ids is null then
    raise exception 'No tournament is called "%". Check the name in the app (Organizer -> Tournaments) and put it in t_name.', t_name;
  end if;
  if array_length(ids, 1) > 1 then
    select string_agg(format('%s | %s | type %s | id=%s', name, date, type, id), E'\n') into seen from public.tournaments where id = any (ids);
    raise exception E'More than one tournament has this name. Put the right id in t_id and run again:\n%', seen;
  end if;
  tid := ids[1];
  select * into t from public.tournaments where id = tid for update;
  raise notice 'Tournament: % (id %), date %, type %, stage %', t.name, t.id, t.date, t.type, t.stage;

  if t.type = 'GROUP_STAGE' then
    raise notice 'It is already a Group Stage tournament. Nothing to change.';
    return;
  end if;
  if t.type <> 'MINI' then
    raise exception 'This tournament is "%", not a Mini Tournament, so the script leaves it alone.', t.type;
  end if;
  if t.status <> 'active' or t.stage = 'FINISHED' then
    raise exception 'This tournament is closed or cancelled (status %, stage %), so it is read-only.', t.status, t.stage;
  end if;

  select count(*) into bad from public.matches m
   where m."tournamentId" = tid
     and (m."homeScore" is not null or m."awayScore" is not null or m.status = 'LIVE'
          or (m.status = 'FINISHED' and (m."homeTeamId" = '') = (m."awayTeamId" = '')));   -- finished with two teams (or none): a real result
  if bad > 0 then
    raise exception '% bracket match(es) already have a score, are live or were played. The format cannot change now. Clear those results in the app first.', bad;
  end if;
  if exists (select 1 from public.groups where "tournamentId" = tid) then
    raise exception 'This tournament already has groups, which a Mini Tournament never has. Stopping so nothing is lost; ask for help.';
  end if;

  -- what must survive
  select count(*), coalesce(sum(cardinality("playerIds")), 0) into teams_before, players_before from public.teams where "tournamentId" = tid;
  select count(*) into waiting_before from public."waitingList" where "tournamentId" = tid;
  raise notice 'Before: % team(s) with % player place(s), % on the waiting list', teams_before, players_before, waiting_before;

  -- remove the empty Mini bracket (drawTeams go with the draw by cascade; a Mini draw has none)
  delete from public.matches where "tournamentId" = tid;
  get diagnostics n_matches = row_count;
  delete from public.draws where "tournamentId" = tid;
  get diagnostics n_draws = row_count;

  update public.tournaments set
    type = 'GROUP_STAGE',
    stage = 'REGISTRATION',
    "bracketConfirmed" = '',
    "bracketMap" = '',
    "koRecorders" = '',
    "knockoutSize" = '',
    "poolConfig" = ''
   where id = tid;

  select count(*), coalesce(sum(cardinality("playerIds")), 0) into teams_after, players_after from public.teams where "tournamentId" = tid;
  select count(*) into waiting_after from public."waitingList" where "tournamentId" = tid;
  if teams_after <> teams_before or players_after <> players_before or waiting_after <> waiting_before then
    raise exception 'Safety check failed: teams/players/waiting list changed (% / % / % -> % / % / %). Nothing was saved.',
      teams_before, players_before, waiting_before, teams_after, players_after, waiting_after;
  end if;
  raise notice 'Done: removed % empty bracket match(es) and % draw(s). Kept % team(s), % player place(s), % on the waiting list.',
    n_matches, n_draws, teams_after, players_after, waiting_after;
end $$;

-- check the result
select t.name, t.type, t.stage, t."enrollmentType", t.capacity, t."drawOption",
       (select count(*) from public.teams tm where tm."tournamentId" = t.id) as teams,
       (select count(*) from public.matches m where m."tournamentId" = t.id) as matches,
       (select count(*) from public.draws d where d."tournamentId" = t.id) as draws
  from public.tournaments t
 where lower(btrim(replace(t.name, '’', ''''))) = 'men''s christmas squad battle';

commit;   -- change to "rollback;" to rehearse without saving
