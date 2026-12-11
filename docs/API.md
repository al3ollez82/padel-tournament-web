# 3. API Documentation

Endpoint: Supabase Edge Function `api` (`supabase/functions/api/index.ts` -> `core.js makeApi`). Single POST endpoint; body `{ action, token, ...args }`. Responses `{ ok:true, ... }` or `{ ok:false, error }`. Apps Script (`Code.gs`) exposes the same action names.

## Authentication
`login` -> verifies credentials (Supabase Auth; legacy sha256(salt|password) accounts migrate at first login) and returns a token; `refresh` renews it; `register` creates a player (status PENDING, awaits organizer approval since v26av); `whoIs(token)` resolves `{userId, role}` for every call. Gates, in order: user exists -> approved (`APPROVAL_MSG` / `REJECTED_MSG`) -> not blocked (`BLOCKED_MSG`). Password: `resetPassword`, `forgotPassword`, `sendPasswordEmail` (Resend).

## Roles
`player`, `organizer`, `admin`. Engine ACTIONS declare `roles`: `P` (any signed-in player), `O` (organizer or admin), `ADMIN` (only `removeOrganizer`). Per-resource extras: group organizer (scores of one group, until finish + 20 min), knockout recorder (first-round qualification matches of one draw, locked after a result).

## Generic routes
| Action | Purpose |
|---|---|
| `ping` | health + seeded flag |
| `snapshot` | role-filtered state (public state strips hidden data) |
| `act` `{name, args}` | **all writes**: runs `engine.runAction`; see action catalogue below |
| `live`, `dashboard` / `matches/active` | live matches, dashboard |
| `history`, `players/history`, `history/detail`, `tournaments/{active,history,byStatus}`, `leagues/{active,history}` | listings |
| `games`, `games/matches`, `pmatches/{list,get,stats,dashboard,players,history,invite}` | My Games and player-created matches |
| `searchPlayers` / `players/search` (`source` REAL/TEST/ALL, organizers only for TEST/ALL), `playerProfile` / `players/profile`, `players/export` (Excel) | players |
| `user/edit`, `user/delete`, `uploadImage` | profile/media |
| `ai/plan` | organizer-only AI planning (see below) |
| `seed` | demo data |

## Convenience routes (thin wrappers over `act`)
`ranking/type`, `ranking/fetch`, `enrollment/{type,partners,assignPartner,generateTeams}`, `plate/{partners,mode,assignPartner,clear,generateTeams,generateBracket,generate}`, `draw/{top8,assignPartner,autoPartners,generateMain,generatePlate}`, `tournament/{matchCounts,close,finish,withdrawPlayer}`, `league/*` (create, setup, update, delete, division/update, member add/remove/move, replacement add/remove, week/open, attendance, generate, regenerate, week/courts, court, score, dashboard).

## Action catalogue (`act`, from `ACTIONS` in `js/engine.js`)
**Player (P):** enroll, withdraw, setMyEmail, withdrawPartnerRequest, selectPartner, respondPartnerRequest, markAlertsRead, createPlayerMatch, joinPlayerMatch, assignMatchPlayer, leavePlayerMatch, updatePlayerMatch, submitMatchResult, deletePlayerMatch, setPreferredTheme, setProfilePhoto, saveMatch, updateScore, saveAmericanoRound, unlockAmericanoRound, setLeagueAttendance, saveLeagueRound, saveLeagueMatch (the last group are further limited inside the action to group organizer / recorder / organizer).
**Organizer (O):** tournaments (createTournament, updateTournament, setActive, deleteTournament, closeTournament, finishTournament, cancelTournament), registration (addPlayerEntry, addPair, pairEntries, splitTeam, assignPartner, generateTeams, setEnrollmentType, withdrawPlayer, replaceTeamMember, approveRegistration, rejectRegistration), groups (createGroups, createEmptyGroups, moveTeamToGroup, removeTeamFromGroup, createAmericanoGroups, assignPlayerToGroup, unassignPlayer, setGroupOrganizer, setGroupSchedule, expireGroupOrganizers), matches (generateMatches, reassignMatch), ranking (setRankingType, setRankOverride, regenerateOverallRanking), draws (generateDraw, generateKnockout, generatePlateDraw, regenerateBracket, regenerateRound, swapBracketMatches, setDrawMethod, repairDraw, swapDrawPlayers, saveBracketMap, confirmBracket, unlockBracket, prepareDraftTeams, editDraftTeams, swapDraftPlayers, discardDraftTeams, setPartnerPick, autoPartnerPicks, setPlateMode, setPlatePartner, clearPlatePartners), recorders (setKnockoutRecorder), special pools (savePoolConfig, generatePool), mini tournament (miniPlaceTeam, miniAutoPlace, miniClear), AI (applyAiSchedule, applyAiDraw), users (editUser, deleteUser, setPlayerBlocked, addOrganizer, setResidency, setAllowPlayersCreateMatch, registerAsPlayer, assignPair), media/themes/alerts (addMedia, updateMedia, deleteMedia, setDefaultTheme, setTournamentTheme, markAdminAlertsRead), leagues (createLeague, setupLeagues, updateLeague, setLeagueImage, updateLeagueDivision, deleteLeague, closeLeague, deleteLeaguePlayer, fillDivisionVacancy, add/remove/move LeagueMember, Replacement, Waiting, fillDivisionFromWaiting, rebuildLeagueDay, setLeagueMovement, openLeagueWeek, generate/regenerateLeagueMatches, correctLeagueAttendance, rebuildLeagueRankings, setLeagueWeekCourts, assignLeagueCourt, setDivOrganizer, unlockLeagueRound). `ADMIN`: removeOrganizer.

