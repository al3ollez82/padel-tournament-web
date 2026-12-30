# 2. Database and ER Documentation

Source of truth: `supabase/01_schema.sql` plus incremental migrations `02`..`38`. Column lists also appear in `supabase/functions/api/core.js` (`COLS`) and `apps-script/Code.template.gs` (`TABLES`), which must stay in sync with the SQL.

## Tables (public schema)
| Table | Purpose |
|---|---|
| `players` | Accounts + profiles. Roles, ranking, gender, blocked, plus v26av `is_test_player`, `is_approved`, `approval_status` (PENDING/APPROVED/REJECTED), `approved_by`, `approved_at` |
| `tournaments` | One row per tournament: type (GROUP_STAGE/AMERICANO/OPEN/MINI), category (MEN/LADIES/MIX), stage, ranking type, draw option/method, qualification seeding, bracket map, `rankOverrides` (JSON), `koRecorders` (JSON), enrollment type, plate settings, test flag |
| `teams` | Team = id + player ids (pair) |
| `groups` | Groups of a tournament; teamIds, schedule (from/to time, courtIds, roundMinutes), `organizerId`, finished/expiry stamps |
| `matches` | Group and knockout matches: stage, groupId ('' for knockout), round, slot, home/away team ids, home/away player ids (text[]), scores (null = none), date/time, courtId, status, `draw` ('' / MAIN / PLATE; check constraint in 01, verify later migrations for POOL1/POOL2), `nextMatchId` + `nextSide` (winner advancement). Recorders are NOT a column: they are JSON in `tournaments.koRecorders`; a group's scorer is `groups.organizerId` |
| `draws`, `"drawTeams"` | One draw per (tournament, kind) (unique constraint): size, entries, manual, status, championId; drawTeams = playerIds + seed |
| `courts` | Courts (isActive) |
| `"waitingList"` | Waiting list per tournament |
| `"playerMatches"` | Player-created friendly matches |
| `alerts` | Notifications (audience ADMIN/PLAYER, types, 24h expiry, links) |
| `market_*` (26cd) | Marketplace: listings, Lost & Found details, private details, pictures (max 4), waiting edits, moderation history (append-only), reports, views, contacts, categories, locations, access switches, settings. Service role only; see `docs/MARKETPLACE.md` |
| `media` | Tournament media |
| `"approvalLog"` | Audit log of registration approvals (v26av) |
| `leagues`, `"leagueDivisions"`, `"leagueMembers"`, `"leagueWeeks"`, `"leagueEntries"`, `"leagueMatches"`, `"leagueRankings"` | League module |
| `"leagueGuests"`, `"leagueAudit"` (26dh, migration 63) | Guest players of one league day (unique per day and player); append-only admin history of leagues |
| `settings`, `themes`, `group_rankings` | Key/value settings, themes, stored group rankings (Americano) |
| `events`, `event_players`, `event_squads`, `event_match_meta`, `event_imports`, `event_staff`, `event_access`, `event_updates`, `event_audit` | Events module (v26br, migration 51, service role only). An event with matches points to one tournament (`events.tournament_id`; `tournaments.eventId` back). `tournaments.isDraft` hides an unpublished event's tournament from players (read policies use `tournament_is_draft`). `events_commit(jsonb)` writes a whole event in one transaction (idempotent per commit key / import); `events_delete`; `event_audit` is append-only |
| `notification_queue`, `notification_audit`, `notification_prefs`, `notification_settings` | WhatsApp queue + history, append-only audit, per-player opt-out, admin switches (v26bf, migration 42, service role only; see WHATSAPP.md) |

## Relationships (logical, mostly text ids, not all FK-enforced)
```
tournaments 1-* groups 1-* matches
tournaments 1-* teams *-* players (teams.playerIds)
groups *-* teams (groups.teamIds)
tournaments 1-* draws 1-* drawTeams -> teams
matches -> teams (home/away), courts (courtId), groups (groupId, nullable for knockout)
leagues 1-* leagueDivisions 1-* leagueMembers -> players
leagueDivisions 1-* leagueWeeks 1-* leagueEntries / leagueMatches / leagueRankings
players 1-* alerts, playerMatches, waitingList, approvalLog
```
Ids are text (`newId('m')` style prefixes). Lists are `text[]`. Most columns are `text not null default ''` (Sheets parity); many tournament options are JSON-in-text (`rankOverrides`, `koRecorders`, bracket map). SQL helpers `_to_bool`, `_to_int`, `_to_num`, `_csv_to_arr` convert on import. `groups` also holds the schedule: `courtIds`, `fromTime`, `toTime`, `roundMinutes`, `organizerId`, `finishedAt`, `organizerExpiresAt`. `pairs` is a view over `teams`.

## Security model
- RLS on all tables (~49 policy statements); column-level grants; `is_organizer()`, `is_admin()`, `current_player_id()`, `current_player_role()`.
- `players_read` uses SECURITY DEFINER `player_listable` so hidden test/unapproved players are invisible to non-organizers at the DB level.
- Service role (edge function) performs writes; `_is_service()`.

## Notable functions (RPC/SQL)
Americano: `americano_group_ranking`, `americano_overall_ranking`, `americano_save_round`, `americano_unlock_round`, `americano_top_seeds`, `americano_set_partner_pick`, `americano_match_counts`. Groups: `expire_group_organizers`, `group_organizer_active`, `find_group_id`, `insert_group_matches_with_results`. League: `league_americano`, `league_award_points`, `league_rebuild_ranking[_internal]`, `league_points_top`, `league_now`. Misc: `get_my_profile`, `_dubai_now`, `_now_iso`.

## Migration history (selected)
01 schema, 02 upgrade, 03 functions, 04 RLS, 05 indexes, 06 storage/realtime, 07 league admin, 08/09 ladies fixes, ... 37 test players + approval, 38 seed test players. One-off/seed scripts (32, 33, 36, 38) are not in the test file lists. Each new column requires the 4-place update (see CLAUDE.md).

## Schema versioning
Apps Script `SCHEMA_VERSION = '32'`. Supabase has no version table: migrations are applied manually in order (see Technical Debt).

## Data protection tables (26da, `supabase/60_data_protection.sql`)

RLS on, no grants to `anon` / `authenticated`: only the `api` function (service role) reads and writes them.

| Table | What it holds |
|---|---|
| `privacy_documents` | policy versions (PRIVACY, TERMS, COOKIES, MARKETING), one CURRENT per kind |
| `privacy_consents` | append-only record of each acknowledgement / marketing choice with the document version |
| `privacy_preferences` | per player: `marketing_whatsapp` (default false), `show_phone`, `show_email`, `show_photo`, `show_stats`, `allow_whatsapp` (26dc; null = not chosen: private for players, visible for organizers), `anonymized_at` |
| `privacy_requests` | access / export / correction / deletion / objection / restriction / question requests and their handling |
| `privacy_audit` | append-only log of privacy actions |
| `data_retention_policies` | per data category: period (null = not decided), action, automated, enabled |
| `security_incidents` | incident register |

Functions (service role only): `privacy_anonymize_player(jsonb)`, `privacy_retention(jsonb)`. The migration also narrows the `players` column grant to `email`, `preferredTheme`, `photoUrl`, makes `current_player_id()` ignore blocked and non-approved player accounts, removes anonymous EXECUTE on SECURITY DEFINER functions and drops the `images_read` listing policy.
