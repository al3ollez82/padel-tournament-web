# 5. Tournament Engine Documentation

File: `js/engine.js` (single IIFE, `PadelEngine`). Line numbers are approximate (26av-1) and drift; search by function name.

## Contract
`runAction(s, ctx, name, args)` -> `{ok:true,...}` | `{ok:false,error}`. State `s` is a plain object of arrays (`players, tournaments, teams, groups, matches, draws, drawTeams, courts, alerts, leagues*, ...`), repaired by `normalise(s)`. No DOM, no network. Mutates `s` in place.

## Map of the file
| Area | Key functions (approx. line) |
|---|---|
| Constants, labels | 20-180 |
| Helpers, `normalise` | 183-394 (`normalise` 239) |
| Permissions, residency | 394-672 |
| Group standings, ranking engine | 672-815: `rankKeyList` 685, `cmpRankValues` 691, `rankRows` 702, `standings` 727 |
| Americano | `americanoRanking` 775, rounds 822-935, `americanoSchedule` 3203 |
| Draw plan, overall ranking | `overallRanking` 981, `applyRankOverrides` 1015, `drawPlan` 1227, `drawPlanBase` 1233 |
| Player stats, live view, dashboard, history, alerts | 1336-1740 |
| Excel export | 1741 |
| Tournaments, waiting list, enrolment | 2041-3082 (`generatePool` 2656, `regenerateOverallRanking` 2726) |
| Groups | `createGroups` 3088 |
| Matches and scheduling | `generateGroupMatches` 3278, `groupPlan` 3353, `applyGroupSchedule` 3397, `courtConflicts` 3413, `setGroupSchedule` 3427, `setGroupOrganizer` 3452, `setKnockoutRecorder` 3536, `assignCourt` 3608, `scheduleMatch` 3619, `closeTournament` 3754, `saveMatch` 3816 |
| Knockout and draws | `generateDraw` 4004, `generatePlateDraw` 4280, `regenerateBracket` 4414, `generateKnockout` 4468 |
| Action registry | `ACTIONS` ~4515-4720, `runAction` 4722 |
| Block, delete, leagues, mini | 4738-4990 (v26af, v26ah) |
| Brackets map / confirm | `confirmBracket` 4999, `refreshMappedDrafts` 5142, `saveBracketMap` 5200 |
| AI (v26au) | 5253-5540 |
| Test players / approval (v26av) | 5540-5638 |
| Leagues, lifecycle, My Games, demo data | 5638-8086 |

## Generation pipeline (Group Stage)
1. `createTournament` -> enrolment (`enroll`, partner requests, waiting list) -> `generateTeams`/pairs.
2. `createGroups` (+ move/assign) -> `setGroupSchedule` (optional) -> `generateMatches` (round robin, earliest-free-court slots).
3. Results via `saveMatch`/`updateScore`; `standings(groupId)` and `overallRanking(tid)` recompute live every call.
4. `drawPlan(tid)` (ready when all group matches played) -> optional `saveBracketMap` -> `generateDraw` (draft) -> edit/swap -> `confirmBracket`.
5. Knockout results advance winners; `closeTournament`/`finishTournament`.

## Americano
Individuals split into groups; inside a group each player partners every other once (`americanoSchedule`); rounds saved/unlocked per group; ranking per player by points then difference then scored; draws via GROUP / OVERALL / TOP2 methods using draft teams (`prepareDraftTeams` -> `editDraftTeams` -> `generateDraw`).

## Mini Tournament and Special format
Mini: team-based bracket created at creation, teams placed manually/auto (`miniPlaceTeam/AutoPlace/Clear`). Special format (`qualSeeding='NONE'`): `savePoolConfig` + `generatePool` for Pool 1/Pool 2.

## Invariants to preserve
- Standings/rankings are derived, never stored (except Americano `group_rankings` and league rankings).
- Teams referenced by id everywhere; matches also store player ids per side (for replacements).
- A confirmed bracket or a played match is not silently regenerated.
- Engine is deterministic: ties use hashed ids, not `Math.random`.
- Same file must run unchanged in browser, Deno and Apps Script (ES5-compatible syntax, no imports).

## Testing the engine
`node tests/engine.test.js` and one `vNN.test.js` per feature release (they assert behaviour and also UI wiring through string checks). Add a test with every rule change.
