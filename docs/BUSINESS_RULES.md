# 4. Business Rules (production behaviour: do not change without approval)

Constants (`js/engine.js`): WIN_POINTS=3, TIE_POINTS=1; Mini Tournament points win 3 / tie 2 / loss 1; CATEGORIES MEN/LADIES/MIX; TYPES AMERICANO/GROUP_STAGE/OPEN/MINI; stages REGISTRATION -> GROUP -> KNOCKOUT -> FINISHED; MAIN_DRAW_SIZE=8; MAP_SIZES 2..128; group-organizer grace period 20 min.

## Registration and players
- Gender/category: Men tournaments accept men and ladies, Ladies only ladies, Mix both (`CATEGORY_GENDERS`).
- Enrollment type TEAM (pair with chosen partner, partner requests PENDING/APPROVED/REJECTED/CANCELLED) or INDIVIDUAL (organizer/auto partners, Americano).
- New accounts are PENDING until an organizer approves (v26av). Accounts that existed at migration time are approved. Blocked players can do nothing.
- Test players/tournaments are hidden from non-organizers, counters, reports, exports, partner lists.
- Waiting list when capacity is reached and the tournament enables it.

## Groups (Group Stage)
- Teams are placed into groups (create/move/remove); every pair must be in a group and each group needs >= 2 pairs before match generation.
- Round robin inside each group. Fixtures scheduled by earliest time slot with a free court where neither side already plays (`generateGroupMatches`, `groupPlan`).
- Group schedule: From/To window, ticked courts (rotating), minutes per round = window / slots (min round length enforced); hand-edited courts are preserved (`applyGroupSchedule`). Court double-booking is a warning, not an error (`courtConflicts`).
- Result entry: organizer, or the group's organizer (recorder) until the group is finished + 20 minutes. Results unlock re-opens it.
- A group is finished when every non-bye match is played.

## Group standings and rankings (`rankRows`, `standings`)
Ranking type chosen per tournament (`rankingType`): STANDARD, GAMES_FIRST, POINTS_FIRST, GAMES_FIRST_3, **POINTS_MARGIN_AVG** (current default order):
1. Points per match played (win 3, draw 1) so teams with fewer matches are not penalised
2. G/M = games won per match
3. +/- Average = (games won - games lost) / matches played
4. total games won
Then ties: head-to-head points, then head-to-head net games, then name (STANDARD / POINTS_MARGIN_AVG) or a stable hash ("random draw", fixed per id).
STANDARD for group tables: points, games difference, games won (league days keep their older order).

## Overall Ranking (`overallRanking`)
All teams of all groups in one table, built in tiers: every group winner first, then all 2nds, then 3rds ...; inside a tier the tournament ranking type decides. Then organizer **fixed ranks** (`rankOverrides`, v26at) are re-inserted at exactly their rank (others close the gaps; duplicate ranks rejected). Unconfirmed bracket drafts follow the ranking (`refreshMappedDrafts`). `regenerateOverallRanking` is the refresh action.

## Qualification and draws
- Draw option: MAIN, PLATE or BOTH. Draws require every group match to have a result (`drawPlan.ready`).
- Qualification seeding: OVERALL (default), GROUP, NONE (special pool format).
- With more than 8 teams and seeding not GROUP: Top 8 of the Overall Ranking -> Main Draw, the rest -> Plate Draw (`MAIN_DRAW_SIZE`). Otherwise per-group quotas (top 50% rule; `qualifierQuotas`).
- First round: seeds get byes when the bracket is not full; the rest meet strongest vs weakest (auto) or in the manual order.
- Predefined bracket map (v26ak): `{MAIN:{size,slots},PLATE:{...}}`, tokens `'#n'` (overall rank n), `'@<groupId>:<pos>'`, `'BYE'`, `''`. The group table (not player profile ranking) decides who qualifies. With no map, automatic split.
- Draft -> `confirmBracket` locks it; `unlockBracket` / `regenerateBracket` only before results; switching Overall <-> Group converts the map (unmatched places become open).
- Plate draw: partner/plate modes (`setPlateMode`, `setPlatePartner`) for individual formats.
- Americano draw methods: GROUP (top 50% of each group), OVERALL (50% split), TOP2 (top 2 per group + partner selection, Men and Ladies only).
- Special Tournament Format (seeding None): Pool 1 / Pool 2 brackets (`generatePool`), Main = Cup final, Plate = Plate final.

## Knockout
Stages ROUND128..FINAL (`KO_STAGES`), winner advances via `nextMatchId`/`nextSide`. Closing a tournament requires finished matches unless forced (`closeTournament`); closed = read-only.

## Recorders (v26am / v26ap)
Organizer can assign one recorder per knockout draw (`MAIN`, `PLATE`, `POOL1`, `POOL2`) for the **first (qualification) round** only. The recorder may enter scores of those matches; once a result is submitted it is locked for the recorder and only organizers correct it. Group organizers: one per group (see Groups).

## Court allocation and time scheduling
`assignCourt`, `scheduleMatch`, `saveMatch` (court + date/time + live/finish); courts have `isActive`; matches sorted by `sortTournamentMatches`; conflicts flagged. AI prompt-file scheduling (v26au) proposes a plan that must be validated against real teams/courts and approved.

## Results submission
`saveMatch` modes `live` (updateLiveScore) and `finish` (recordResult with optional sets/tiebreak, v26ap); score target by tournament `scoringMode` (POINTS/GAMES) and `scoringTarget`. Player-created matches use `submitMatchResult`.

## Alerts
`broadcast`/`notifyAdmin`; audiences ADMIN/PLAYER; expire after 24 h; registration alerts carry Approve/Reject/Open Profile.

## Leagues (summary)
Divisions of 8, weekly league days, attendance, replacements, waiting list, Americano matches per day, points per position (`league_award_points`), promotion/relegation movement, rankings per week/league/division.

26dh:
- A league has 1 to 12 divisions. Each may have its own scoring: GAMES or POINTS and a target of 1 to 99; the two scores of a match add up to the target. Without one it follows the league's Total games. A day keeps the format it opened with.
- Points ladder: up to 3 divisions as before (League A 48/40/32 for 1st place). With more, 8 per division, the lowest division ends at 1 or higher; days already played keep their ladder.
- Guests: one league day, in a free place. No ranking points, never promoted or relegated, home division unchanged; their matches count for the other players. Relegations of permanent players = max(0, relegation places - guests of the day).
- Promotion and relegation are applied only when an organizer confirms the review; a review that is out of date is refused.
- A division with players, results or history cannot be removed. A league with results: only an admin deletes it, by typing its name.
