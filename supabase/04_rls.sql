-- =====================================================================================================
-- 04_rls.sql  -  Row Level Security + table privileges.   Run after 03_functions.sql.  Safe to re-run.
--
-- Two layers protect the data:
--   1. GRANTs decide which COLUMNS a browser role may touch (RLS cannot hide columns).
--   2. POLICIES decide which ROWS.
-- The anon key is public by design (it ships in the browser). These two layers are the only security.
--
-- Roles:  anon = not signed in | authenticated = signed in (player / organizer / admin, see players.role)
-- service_role (server-side only, e.g. Edge Functions) bypasses RLS and is never put in the browser.
-- =====================================================================================================

-- 0. Start from zero: Supabase grants everything to anon/authenticated on new tables by default.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

alter table public.players     enable row level security;
alter table public.tournaments enable row level security;
alter table public.teams       enable row level security;
alter table public.groups      enable row level security;
alter table public.matches     enable row level security;
alter table public.courts      enable row level security;
alter table public.leagues      enable row level security;
alter table public."leagueDivisions" enable row level security;
alter table public."leagueMembers"   enable row level security;
alter table public."leagueWeeks"     enable row level security;
alter table public."leagueEntries"   enable row level security;
alter table public."waitingList"     enable row level security;
alter table public."playerMatches"  enable row level security;
alter table public."leagueMatches"   enable row level security;
alter table public."leagueRankings"  enable row level security;
alter table public.media       enable row level security;
alter table public.alerts      enable row level security;
alter table public.draws       enable row level security;
alter table public."drawTeams" enable row level security;

-- 1. GRANTS ---------------------------------------------------------------------------------------
-- Public (not signed in): read the competition, nothing else.
grant select on public.tournaments, public.groups, public.matches, public.courts,
                public.teams, public.draws, public."drawTeams", public.media to anon, authenticated;
grant select on public.pairs to anon, authenticated;

-- Players: everybody signed in sees names, level, side, photo, ranking. NEVER phone, email, address, passwordHash, salt, authId.
-- (Own profile: get_my_profile(); organizers: players_with_contact().)
grant select (id, username, "firstName", "lastName", gender, level, "joinedOn", role, "preferredSide", "preferredTheme", "photoUrl", ranking, is_jvt_resident, allow_players_create_match)
  on public.players to authenticated;
-- A player edits these columns of their own row. role/username/passwordHash/salt/authId are NOT in the list.
-- (ranking is NOT here: only organizers change it, through the api Edge Function.)
grant update ("firstName", "lastName", gender, level, phone, email, address, "preferredSide", "preferredTheme", "photoUrl") on public.players to authenticated;
grant insert (id, username, "firstName", "lastName", gender, level, phone, email, address, "joinedOn", "preferredSide", "photoUrl", ranking) on public.players to authenticated;  -- admin only (policy)
grant delete on public.players to authenticated;                                                                                                                -- admin only (policy)

grant insert, delete on public.tournaments to authenticated;
grant update ("name", level, date, location, "fixedPairs", capacity, "isActive", fees, stage, type, "scoringMode", "scoringTarget",
              "drawOption", "imageUrl", status, "closedAt", "whatsappGroupLink", category, "leagueId", "waitingList") on public.tournaments to authenticated;

-- v12: league data is private. Only organizers read the tables directly; a player reads their own league through the api
-- Edge Function, which applies the visibility rules (members: their league; replacements: their own league day). Writes
-- happen only in the api (service role), so players get no insert/update/delete here.
grant select on public."waitingList" to anon, authenticated;
grant select on public."playerMatches" to authenticated;
grant select on public.leagues, public."leagueDivisions", public."leagueMembers", public."leagueWeeks",
                public."leagueEntries", public."leagueMatches", public."leagueRankings" to authenticated;

grant insert, update, delete on public.teams to authenticated;
grant insert, update, delete on public.groups, public.courts, public.media, public.draws, public."drawTeams" to authenticated;

-- Matches: organizers schedule freely, but SCORES AND STATUS can only change through save_match_result().
grant insert, delete on public.matches to authenticated;
grant update (stage, "groupId", slot, "homeTeamId", "awayTeamId", date, time, "courtId", round, "homePlayerIds", "awayPlayerIds",
              draw, "nextMatchId", "nextSide") on public.matches to authenticated;

grant select on public.alerts to authenticated;
grant insert, delete on public.alerts to authenticated;                 -- organizers (policy)
grant update ("isRead") on public.alerts to authenticated;              -- only the read flag

-- 2. POLICIES -------------------------------------------------------------------------------------
-- Re-runnable: drop every policy we own first.
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- ---- players ----
create policy players_read      on public.players for select to authenticated using (true);
create policy players_update    on public.players for update to authenticated
  using (id = public.current_player_id() or public.is_admin())
  with check (id = public.current_player_id() or public.is_admin());
create policy players_insert    on public.players for insert to authenticated with check (public.is_admin());
create policy players_delete    on public.players for delete to authenticated using (public.is_admin());

