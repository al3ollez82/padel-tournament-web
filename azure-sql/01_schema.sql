-- =====================================================================================================
-- azure-sql/01_schema.sql  -  JVT Padel Community on Azure SQL (UAE North). Idempotent: safe to run twice.
-- Generated from the Postgres schema in supabase/01_schema.sql (v26l). Conventions:
--   * snake_case columns; every Postgres text[] column is a child table with a 0-based [pos] that keeps array order
--   * id columns use a binary collation (exact match, like Postgres); '' still means "none" on soft references
--   * cascades follow ONE chain only (SQL Server rejects multiple cascade paths); league_id / tournament_id on
--     grandchildren are indexed columns without a foreign key
-- =====================================================================================================
SET NOCOUNT ON;
GO
IF OBJECT_ID(N'dbo.players', N'U') IS NULL
CREATE TABLE dbo.players (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [username] NVARCHAR(100) NOT NULL DEFAULT '',
  [first_name] NVARCHAR(200) NOT NULL DEFAULT '',
  [last_name] NVARCHAR(200) NOT NULL DEFAULT '',
  [gender] NVARCHAR(20) NOT NULL DEFAULT '',
  [level] NVARCHAR(20) NOT NULL DEFAULT '',
  [phone] NVARCHAR(40) NOT NULL DEFAULT '',
  [address] NVARCHAR(300) NOT NULL DEFAULT '',
  [joined_on] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([joined_on] = '' OR [joined_on] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [legacy_password_hash] NVARCHAR(128) NOT NULL DEFAULT '',
  [legacy_salt] NVARCHAR(64) NOT NULL DEFAULT '',
  [role] VARCHAR(10) NOT NULL DEFAULT 'player' CHECK ([role] IN ('player', 'organizer', 'admin')),
  [preferred_side] NVARCHAR(20) NOT NULL DEFAULT '',
  [preferred_theme] NVARCHAR(30) NOT NULL DEFAULT 'default',
  [photo_url] NVARCHAR(500) NOT NULL DEFAULT '',
  [ranking] INT NULL,
  [email] NVARCHAR(200) NOT NULL DEFAULT '',
  [is_jvt_resident] BIT NOT NULL DEFAULT 1,
  [allow_players_create_match] BIT NOT NULL DEFAULT 0,
  [auth_id] UNIQUEIDENTIFIER NULL,
  PRIMARY KEY ([id]),
  CONSTRAINT CK_players_ranking CHECK ([ranking] IS NULL OR [ranking] >= 1)
);
GO
IF OBJECT_ID(N'dbo.tournaments', N'U') IS NULL
CREATE TABLE dbo.tournaments (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [name] NVARCHAR(200) NOT NULL DEFAULT '',
  [level] NVARCHAR(20) NOT NULL DEFAULT '',
  [date] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([date] = '' OR [date] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [location] NVARCHAR(200) NOT NULL DEFAULT '',
  [fixed_pairs] BIT NOT NULL DEFAULT 0,
  [capacity] INT NOT NULL DEFAULT 0,
  [is_active] BIT NOT NULL DEFAULT 1,
  [fees] DECIMAL(10,2) NOT NULL DEFAULT 0,
  [stage] NVARCHAR(20) NOT NULL DEFAULT 'REGISTRATION',
  [type] NVARCHAR(20) NOT NULL DEFAULT 'GROUP_STAGE',
  [scoring_mode] NVARCHAR(20) NOT NULL DEFAULT '',
  [scoring_target] INT NOT NULL DEFAULT 0,
  [draw_option] VARCHAR(10) NOT NULL DEFAULT 'MAIN' CHECK ([draw_option] IN ('MAIN', 'PLATE', 'BOTH')),
  [image_url] NVARCHAR(500) NOT NULL DEFAULT '',
  [status] VARCHAR(10) NOT NULL DEFAULT 'active' CHECK ([status] IN ('active', 'closed')),
  [closed_at] DATETIME2(3) NULL,
  [whatsapp_group_link] NVARCHAR(300) NOT NULL DEFAULT '',
  [is_test_tournament] BIT NOT NULL DEFAULT 0,
  [category] VARCHAR(10) NOT NULL DEFAULT 'MIX' CHECK ([category] IN ('MEN', 'LADIES', 'MIX')),
  [league_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_tournaments_league_id DEFAULT '',
  [waiting_list] BIT NOT NULL DEFAULT 0,
  [draw_method] VARCHAR(20) NOT NULL DEFAULT 'GROUP' CHECK ([draw_method] IN ('GROUP', 'OVERALL', 'GROUP_PRIORITY', 'TOP2')),
  PRIMARY KEY ([id])
);
GO
IF OBJECT_ID(N'dbo.teams', N'U') IS NULL
CREATE TABLE dbo.teams (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [enrolled_on] DATETIME2(3) NULL,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([tournament_id]) REFERENCES dbo.tournaments([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.tournament_groups', N'U') IS NULL
CREATE TABLE dbo.tournament_groups (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [name] NVARCHAR(100) NOT NULL DEFAULT '',
  [capacity] INT NOT NULL DEFAULT 0,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([tournament_id]) REFERENCES dbo.tournaments([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.draws', N'U') IS NULL
CREATE TABLE dbo.draws (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [kind] VARCHAR(10) NOT NULL CHECK ([kind] IN ('MAIN', 'PLATE')),
  [size] INT NOT NULL DEFAULT 0,
  [entries] INT NOT NULL DEFAULT 0,
  [manual] BIT NOT NULL DEFAULT 0,
  [status] NVARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  [champion_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_draws_champion_id DEFAULT '',
  [created_at] DATETIME2(3) NULL,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([tournament_id]) REFERENCES dbo.tournaments([id]) ON DELETE CASCADE,
  CONSTRAINT UQ_draws UNIQUE ([tournament_id], [kind])
);
GO
IF OBJECT_ID(N'dbo.draw_teams', N'U') IS NULL
CREATE TABLE dbo.draw_teams (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [draw_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [seed] INT NOT NULL DEFAULT 0,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([draw_id]) REFERENCES dbo.draws([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.matches', N'U') IS NULL
CREATE TABLE dbo.matches (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [stage] NVARCHAR(20) NOT NULL DEFAULT 'GROUP',
  [group_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_matches_group_id DEFAULT '',
  [slot] INT NOT NULL DEFAULT 0,
  [home_team_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_matches_home_team_id DEFAULT '',
  [away_team_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_matches_away_team_id DEFAULT '',
  [date] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([date] = '' OR [date] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [time] VARCHAR(5) NOT NULL DEFAULT '' CHECK ([time] = '' OR [time] LIKE '[0-9][0-9]:[0-9][0-9]'),
  [court_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_matches_court_id DEFAULT '',
  [home_score] INT NULL,
  [away_score] INT NULL,
  [round] INT NOT NULL DEFAULT 0,
  [status] NVARCHAR(20) NOT NULL DEFAULT 'NOT_STARTED',
  [draw] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([draw] IN ('', 'MAIN', 'PLATE')),
  [next_match_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_matches_next_match_id DEFAULT '',
  [next_side] VARCHAR(5) NOT NULL DEFAULT '' CHECK ([next_side] IN ('', 'home', 'away')),
  PRIMARY KEY ([id]),
  FOREIGN KEY ([tournament_id]) REFERENCES dbo.tournaments([id]) ON DELETE CASCADE,
  CONSTRAINT CK_matches_score CHECK (([home_score] IS NULL OR [home_score] >= 0) AND ([away_score] IS NULL OR [away_score] >= 0))
);
GO
IF OBJECT_ID(N'dbo.waiting_list', N'U') IS NULL
CREATE TABLE dbo.waiting_list (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [at] DATETIME2(3) NULL,
  [seq] INT NOT NULL DEFAULT 0,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([tournament_id]) REFERENCES dbo.tournaments([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.courts', N'U') IS NULL
CREATE TABLE dbo.courts (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [name] NVARCHAR(100) NOT NULL DEFAULT '',
  [surface] NVARCHAR(50) NOT NULL DEFAULT '',
  [is_active] BIT NOT NULL DEFAULT 1,
  PRIMARY KEY ([id])
);
GO
IF OBJECT_ID(N'dbo.media', N'U') IS NULL
CREATE TABLE dbo.media (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [uri] NVARCHAR(1000) NOT NULL DEFAULT '',
  [caption] NVARCHAR(300) NOT NULL DEFAULT '',
  [stage] NVARCHAR(20) NOT NULL DEFAULT 'GROUP',
  [date] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([date] = '' OR [date] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [court_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_media_court_id DEFAULT '',
  [uploaded_at] DATETIME2(3) NULL,
  [path] NVARCHAR(500) NOT NULL DEFAULT '',
  PRIMARY KEY ([id]),
  FOREIGN KEY ([tournament_id]) REFERENCES dbo.tournaments([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.alerts', N'U') IS NULL
CREATE TABLE dbo.alerts (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [audience] NVARCHAR(10) NOT NULL DEFAULT 'PLAYER',
  [user_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_alerts_user_id DEFAULT '',
  [kind] NVARCHAR(50) NOT NULL DEFAULT '',
  [title] NVARCHAR(200) NOT NULL DEFAULT '',
  [body] NVARCHAR(1000) NOT NULL DEFAULT '',
  [at] DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  [is_read] BIT NOT NULL DEFAULT 0,
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_alerts_tournament_id DEFAULT '',
  [match_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_alerts_match_id DEFAULT '',
  PRIMARY KEY ([id])
);
GO
IF OBJECT_ID(N'dbo.leagues', N'U') IS NULL
CREATE TABLE dbo.leagues (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [code] NVARCHAR(30) NOT NULL DEFAULT '',
  [name] NVARCHAR(200) NOT NULL DEFAULT '',
  [season] NVARCHAR(50) NOT NULL DEFAULT '',
  [status] VARCHAR(10) NOT NULL DEFAULT 'active' CHECK ([status] IN ('active', 'closed')),
  [created_at] DATETIME2(3) NULL,
  [image_url] NVARCHAR(500) NOT NULL DEFAULT '',
  [gender] VARCHAR(10) NOT NULL DEFAULT 'MIXED' CHECK ([gender] IN ('MIXED', 'FEMALE')),
  [start_date] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([start_date] = '' OR [start_date] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [weeks] INT NOT NULL DEFAULT 9,
  [total_games] INT NOT NULL DEFAULT 5,
  [weekday] INT NOT NULL DEFAULT 1,
  [start_time] VARCHAR(5) NOT NULL DEFAULT '' CHECK ([start_time] = '' OR [start_time] LIKE '[0-9][0-9]:[0-9][0-9]'),
  [end_time] VARCHAR(5) NOT NULL DEFAULT '' CHECK ([end_time] = '' OR [end_time] LIKE '[0-9][0-9]:[0-9][0-9]'),
  [moved_week] INT NULL,
  [movement_week] INT NULL,
  PRIMARY KEY ([id]),
  CONSTRAINT CK_leagues_range CHECK ([weeks] BETWEEN 1 AND 60 AND [total_games] BETWEEN 1 AND 50 AND [weekday] BETWEEN 0 AND 6)
);
GO
IF OBJECT_ID(N'dbo.league_divisions', N'U') IS NULL
CREATE TABLE dbo.league_divisions (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [league_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [name] NVARCHAR(100) NOT NULL DEFAULT '',
  [number] INT NOT NULL DEFAULT 1,
  [start_time] VARCHAR(5) NOT NULL DEFAULT '' CHECK ([start_time] = '' OR [start_time] LIKE '[0-9][0-9]:[0-9][0-9]'),
  [end_time] VARCHAR(5) NOT NULL DEFAULT '' CHECK ([end_time] = '' OR [end_time] LIKE '[0-9][0-9]:[0-9][0-9]'),
  [size] INT NOT NULL DEFAULT 8,
  [promote] INT NULL,
  [demote] INT NULL,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([league_id]) REFERENCES dbo.leagues([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.league_members', N'U') IS NULL
CREATE TABLE dbo.league_members (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [league_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [division_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_league_members_division_id DEFAULT '',
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [kind] VARCHAR(12) NOT NULL DEFAULT 'MEMBER' CHECK ([kind] IN ('MEMBER', 'REPLACEMENT', 'WAITING')),
  [joined_on] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([joined_on] = '' OR [joined_on] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [seed] INT NOT NULL DEFAULT 0,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([league_id]) REFERENCES dbo.leagues([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.league_weeks', N'U') IS NULL
CREATE TABLE dbo.league_weeks (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [league_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [division_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [week_no] INT NOT NULL DEFAULT 0,
  [date] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([date] = '' OR [date] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [status] VARCHAR(12) NOT NULL DEFAULT 'SCHEDULED' CHECK ([status] IN ('SCHEDULED', 'OPEN', 'GENERATED', 'FINISHED')),
  [total_games] INT NOT NULL DEFAULT 0,
  [div_organizer_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_league_weeks_div_organizer_id DEFAULT '',
  PRIMARY KEY ([id]),
  FOREIGN KEY ([division_id]) REFERENCES dbo.league_divisions([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.league_entries', N'U') IS NULL
CREATE TABLE dbo.league_entries (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [league_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [division_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [week_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [confirmed] VARCHAR(3) NOT NULL DEFAULT '' CHECK ([confirmed] IN ('', 'YES', 'NO')),
  [replacement_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_league_entries_replacement_id DEFAULT '',
  [last_position] INT NOT NULL DEFAULT 0,
  [out_at] DATETIME2(3) NULL,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([week_id]) REFERENCES dbo.league_weeks([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.league_matches', N'U') IS NULL
CREATE TABLE dbo.league_matches (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [league_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [division_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [week_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [week_no] INT NOT NULL DEFAULT 0,
  [round] INT NOT NULL DEFAULT 0,
  [slot] INT NOT NULL DEFAULT 0,
  [date] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([date] = '' OR [date] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [time] VARCHAR(5) NOT NULL DEFAULT '' CHECK ([time] = '' OR [time] LIKE '[0-9][0-9]:[0-9][0-9]'),
  [court_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_league_matches_court_id DEFAULT '',
  [home_score] INT NULL,
  [away_score] INT NULL,
  [status] NVARCHAR(20) NOT NULL DEFAULT 'NOT_STARTED',
  PRIMARY KEY ([id]),
  FOREIGN KEY ([week_id]) REFERENCES dbo.league_weeks([id]) ON DELETE CASCADE,
  CONSTRAINT CK_lm_score CHECK (([home_score] IS NULL OR [home_score] >= 0) AND ([away_score] IS NULL OR [away_score] >= 0))
);
GO
IF OBJECT_ID(N'dbo.league_rankings', N'U') IS NULL
CREATE TABLE dbo.league_rankings (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [league_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [division_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [week_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [week_no] INT NOT NULL DEFAULT 0,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [played_by] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_league_rankings_played_by DEFAULT '',
  [position] INT NOT NULL DEFAULT 0,
  [week_position] INT NOT NULL DEFAULT 0,
  [played] INT NOT NULL DEFAULT 0,
  [wins] INT NOT NULL DEFAULT 0,
  [losses] INT NOT NULL DEFAULT 0,
  [ties] INT NOT NULL DEFAULT 0,
  [games_for] INT NOT NULL DEFAULT 0,
  [games_against] INT NOT NULL DEFAULT 0,
  [points] INT NOT NULL DEFAULT 0,
  [total_points] INT NOT NULL DEFAULT 0,
  [total_diff] INT NOT NULL DEFAULT 0,
  [total_games_for] INT NOT NULL DEFAULT 0,
  [kind] VARCHAR(10) NOT NULL DEFAULT 'MEMBER',
  [for_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_league_rankings_for_id DEFAULT '',
  [is_out] BIT NOT NULL DEFAULT 0,
  [day_position] INT NOT NULL DEFAULT 0,
  [award_position] INT NOT NULL DEFAULT 0,
  [award_points] INT NOT NULL DEFAULT 0,
  [total_award] INT NOT NULL DEFAULT 0,
  PRIMARY KEY ([id]),
  FOREIGN KEY ([week_id]) REFERENCES dbo.league_weeks([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.player_matches', N'U') IS NULL
CREATE TABLE dbo.player_matches (
  [id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [type] VARCHAR(12) NOT NULL DEFAULT 'TEAM',
  [date] VARCHAR(10) NOT NULL DEFAULT '' CHECK ([date] = '' OR [date] LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  [time] VARCHAR(5) NOT NULL DEFAULT '' CHECK ([time] = '' OR [time] LIKE '[0-9][0-9]:[0-9][0-9]'),
  [court_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_player_matches_court_id DEFAULT '',
  [result] NVARCHAR(100) NOT NULL DEFAULT '',
  [winner] NVARCHAR(100) NOT NULL DEFAULT '',
  [winner_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_player_matches_winner_id DEFAULT '',
  [loser_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_player_matches_loser_id DEFAULT '',
  [games_a] INT NOT NULL DEFAULT 0,
  [games_b] INT NOT NULL DEFAULT 0,
  [created_by] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_player_matches_created_by DEFAULT '',
  [created_at] DATETIME2(3) NULL,
  [shared_link] NVARCHAR(500) NOT NULL DEFAULT '',
  [is_locked] BIT NOT NULL DEFAULT 0,
  [locked_at] DATETIME2(3) NULL,
  [locked_by] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL CONSTRAINT DF_player_matches_locked_by DEFAULT '',
  PRIMARY KEY ([id])
);
GO
IF OBJECT_ID(N'dbo.team_players', N'U') IS NULL
CREATE TABLE dbo.team_players (
  [team_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([team_id], [pos]),
  FOREIGN KEY ([team_id]) REFERENCES dbo.teams([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.group_teams', N'U') IS NULL
CREATE TABLE dbo.group_teams (
  [group_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [team_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([group_id], [pos]),
  FOREIGN KEY ([group_id]) REFERENCES dbo.tournament_groups([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.group_players', N'U') IS NULL
CREATE TABLE dbo.group_players (
  [group_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([group_id], [pos]),
  FOREIGN KEY ([group_id]) REFERENCES dbo.tournament_groups([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.match_players', N'U') IS NULL
CREATE TABLE dbo.match_players (
  [match_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [side] CHAR(1) NOT NULL CHECK ([side] IN ('H','A')),
  [pos] INT NOT NULL,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([match_id], [side], [pos]),
  FOREIGN KEY ([match_id]) REFERENCES dbo.matches([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.draw_team_players', N'U') IS NULL
CREATE TABLE dbo.draw_team_players (
  [draw_team_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([draw_team_id], [pos]),
  FOREIGN KEY ([draw_team_id]) REFERENCES dbo.draw_teams([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.waiting_list_players', N'U') IS NULL
CREATE TABLE dbo.waiting_list_players (
  [waiting_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([waiting_id], [pos]),
  FOREIGN KEY ([waiting_id]) REFERENCES dbo.waiting_list([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.league_match_players', N'U') IS NULL
CREATE TABLE dbo.league_match_players (
  [match_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [side] CHAR(1) NOT NULL CHECK ([side] IN ('H','A')),
  [pos] INT NOT NULL,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([match_id], [side], [pos]),
  FOREIGN KEY ([match_id]) REFERENCES dbo.league_matches([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.player_match_players', N'U') IS NULL
CREATE TABLE dbo.player_match_players (
  [match_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [side] CHAR(1) NOT NULL CHECK ([side] IN ('A','B')),
  [pos] INT NOT NULL,
  [player_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([match_id], [side], [pos]),
  FOREIGN KEY ([match_id]) REFERENCES dbo.player_matches([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.player_match_sets', N'U') IS NULL
CREATE TABLE dbo.player_match_sets (
  [match_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [score] VARCHAR(20) NOT NULL,
  PRIMARY KEY ([match_id], [pos]),
  FOREIGN KEY ([match_id]) REFERENCES dbo.player_matches([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.tournament_partner_picks', N'U') IS NULL
CREATE TABLE dbo.tournament_partner_picks (
  [tournament_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [seed_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [partner_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([tournament_id], [pos]),
  FOREIGN KEY ([tournament_id]) REFERENCES dbo.tournaments([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.league_courts', N'U') IS NULL
CREATE TABLE dbo.league_courts (
  [league_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [court_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([league_id], [pos]),
  FOREIGN KEY ([league_id]) REFERENCES dbo.leagues([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.division_courts', N'U') IS NULL
CREATE TABLE dbo.division_courts (
  [division_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [court_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([division_id], [pos]),
  FOREIGN KEY ([division_id]) REFERENCES dbo.league_divisions([id]) ON DELETE CASCADE
);
GO
IF OBJECT_ID(N'dbo.week_courts', N'U') IS NULL
CREATE TABLE dbo.week_courts (
  [week_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  [pos] INT NOT NULL,
  [court_id] NVARCHAR(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
  PRIMARY KEY ([week_id], [pos]),
  FOREIGN KEY ([week_id]) REFERENCES dbo.league_weeks([id]) ON DELETE CASCADE
);
GO
-- ---------------------------------------------------------------------------------------------------
-- Indexes. Filtered indexes replace the Postgres partial indexes; child-table indexes replace the GIN array indexes.
-- ---------------------------------------------------------------------------------------------------
DECLARE @ix TABLE (n SYSNAME, t SYSNAME, ddl NVARCHAR(MAX));
INSERT @ix VALUES
 (N'UX_players_username',      N'players',  N'CREATE UNIQUE INDEX UX_players_username ON dbo.players(username)'),   -- case-insensitive database collation = unique(lower(username))
 (N'UX_players_auth',          N'players',  N'CREATE UNIQUE INDEX UX_players_auth ON dbo.players(auth_id) WHERE auth_id IS NOT NULL'),
 (N'IX_players_name',          N'players',  N'CREATE INDEX IX_players_name ON dbo.players(first_name, last_name) INCLUDE (is_jvt_resident, role)'),
 (N'IX_players_residency',     N'players',  N'CREATE INDEX IX_players_residency ON dbo.players(is_jvt_resident, first_name, last_name) INCLUDE (role, ranking)'),
 (N'IX_players_staff',         N'players',  N'CREATE INDEX IX_players_staff ON dbo.players(role) INCLUDE (allow_players_create_match) WHERE role <> ''player'''),
 (N'IX_players_ranking',       N'players',  N'CREATE INDEX IX_players_ranking ON dbo.players(ranking) WHERE ranking IS NOT NULL'),
 (N'IX_tournaments_active',    N'tournaments', N'CREATE INDEX IX_tournaments_active ON dbo.tournaments(status, is_active, [date]) INCLUDE (type, category, stage)'),
 (N'IX_tournaments_league',    N'tournaments', N'CREATE INDEX IX_tournaments_league ON dbo.tournaments(league_id) WHERE league_id <> '''''),
 (N'IX_teams_tournament',      N'teams',    N'CREATE INDEX IX_teams_tournament ON dbo.teams(tournament_id)'),
 (N'IX_team_players_player',   N'team_players', N'CREATE INDEX IX_team_players_player ON dbo.team_players(player_id) INCLUDE (team_id)'),
 (N'IX_groups_tournament',     N'tournament_groups', N'CREATE INDEX IX_groups_tournament ON dbo.tournament_groups(tournament_id)'),
 (N'IX_group_players_player',  N'group_players', N'CREATE INDEX IX_group_players_player ON dbo.group_players(player_id) INCLUDE (group_id)'),
 (N'IX_matches_tournament',    N'matches',  N'CREATE INDEX IX_matches_tournament ON dbo.matches(tournament_id, stage, [draw], round, slot)'),
 (N'IX_matches_group',         N'matches',  N'CREATE INDEX IX_matches_group ON dbo.matches(group_id) WHERE group_id <> '''''),
 (N'IX_matches_next',          N'matches',  N'CREATE INDEX IX_matches_next ON dbo.matches(next_match_id) WHERE next_match_id <> '''''),
 (N'IX_matches_court',         N'matches',  N'CREATE INDEX IX_matches_court ON dbo.matches(court_id, [date], [time])'),
 (N'IX_matches_live',          N'matches',  N'CREATE INDEX IX_matches_live ON dbo.matches(tournament_id) WHERE status = ''LIVE'''),
 (N'IX_match_players_player',  N'match_players', N'CREATE INDEX IX_match_players_player ON dbo.match_players(player_id) INCLUDE (match_id, side)'),
 (N'IX_drawteams_draw',        N'draw_teams', N'CREATE INDEX IX_drawteams_draw ON dbo.draw_teams(draw_id)'),
 (N'IX_drawteams_tournament',  N'draw_teams', N'CREATE INDEX IX_drawteams_tournament ON dbo.draw_teams(tournament_id)'),
 (N'IX_waiting_tournament',    N'waiting_list', N'CREATE INDEX IX_waiting_tournament ON dbo.waiting_list(tournament_id, seq)'),
 (N'IX_media_tournament',      N'media',    N'CREATE INDEX IX_media_tournament ON dbo.media(tournament_id, uploaded_at DESC)'),
 (N'IX_alerts_inbox',          N'alerts',   N'CREATE INDEX IX_alerts_inbox ON dbo.alerts(audience, user_id, [at] DESC) INCLUDE (is_read)'),
 (N'IX_alerts_unread',         N'alerts',   N'CREATE INDEX IX_alerts_unread ON dbo.alerts(user_id) WHERE is_read = 0'),
 (N'IX_alerts_expiry',         N'alerts',   N'CREATE INDEX IX_alerts_expiry ON dbo.alerts([at])'),
 (N'IX_leaguedivisions_league',N'league_divisions', N'CREATE INDEX IX_leaguedivisions_league ON dbo.league_divisions(league_id, number)'),
 (N'IX_leaguemembers_division',N'league_members', N'CREATE INDEX IX_leaguemembers_division ON dbo.league_members(division_id)'),
 (N'IX_leaguemembers_player',  N'league_members', N'CREATE INDEX IX_leaguemembers_player ON dbo.league_members(player_id) INCLUDE (league_id, division_id, kind)'),
 (N'IX_leagueweeks_division',  N'league_weeks', N'CREATE INDEX IX_leagueweeks_division ON dbo.league_weeks(division_id, week_no)'),
 (N'IX_leagueentries_week',    N'league_entries', N'CREATE INDEX IX_leagueentries_week ON dbo.league_entries(week_id) INCLUDE (player_id, confirmed)'),
 (N'IX_leaguematches_week',    N'league_matches', N'CREATE INDEX IX_leaguematches_week ON dbo.league_matches(week_id, slot)'),
 (N'IX_lmp_player',            N'league_match_players', N'CREATE INDEX IX_lmp_player ON dbo.league_match_players(player_id) INCLUDE (match_id, side)'),
 (N'IX_leaguerankings_week',   N'league_rankings', N'CREATE INDEX IX_leaguerankings_week ON dbo.league_rankings(week_id, position)'),
 (N'IX_leaguerankings_player', N'league_rankings', N'CREATE INDEX IX_leaguerankings_player ON dbo.league_rankings(player_id, league_id, week_no) INCLUDE (total_points, total_award, played, wins, losses, ties)'),
 (N'IX_playermatches_date',    N'player_matches', N'CREATE INDEX IX_playermatches_date ON dbo.player_matches([date] DESC, [time] DESC) INCLUDE (type, is_locked)'),
 (N'IX_pmp_player',            N'player_match_players', N'CREATE INDEX IX_pmp_player ON dbo.player_match_players(player_id) INCLUDE (match_id, side)');
DECLARE @n SYSNAME, @t SYSNAME, @d NVARCHAR(MAX);
DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT n, t, ddl FROM @ix;
OPEN c; FETCH NEXT FROM c INTO @n, @t, @d;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = @n AND object_id = OBJECT_ID(N'dbo.' + @t)) EXEC sys.sp_executesql @d;
  FETCH NEXT FROM c INTO @n, @t, @d;
END
CLOSE c; DEALLOCATE c;
GO

-- ---------------------------------------------------------------------------------------------------
-- Outbox: the API writes an event here in the same transaction as the data, then a publisher sends it
-- to Supabase Realtime (section 8). Keeps "data saved" and "event sent" consistent.
-- ---------------------------------------------------------------------------------------------------
IF OBJECT_ID(N'dbo.outbox', N'U') IS NULL
CREATE TABLE dbo.outbox (
  id          BIGINT IDENTITY(1,1) PRIMARY KEY,
  created_at  DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  channel     NVARCHAR(200) NOT NULL,
  event       NVARCHAR(100) NOT NULL,
  payload     NVARCHAR(MAX) NOT NULL CHECK (ISJSON(payload) = 1),
  sent_at     DATETIME2(3) NULL,
  attempts    INT NOT NULL DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_outbox_pending') CREATE INDEX IX_outbox_pending ON dbo.outbox(id) WHERE sent_at IS NULL;
GO

-- Dual-write audit (Phase 4): one row per write the API mirrored, used to prove both databases agree.
IF OBJECT_ID(N'dbo.sync_log', N'U') IS NULL
CREATE TABLE dbo.sync_log (
  id BIGINT IDENTITY(1,1) PRIMARY KEY, created_at DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
  table_name SYSNAME NOT NULL, row_id NVARCHAR(100) NOT NULL, op CHAR(1) NOT NULL, checksum BINARY(32) NULL, source VARCHAR(10) NOT NULL
);
GO

-- ---------------------------------------------------------------------------------------------------
-- View: pairs (was a Postgres view over teams.playerIds)
-- ---------------------------------------------------------------------------------------------------
CREATE OR ALTER VIEW dbo.pairs AS
SELECT t.id AS pair_id, p1.player_id AS player1_id, p2.player_id AS player2_id, t.tournament_id, t.enrolled_on AS created_at
FROM dbo.teams t
JOIN dbo.team_players p1 ON p1.team_id = t.id AND p1.pos = 0
JOIN dbo.team_players p2 ON p2.team_id = t.id AND p2.pos = 1;
GO

-- ---------------------------------------------------------------------------------------------------
-- Functions and procedures (ports of _gender_fits, save_match_result and teams_guard)
-- Identity and roles are decided by the API from the Supabase JWT; these procedures keep the data rules
-- and the locking, so a bug or a second client cannot break them.
-- ---------------------------------------------------------------------------------------------------
CREATE OR ALTER FUNCTION dbo.fn_gender_fits (@cat VARCHAR(10), @g NVARCHAR(20)) RETURNS BIT AS
BEGIN
  RETURN CASE WHEN COALESCE(@cat, 'MIX') = 'MIX' OR COALESCE(@g, '') NOT IN ('MALE', 'FEMALE')
              OR (@cat = 'MEN' AND @g = 'MALE') OR (@cat = 'LADIES' AND @g = 'FEMALE') THEN 1 ELSE 0 END;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_save_match_result
  @match_id NVARCHAR(100), @home INT, @away INT, @finish BIT = 1
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @tid NVARCHAR(100), @stage NVARCHAR(20), @homeTeam NVARCHAR(100), @awayTeam NVARCHAR(100), @status NVARCHAR(20),
          @next NVARCHAR(100), @nextSide VARCHAR(5), @slot INT, @draw VARCHAR(10),
          @tstatus VARCHAR(10), @tstage NVARCHAR(20), @ttype NVARCHAR(20), @target INT, @unit VARCHAR(10), @opt VARCHAR(10),
          @w NVARCHAR(100), @msg NVARCHAR(400), @need INT, @have INT, @pstatus NVARCHAR(20), @toHome BIT;
  BEGIN TRAN;
  SELECT @tid = tournament_id, @stage = stage, @homeTeam = home_team_id, @awayTeam = away_team_id, @status = status,
         @next = next_match_id, @nextSide = next_side, @slot = slot, @draw = [draw]
  FROM dbo.matches WITH (UPDLOCK, HOLDLOCK) WHERE id = @match_id;
  IF @@ROWCOUNT = 0 THROW 50002, 'Match not found.', 1;
  SELECT @tstatus = status, @tstage = stage, @ttype = [type], @target = scoring_target, @opt = draw_option,
         @unit = CASE WHEN scoring_mode = 'GAMES' THEN 'games' ELSE 'points' END
  FROM dbo.tournaments WITH (UPDLOCK) WHERE id = @tid;
  IF @tstatus = 'closed' THROW 50003, 'This tournament is closed. It is read-only.', 1;
  IF @homeTeam = '' OR @awayTeam = '' THROW 50004, 'Both sides must be known first.', 1;
  IF @status = 'FINISHED' AND @finish = 0 THROW 50005, 'This match is finished. Finish it again with the corrected score.', 1;
  IF @home IS NULL OR @away IS NULL THROW 50006, 'Enter both scores as whole numbers.', 1;
  IF @home < 0 OR @away < 0 THROW 50007, 'Scores cannot be negative.', 1;
  IF @ttype = 'AMERICANO' AND @stage = 'GROUP'
  BEGIN
    IF @home + @away > @target BEGIN SET @msg = CONCAT('The scores cannot add up to more than ', @target, ' ', @unit, '.'); THROW 50008, @msg, 1; END
    IF @finish = 1 AND @home + @away <> @target BEGIN SET @msg = CONCAT('A finished match has ', @target, ' ', @unit, ' in total. These scores add up to ', @home + @away, '.'); THROW 50009, @msg, 1; END
  END
  ELSE IF @finish = 1 AND @stage <> 'GROUP' AND @home = @away THROW 50010, 'A knockout match needs a winner.', 1;
  IF @finish = 1 AND @stage <> 'GROUP' AND @next <> ''
  BEGIN
    SELECT @pstatus = status FROM dbo.matches WHERE id = @next;
    IF @pstatus IN ('LIVE', 'FINISHED') THROW 50011, 'The next round has already started.', 1;
  END
  UPDATE dbo.matches SET home_score = @home, away_score = @away, status = CASE WHEN @finish = 1 THEN 'FINISHED' ELSE 'LIVE' END WHERE id = @match_id;
  IF @finish = 1 AND @stage <> 'GROUP'
  BEGIN
    SET @w = CASE WHEN @home > @away THEN @homeTeam ELSE @awayTeam END;
    IF @next <> ''
    BEGIN
      SET @toHome = CASE WHEN @nextSide <> '' THEN IIF(@nextSide = 'home', 1, 0) ELSE IIF(@slot % 2 = 0, 1, 0) END;
      IF @toHome = 1
        BEGIN UPDATE dbo.matches SET home_team_id = @w WHERE id = @next; END
      ELSE
        BEGIN UPDATE dbo.matches SET away_team_id = @w WHERE id = @next; END
    END
    IF @stage = 'FINAL' AND @draw <> ''
      UPDATE dbo.draws SET champion_id = @w, status = 'FINISHED' WHERE tournament_id = @tid AND kind = @draw;
    IF @tstage = 'KNOCKOUT'
    BEGIN
      SET @need = CASE WHEN @opt = 'BOTH' THEN 2 ELSE 1 END;
      SELECT @have = COUNT(*) FROM dbo.draws WHERE tournament_id = @tid AND champion_id <> '' AND (@opt = 'BOTH' OR kind = @opt);
      IF @have >= @need UPDATE dbo.tournaments SET stage = 'FINISHED', status = 'closed', is_active = 0, closed_at = SYSUTCDATETIME() WHERE id = @tid;
    END
  END
  COMMIT;
  SELECT * FROM dbo.matches WHERE id = @match_id;
END
GO

-- Enrolment safety net (port of the teams_guard trigger). @organizer = 1 skips the player-only rules.
CREATE OR ALTER PROCEDURE dbo.sp_enroll_team
  @tournament_id NVARCHAR(100), @team_id NVARCHAR(100), @player1 NVARCHAR(100), @player2 NVARCHAR(100) = NULL, @organizer BIT = 0
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @status VARCHAR(10), @stage NVARCHAR(20), @active BIT, @type NVARCHAR(20), @cat VARCHAR(10), @cap INT, @need INT, @n INT, @full INT, @msg NVARCHAR(300), @pid NVARCHAR(100);
  BEGIN TRAN;
  SELECT @status = status, @stage = stage, @active = is_active, @type = [type], @cat = category, @cap = capacity
  FROM dbo.tournaments WITH (UPDLOCK, HOLDLOCK) WHERE id = @tournament_id;      -- one enrolment at a time per tournament
  IF @@ROWCOUNT = 0 THROW 50020, 'Tournament not found.', 1;
  IF @status = 'closed' THROW 50021, 'This tournament is closed. It is read-only.', 1;
  IF @organizer = 0 AND (@stage <> 'REGISTRATION' OR @active = 0) THROW 50022, 'Registration for this tournament is closed.', 1;
  SET @need = CASE WHEN @type = 'AMERICANO' THEN 1 ELSE 2 END;
  SET @n = 1 + CASE WHEN @player2 IS NULL THEN 0 ELSE 1 END;
  IF @n > @need THROW 50023, 'This tournament takes fewer players per team.', 1;
  IF @player2 = @player1 THROW 50024, 'A player can only be on a team once.', 1;
  DECLARE p CURSOR LOCAL FAST_FORWARD FOR SELECT v FROM (VALUES (@player1), (@player2)) x(v) WHERE v IS NOT NULL;
  OPEN p; FETCH NEXT FROM p INTO @pid;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM dbo.players WHERE id = @pid) THROW 50025, 'Unknown player.', 1;
    IF EXISTS (SELECT 1 FROM dbo.team_players tp JOIN dbo.teams t ON t.id = tp.team_id WHERE t.tournament_id = @tournament_id AND t.id <> @team_id AND tp.player_id = @pid)
      THROW 50026, 'A player is already entered in this tournament.', 1;
    IF @organizer = 0 AND dbo.fn_gender_fits(@cat, (SELECT gender FROM dbo.players WHERE id = @pid)) = 0
      THROW 50027, 'A player cannot enrol in this tournament because of the category.', 1;
    FETCH NEXT FROM p INTO @pid;
  END
  CLOSE p; DEALLOCATE p;
  IF @n >= @need
  BEGIN
    SELECT @full = COUNT(*) FROM dbo.teams t WHERE t.tournament_id = @tournament_id AND t.id <> @team_id
       AND (SELECT COUNT(*) FROM dbo.team_players tp WHERE tp.team_id = t.id) >= @need;
    IF @full >= @cap THROW 50028, 'This tournament is full.', 1;
  END
  DELETE FROM dbo.team_players WHERE team_id = @team_id;
  IF NOT EXISTS (SELECT 1 FROM dbo.teams WHERE id = @team_id) INSERT dbo.teams (id, tournament_id, enrolled_on) VALUES (@team_id, @tournament_id, SYSUTCDATETIME());
  INSERT dbo.team_players (team_id, pos, player_id) VALUES (@team_id, 0, @player1);
  IF @player2 IS NOT NULL INSERT dbo.team_players (team_id, pos, player_id) VALUES (@team_id, 1, @player2);
  COMMIT;
END
GO

CREATE OR ALTER PROCEDURE dbo.sp_set_player_role @player_id NVARCHAR(100), @role VARCHAR(10) AS
BEGIN
  SET NOCOUNT ON;
  IF @role NOT IN ('player', 'organizer', 'admin') THROW 50030, 'Unknown role.', 1;
  UPDATE dbo.players SET [role] = @role WHERE id = @player_id;
  IF @@ROWCOUNT = 0 THROW 50031, 'Player not found.', 1;
END
GO

-- Residency (v26i): only the API's organizer path calls this; players cannot change their own residency.
CREATE OR ALTER PROCEDURE dbo.sp_set_residency @player_id NVARCHAR(100), @is_jvt_resident BIT AS
BEGIN
  SET NOCOUNT ON;
  UPDATE dbo.players SET is_jvt_resident = @is_jvt_resident WHERE id = @player_id;
  IF @@ROWCOUNT = 0 THROW 50032, 'Player not found.', 1;
END
GO

-- Player search for the Add Player pop-up. @scope: 'JVT' = residents (and organizers), 'NONJVT' = non-residents, '' = everyone.
-- Matches name or phone but never returns the phone number.
CREATE OR ALTER PROCEDURE dbo.sp_search_players @q NVARCHAR(100), @scope VARCHAR(10) = '', @limit INT = 200 AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @like NVARCHAR(400) = N'%' + REPLACE(REPLACE(REPLACE(@q, N'\', N'\\'), N'%', N'\%'), N'_', N'\_') + N'%';
  SELECT TOP (@limit) id, first_name, last_name, level, photo_url, is_jvt_resident,
         CASE WHEN is_jvt_resident = 1 OR [role] <> 'player' THEN 'JVT Resident' ELSE 'Non-JVT Resident' END AS residency
  FROM dbo.players
  WHERE (@scope = '' OR (@scope = 'JVT' AND (is_jvt_resident = 1 OR [role] <> 'player')) OR (@scope = 'NONJVT' AND is_jvt_resident = 0 AND [role] = 'player'))
    AND (@q = '' OR CONCAT(first_name, ' ', last_name) LIKE @like ESCAPE N'\' OR phone LIKE @like ESCAPE N'\')
  ORDER BY first_name, last_name;
END
GO