Action-level guards in `runAction`: unknown action; blocked/unapproved user; role; closed tournament (`EDIT_TARGET`/`viaTid` resolve the tournament id, closed = read-only with `CLOSED_MSG`). After success: `syncPairs`, `expireGroupOrganizers`.

## `ai/plan`
Organizer-only, 8 s minimum gap per user, calls Anthropic Messages API (secrets `ANTHROPIC_API_KEY`, `AI_MODEL`, default `claude-sonnet-5-5`). The model only returns a JSON plan; the engine validates names/courts, previews on a cloned state, and only `applyAiSchedule` / `applyAiDraw` (organizer approval) change data, re-validating on the server. Errors surface Anthropic's message (e.g. 400 can mean no API credit).

## `events/*` (v26br)
Events module (`supabase/functions/api/events/service.js`, ROUTES lists who may call each route). Admins and organizers whose access an admin has not switched off (`event_access`): `events/meta`, `events/list` (`scope` all/upcoming/active/completed/history, `q`), `events/create` (`fields`, `key` against double submission). Managers of the event (admin, its organizer, creator or staff): `events/get`, `events/update` (`id`, `version`, `fields`), `events/status` (`change` submit/return/publish/start/complete/cancel; publish, return and cancel are admin only), `events/audit`. Admin only: `events/delete` (Draft or Cancelled), `events/staff/set`, `events/access/list`, `events/access/set`. Any signed-in player: `events/mine` (published events they are enrolled in). 26bs AI importer: `events/analyze` (`text`, `source` MD/PASTE, `fileName`; admins and organizers with access; checks the document, calls the AI with a JSON schema, checks the answer against the document, stores an `event_imports` row and returns it with `draft` and `report`; `reused` when the same document was analysed in the last hour; 40 per person per hour), `events/import/list`, `events/import/get` and `events/import/discard` (`importId`; its author or an admin). 26bt player matching (author or admin): `events/import/resolve` (`importId`, `draftHash`, `refId`, and `playerId` or `unassign` or `reset`), `events/import/rematch` (`importId`, `draftHash`, `isTest`), `events/import/search` (`importId`, `q`); a changed `draftHash` answers `conflict`. 26bu structure (author or admin): `events/import/structure` (`importId`; the plan with kind, tournament, courts, groups, teams, squads, matches, players and issues), `events/import/court` (`importId`, `draftHash`, `name`, `courtId`, '' = no court). 26bv validation and approval (author or admin): `events/import/validate` (`importId`; plan, `validation` {issues with level error/warning/info, check, key, fix; counts; byCheck; overview}, `approval`), `events/import/edit` (`importId`, `draftHash`, and `event` {fields} or `match` {index, number, group, date, start, end, court | remove | restore}), `events/import/approve` (`importId`, `draftHash`, `acks` = the keys of every warning; refused while an error remains). Replies `{ok:false, error, forbidden|notFound|conflict|errors}` on refusal.

## `whatsapp/*` (v26bf)
WhatsApp notifications through UltraMsg (secrets `ULTRAMSG_INSTANCE_ID`, `ULTRAMSG_TOKEN`, `WHATSAPP_CRON_SECRET`). Every successful `act` queues messages for what changed (see `docs/WHATSAPP.md`). Admin only: `status`, `settings`, `test`, `logs`, `failed`, `audit`, `retry`, `process`; `tick` also accepts the cron `secret`; any signed-in user: `prefs`, `prefs/set`.

## Conventions
Snapshot/reads are role-filtered; writes go through `act`; the client never writes tables directly (RLS allows client reads only). New action = add to `ACTIONS` (+ `viaTid` if it targets a tournament), rebuild generated copies, add tests.
