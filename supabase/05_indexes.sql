-- =====================================================================================================
-- 05_indexes.sql  -  indexes.   Run after 01. Safe to re-run.
-- Primary keys and unique constraints (id, authId, draws(tournamentId,kind)) are already indexed.
-- Postgres does NOT index foreign-key columns automatically, so each "tournamentId" gets one.
-- =====================================================================================================

-- tournamentId: every screen loads "everything of one tournament"
create index if not exists teams_tournament_idx   on public.teams   ("tournamentId");
create index if not exists groups_tournament_idx  on public.groups  ("tournamentId");
create index if not exists matches_tournament_idx on public.matches ("tournamentId", stage, draw, round, slot);
create index if not exists media_tournament_idx   on public.media   ("tournamentId");
create index if not exists drawteams_draw_idx     on public."drawTeams" ("drawId");
create index if not exists drawteams_tournament_idx on public."drawTeams" ("tournamentId");

-- groupId: "matches of a group"
create index if not exists matches_group_idx      on public.matches ("groupId") where "groupId" <> '';

-- team ids on a match (standings, "my matches"), next-round link used when a winner advances
create index if not exists matches_home_team_idx  on public.matches ("homeTeamId") where "homeTeamId" <> '';
create index if not exists matches_away_team_idx  on public.matches ("awayTeamId") where "awayTeamId" <> '';
create index if not exists matches_next_idx       on public.matches ("nextMatchId") where "nextMatchId" <> '';
create index if not exists matches_court_date_idx on public.matches ("courtId", date, time);
create index if not exists matches_live_idx       on public.matches ("tournamentId") where status = 'LIVE';

-- array columns (playerIds, teamIds): GIN makes  "playerIds" @> ARRAY['p3']  and  = ANY(...)  lookups fast
create index if not exists teams_players_gin        on public.teams   using gin ("playerIds");
create index if not exists groups_players_gin       on public.groups  using gin ("playerIds");
create index if not exists groups_teams_gin         on public.groups  using gin ("teamIds");
create index if not exists matches_home_players_gin on public.matches using gin ("homePlayerIds");
create index if not exists matches_away_players_gin on public.matches using gin ("awayPlayerIds");
create index if not exists drawteams_players_gin    on public."drawTeams" using gin ("playerIds");

-- matchId on alerts, plus the two lookups the inbox does
create index if not exists alerts_match_idx       on public.alerts ("matchId") where "matchId" <> '';
create index if not exists alerts_tournament_idx  on public.alerts ("tournamentId") where "tournamentId" <> '';
create index if not exists alerts_inbox_idx       on public.alerts (audience, "userId", at desc);
create index if not exists alerts_unread_idx      on public.alerts ("userId") where not "isRead";

-- tournaments / players
create index if not exists tournaments_active_idx on public.tournaments (status, "isActive", date);
create unique index if not exists players_username_uniq on public.players (lower(username));
create index if not exists players_name_idx       on public.players (lower("firstName"), lower("lastName"));
create index if not exists players_role_idx       on public.players (role) where role <> 'player';

-- v11: tournaments of a league
create index if not exists tournaments_league_idx on public.tournaments ("leagueId") where "leagueId" <> '';

-- v12: league module
create index if not exists leaguedivisions_league_idx on public."leagueDivisions" ("leagueId", number);
create index if not exists leaguemembers_division_idx on public."leagueMembers" ("divisionId");
create index if not exists leaguemembers_player_idx   on public."leagueMembers" ("playerId");
create index if not exists leagueweeks_division_idx   on public."leagueWeeks" ("divisionId", "weekNo");
create index if not exists playermatches_date_idx on public."playerMatches" (date, time);
create index if not exists waitinglist_tournament_idx on public."waitingList" ("tournamentId", seq);
create index if not exists leagueentries_week_idx     on public."leagueEntries" ("weekId");
create index if not exists leaguematches_week_idx     on public."leagueMatches" ("weekId", slot);
create index if not exists leaguerankings_week_idx    on public."leagueRankings" ("weekId", position);
create index if not exists leaguerankings_player_idx  on public."leagueRankings" ("playerId");