-- ---- tournaments: public read; organizers write; closed = read-only (admin may still fix things) ----
create policy tournaments_read   on public.tournaments for select to anon, authenticated using (true);
create policy tournaments_insert on public.tournaments for insert to authenticated with check (public.is_organizer());
create policy tournaments_update on public.tournaments for update to authenticated
  using (public.is_organizer() and public.tournament_is_editable(id))
  with check (public.is_organizer());
create policy tournaments_delete on public.tournaments for delete to authenticated
  using (public.is_organizer() and public.tournament_is_editable(id));

-- ---- teams: public read; a player enters/leaves THEIR OWN team during registration; organizers manage all ----
create policy teams_read   on public.teams for select to anon, authenticated using (true);
create policy teams_insert on public.teams for insert to authenticated
  with check (public.is_organizer() or (public.current_player_id() = any ("playerIds") and public.tournament_accepts_entries("tournamentId")));
create policy teams_update on public.teams for update to authenticated
  using (
    (public.is_organizer() and public.tournament_is_editable("tournamentId"))
    or (public.tournament_accepts_entries("tournamentId") and (public.current_player_id() = any ("playerIds") or cardinality("playerIds") < 2))
  )
  with check (public.is_organizer() or public.current_player_id() = any ("playerIds"));
create policy teams_delete on public.teams for delete to authenticated
  using (
    (public.is_organizer() and public.tournament_is_editable("tournamentId"))
    or (public.current_player_id() = any ("playerIds") and public.tournament_accepts_entries("tournamentId"))
  );

-- ---- groups / matches / courts: public read, organizers write ----
create policy groups_read   on public.groups  for select to anon, authenticated using (true);
create policy groups_write  on public.groups  for all    to authenticated
  using (public.is_organizer() and public.tournament_is_editable("tournamentId"))
  with check (public.is_organizer() and public.tournament_is_editable("tournamentId"));

create policy matches_read  on public.matches for select to anon, authenticated using (true);
create policy matches_write on public.matches for all    to authenticated
  using (public.is_organizer() and public.tournament_is_editable("tournamentId"))
  with check (public.is_organizer() and public.tournament_is_editable("tournamentId"));

create policy leagues_read   on public.leagues           for select to authenticated using (public.is_organizer());
create policy ldivisions_read on public."leagueDivisions" for select to authenticated using (public.is_organizer());
create policy lmembers_read  on public."leagueMembers"   for select to authenticated using (public.is_organizer());
create policy lweeks_read    on public."leagueWeeks"     for select to authenticated using (public.is_organizer());
create policy lentries_read  on public."leagueEntries"   for select to authenticated using (public.is_organizer());
create policy lmatches_read  on public."leagueMatches"   for select to authenticated using (public.is_organizer());
create policy lrankings_read on public."leagueRankings"  for select to authenticated using (public.is_organizer());
-- v13: the waiting list is public like the enrolled players; it is written only by the api (service role)
create policy waitinglist_read on public."waitingList" for select to anon, authenticated using (true);
create policy playermatches_read on public."playerMatches" for select to authenticated using (true);      -- matches are public to every signed-in player; all writes go through the api
create policy courts_read   on public.courts  for select to anon, authenticated using (true);
create policy courts_write  on public.courts  for all    to authenticated using (public.is_organizer()) with check (public.is_organizer());

-- ---- media, draws, drawTeams: public read, organizers write ----
create policy media_read    on public.media   for select to anon, authenticated using (true);
create policy media_write   on public.media   for all    to authenticated
  using (public.is_organizer() and public.tournament_is_editable("tournamentId"))
  with check (public.is_organizer() and public.tournament_is_editable("tournamentId"));

create policy draws_read    on public.draws   for select to anon, authenticated using (true);
create policy draws_write   on public.draws   for all    to authenticated
  using (public.is_organizer() and public.tournament_is_editable("tournamentId"))
  with check (public.is_organizer() and public.tournament_is_editable("tournamentId"));

create policy drawteams_read  on public."drawTeams" for select to anon, authenticated using (true);
create policy drawteams_write on public."drawTeams" for all    to authenticated
  using (public.is_organizer() and public.tournament_is_editable("tournamentId"))
  with check (public.is_organizer() and public.tournament_is_editable("tournamentId"));

-- ---- alerts: a player sees their own + broadcasts; ADMIN alerts are for organizers only ----
create policy alerts_read on public.alerts for select to authenticated using (
  (audience = 'PLAYER' and ("userId" = public.current_player_id() or "userId" = ''))
  or (audience = 'ADMIN' and public.is_organizer())
);
create policy alerts_mark_read on public.alerts for update to authenticated
  using ((audience = 'PLAYER' and ("userId" = public.current_player_id() or "userId" = '')) or (audience = 'ADMIN' and public.is_organizer()))
  with check ((audience = 'PLAYER' and ("userId" = public.current_player_id() or "userId" = '')) or (audience = 'ADMIN' and public.is_organizer()));
create policy alerts_insert on public.alerts for insert to authenticated with check (public.is_organizer());
create policy alerts_delete on public.alerts for delete to authenticated using (public.is_organizer());
