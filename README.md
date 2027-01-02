# JVT Padel Community: Tournaments (website)

Player and organizer website for Americano, Group Stage and Open Category tournaments. A Google Sheet is the database. No build step, ready for Netlify.

## Try it (demo mode)
Open `index.html` through any web server, or deploy to Netlify. Demo data stays in the browser.
- Player `maya` / `padel` · Organizer `omark` / `padel` · Admin `admin` / `admin`
- Two browser tabs behave like two people: sign in as a player in one and the organizer in the other, and live scores cross over instantly.

## Connect the Google Sheet
1. New Google Sheet, **Extensions, Apps Script**, paste all of `apps-script/Code.gs`.
2. Change `ADMIN_USERNAME` / `ADMIN_PASSWORD` at the top. Run `setup` once.
3. **Deploy, New deployment, Web app**: execute as *Me*, access *Anyone*. Copy the `/exec` link.
4. Put the link in `js/config.js` (`sheetsUrl`) before deploying, or open `#/connect` once (address only, never linked) and paste it. After a sheet is connected, only signed-in organizers and admins can see the Connection page.
5. Sign in as the admin, optionally load the sample data, add organizers.
After editing `Code.gs`: Deploy, Manage deployments, New version. Courts are rows in the `Courts` tab (4 are created).
`Code.gs` is generated: edit `js/engine.js` or `apps-script/Code.template.gs`, then run `node tools/build-appsscript.js`.

## Deploy to Netlify
Drag the folder (or zip) into Netlify, or import from Git (no build command, publish directory `.`). `netlify.toml` is included.

## Data models (sheet tabs; new columns are appended so old sheets keep working)
- **Players**: id, username, firstName, lastName, gender, level, phone, **address**, joinedOn, passwordHash, salt, **role** (`player | organizer | admin`), **preferredSide** (`LEFT | RIGHT`)
- **Tournaments**: id, name, level, date, location, fixedPairs, capacity, isActive, fees, stage, **type** (`AMERICANO | GROUP_STAGE`), **scoringMode** (`POINTS | GAMES`), **scoringTarget** (16, 21, 5, 7 ...)
- **Teams** (Group Stage pairs; Americano single entries): id, tournamentId, playerIds, enrolledOn
- **Groups**: id, tournamentId, name, teamIds (Group Stage pairs), **playerIds** (Americano), **capacity**
- **Matches**: id, tournamentId, stage, groupId, slot, homeTeamId, awayTeamId, **homePlayerIds, awayPlayerIds** (Americano), **round**, courtId, date, time, homeScore, awayScore, **status** (`NOT_STARTED | LIVE | FINISHED`)
- Media, Alerts, Courts as before.
- Americano scoring and Group Stage scoring are computed from finished matches only (live scores never count): win 3 points, tie 1, loss 0.

## Update 3: organizer as player, Open Category, partner search
- **Dual role.** `role` stays `player | organizer | admin`. Every organizer and admin is also a registered player, so they can enroll in any tournament (**Register as Player** on the organizer dashboard, or on a tournament's admin page). Same validation as any player. They appear in the player list, groups, matches, draws, statistics and their own "My games" dashboard.
- **Open Category** (`type = OPEN`, level stored as `OPEN`, shown as "Open Level"): any level can join, no divisions, no promotion or relegation. Entries are fixed pairs or individuals; the organizer places pairs and groups by hand, then round-robin (and the optional bracket) work as in Group Stage. Shown in the creation form, organizer and player tournament lists (with a category filter: All, Americano, Group Stage, Open Category), the player dashboard and the enrollment page.
- **Partner search** (fixed-pair tournaments): a search box above the partner list. From 3 characters it filters live on first name, last name or phone (partial, any case); no match shows "No players found". Choosing a partner and enrolling stores the pair.
- **Pairs table** (sheet tab `Pairs`): `pair_id`, `player1_id`, `player2_id`, `tournament_id`, `created_at`. `pair_id` is the team id, kept in step automatically whenever a team gets two players, is split or withdraws.
- **API additions:** `players/search` (POST `{action:'players/search', token, q, tid}` or GET `/exec?path=players/search&q=abc&tid=...&token=...`; returns `{ok, players:[{id, name, firstName, lastName, phone (masked), level, preferredSide, waiting}]}`; under 3 characters returns an error; phone numbers are matched but never returned in full; with `tid` only players who can still join a pair there are returned), `act registerAsPlayer {tid, partnerId?}` (organizer enrolls), `act assignPair {tid, a, b}` (organizer assigns a pair), `act createTournament {type: 'AMERICANO'|'GROUP_STAGE'|'OPEN', ...}`.
- After updating, paste the new `Code.gs`, run `setup` once (creates the Pairs tab), and redeploy a new version.

## Update 4: Open Level, player profile popup, WhatsApp, organizer edit/delete
- **Open Level skill level.** Tournament skill level is now Beginner, Intermediate, Advanced or **Open Level** (stored as `OPEN`) on every tournament type. Open Level means any player may join: enrollment never checks level (it never did) and the label is shown in lists, details and the enrollment page. Players' own level stays Beginner/Intermediate/Advanced (`E.LEVELS`); tournaments use `E.SKILL_LEVELS`. An Open Category tournament is always Open Level.
- **Reusable profile popup** (`js/profile.js`): `UI.openProfile(id)` / `UI.profileLink(player)`. Shows full name, phone, gender, level, preferred side, statistics (matches played, wins, losses, ties, win rate, titles) and tournaments participated. Opened from the partner search (tap a name under the list), the organizer Players and Organizers lists, and the Americano entry list. Esc, the close button or a tap outside closes it; focus stays inside.
- **Contact on WhatsApp**: a button in the popup, for players and organizers, linking to `https://wa.me/<digits>` in a new tab. Digits come from `E.whatsappLink(phone)`: `+971 50 118 2244` and `00971501182244` give `971501182244`; a local `050 118 2244` gets the 971 prefix. No number, no link.
- **Organizer edit / delete user** (inside the popup, with a confirmation dialog before deleting). Editable: first name, last name, phone, gender, level, preferred side, address. Deleting removes the account and cleans tournament entries (teams), stored pairs, group places (Group Stage teams, Americano players), matches that involved the user or their dissolved pair, and alerts; a partner left alone becomes a single entry again and is notified. Guards, checked on the server: organizer role required; nobody can delete themselves; admin accounts cannot be deleted; only an admin can delete an organizer; only an admin can edit an admin. Role and password are never changed by edit.
- **"Won" removed.** The player dashboard, profile popup and career record no longer show "Won (points)", "Won (games)" or the difference tile; the API (`dashboard`, `statsFor`) no longer returns `gamesFor`, `gamesAgainst`, `scored` or `difference`. Americano and group standings drop the "Pts won / Games" column. The +/- column in group standings remains because it decides rank ties; say so if you want that removed too, since rank would then fall back to name order after points.
- **Privacy note.** The popup shows the full phone number to every signed-in user (that is what makes WhatsApp work). Address, username and role are visible to organizers only. Search results still show a masked number.

New API calls (POST `{action, token, ...}`): `players/profile {id}` (also `GET ?path=players/profile&id=&token=`), `user/edit {fields: {userId, firstName, lastName, phone, gender, level, preferredSide, address}}`, `user/delete {userId}`. `act` names `editUser` and `deleteUser` do the same.

## Update 5: active-tournament dashboard, Main/Plate draws, brackets, pictures

**Player dashboard.** Shows only the active tournament(s) the player is enrolled in. With several, a dropdown picks which one (`#/home?tid=`). Everything else (browse, enroll) is on the new **Tournaments** page. Shows live/next matches, results, group ranking, the Main/Plate brackets and **achievements**: times champion (Main Draw), Plate champion, best round reached (Quarter / Semi / Final). "Won" is gone.

**Draw option (set when creating the tournament).** Main Draw only, Plate Draw only, or Both. Locked once a draw exists.

**Draw flow (Americano, Group Stage and Open Category).**
1. Play every group match. The Draws tab unlocks.
2. Selection is by **player ranking** (see Update 10), group by group. Points and the group table only break ties and are the fallback when nobody is ranked.
3. The top 50% of **each group** (rounded up) go to the **Main Draw**, the lower 50% to the **Plate Draw** (only if selected). Groups are never mixed before the split.
4. Americano: players are cut into pairs (strongest with weakest inside each half); a zone with an odd number of players drops its lowest ranked one. Pairs are stored in `DrawTeams`.
5. Organizer creates the draw automatically, or sets the pairing/bracket order by hand.
6. Bracket: Quarter-final, Semi-final, Final, Champion (max 8 entries per draw; the best 8 are drawn). Odd sizes give the top seeds byes. Each result moves the winner into the next match automatically (`nextMatchId`). A match whose next round has started cannot be changed.
7. The tournament is FINISHED when every selected draw has a champion.

**Pictures.** Tournament picture (create/edit) and optional player picture (registration, profile). JPG/PNG, resized in the browser. Demo mode keeps them in the browser; with Google Sheets the server saves them to a Drive folder "JVT Padel Community Images" and stores the link in `imageUrl` / `photoUrl`. Registration: all fields mandatory except the picture. **After updating `Code.gs` run `setup` again, accept the new Drive permission, and deploy a New version.**

**New/changed data.** Tournaments + `drawOption`, `imageUrl`; Players + `photoUrl`; Matches + `draw`, `nextMatchId`, `nextSide`; new tabs `Draws`, `DrawTeams`.

**New APIs (actions).** `generateDraw` `{tid, kind: MAIN|PLATE|BOTH, order | pairs}`, `setProfilePhoto` `{photoUrl}`, `uploadImage`, `matches/active` (dashboard of the active enrolled tournament, optional `tid`); `createTournament`/`updateTournament` accept `drawOption`, `imageUrl`; `saveMatch` advances brackets.

## Update 6: profile picture in the dashboard, logout at the top, closed tournaments

- **Profile picture.** The dashboard header, the profile page, the profile popup and the organizer player lists show the player's picture (`photoUrl`, the sheet column that holds the picture link). With no picture, or a link that fails to load, a default avatar (gold silhouette) is shown. The dashboard data now carries `player.photoUrl`.
- **Profile page.** The small **Logout** button sits on the heading row: `Profile   [Logout]`.
- **Tournament lifecycle.** `status` is `active` or `closed` (new sheet columns `status`, `closedAt`). When the final of every selected draw has a result, the tournament closes automatically inside the same save: `status = closed`, stage Completed, no longer active, `closedAt` set. Older finished tournaments read as closed.
- **Read-only when closed.** The server refuses every change with "This tournament is closed. It is read-only.": results, matches, groups, pairs, draws, adding or withdrawing players, editing or re-activating the tournament. The screens show a **Tournament Closed** badge, hide every edit control, and keep the bracket, results, statistics and player lists viewable. The photo gallery and deleting the tournament stay available to organizers.
- **API.** `POST {action: "tournament/close", tid}` (organizer; also `closeTournament` as an action). It runs automatically after the last final; called early it refuses ("closes only after the final match of every draw has a result"); on a closed tournament it does nothing. `schema version` is now 5, so the first request after you paste the new `Code.gs` adds the two columns by itself.

## Update 7: padel look (floodlit court + banner overlay)

- **Floodlit night court:** the sign-in hero and a soft gold glow at the top of every page (`css/styles.css`, `.hero` and `body`).
- **Tournament banners:** every tournament picture (cards, dashboard header, tournament page, organizer page) sits under a dark fade with a gold tint, and the tournament name and badges are drawn on top. A tournament without a picture, or whose picture fails to load, shows a default gold-line court (`UI.defaultBanner` in `js/ui.js`). Uploading your own court photo replaces it, and the overlay keeps the text readable on any photo.

## Update 8: splash screen

A 5-second splash opens a fresh visit before the sign-in page: the floodlit court draws itself in gold lines, a ball drops and bounces, then the JVT Padel Community wordmark appears with "Play. Compete. Win." and a gold progress bar. A Skip button ends it early. It shows once per browser tab, never for a signed-in user, and is static (no motion) when the device asks for reduced motion. Files: `css/splash.css`, `js/splash.js`, and the markup at the top of `index.html`. Add `?nosplash` to the address to turn it off for testing.

## Workflows
**Americano**: organizer creates the tournament (type Americano, Points or Games mode, total e.g. 16 or 7) → players enroll or are added → organizer creates N groups of M players (random fill or manual placement) → *Generate Americano matches*: in each group every player partners every other player exactly once (8 players: 14 matches), matches in random order, stored in the sheet, court and time suggested → organizer starts matches, enters live scores (+1 buttons or numbers), finishes them (scores must add up to the total) → group ranking updates: Matches Played, Win, Lose, Tie, Points Collected, Point Difference, total points/games won; sorted by points, then difference, then games won (the won total is used only as the last tie-break and is no longer displayed).
**Group Stage**: type Group Stage → organizer picks both players of each pair (stored) → chooses number of groups, seeds automatically or places pairs by hand → *Generate round-robin* → organizer sets court, date, time per match → live scores and results → standings → knockout bracket.
**Open Category**: organizer creates it (type Open Category, no level) → players and organizers enroll alone or with a partner (search box) → organizer makes or edits pairs → creates N empty groups and places each pair → generates round-robin → sets court/date/time → live scores and standings. No promotion or relegation.
**Fixed pair**: player opens Enroll → types 3+ letters (name or phone) → list filters live → picks partner → Enroll as a pair → pair stored; the partner is notified; if the partner enrolled alone first, they are joined into one pair.
**Organizer as player**: dashboard → Register as Player → pick tournament → same enrollment page as players.
**Player**: register (address, preferred side) → sign in → dashboard (live now, next matches with court, time, opponents, group ranking, statistics) → enroll → open a tournament: Live tab (Not started / Live / Finished, auto-updating), Groups, Matches, Statistics. Players never see the Connection page.
**Organizer**: dashboard → create tournament → setup tabs → matches and live scores → Organizers page: search registered players and promote (only registered users). Admins can also remove organizers.

## API (POST, text/plain JSON `{action, token, ...}` to the `/exec` link)
`login`, `register` (address and preferredSide required, role always player), `snapshot`, `live {tid}` (matches, groups, board), `dashboard`, `seed`, `resetPassword`, and `act {name, args}` where name is one of: enroll, withdraw, **createTournament**, updateTournament, setActive, deleteTournament, addPlayerEntry, addPair, splitTeam, createGroups, createEmptyGroups, moveTeamToGroup, createAmericanoGroups, assignPlayerToGroup, **generateMatches**, generateKnockout, saveMatch, **updateScore** `{matchId, home, away, finish}`, **addOrganizer** `{playerId}`, removeOrganizer (admin). The role is read from the Players tab on every call, so promotions apply immediately and players cannot call organizer actions.

## Assumptions
- Americano scoring: both sides' scores add up to the fixed total; the higher side wins, equal is a tie. Players not in a group of a multiple of 4 rest in some rounds.
- Live updates are polling (about 4 seconds) because Apps Script cannot push; demo mode is instant across tabs.
- Photos are links. Password reset is organizer-assisted. The Android/Azure app is unchanged.

## Tests
```
node tests/engine.test.js     # rules, 65 tests
node tests/backend.test.js    # Code.gs against a mock Google Sheet, 31 tests
```

## Update 9 — Supabase migration kit

Everything for moving from Google Sheets to Supabase is in `MIGRATION.md`: SQL in `supabase/` (run in the order described there), the `api` Edge Function in `supabase/functions/api/`, and the reusable functions in `services/supabase.js`. Tests: `node services/test.mjs` and `cd supabase/tests && npm i @electric-sql/pglite && node run.mjs`. The website switches to Supabase by itself once `supabaseUrl` and `supabaseAnonKey` are filled in `js/config.js` (new Supabase mode in `js/store.js`); with them empty it behaves as before. Extra tests: `cd supabase/tests && node api.test.mjs`.

## Update 10 — ranking-based draws, Excel export, WhatsApp
**1. Draws use ranking, not points.** `players.ranking` is a whole number, 1 = best, empty = not ranked. Only organizers set it (Edit user in the profile popup). For every group on its own the players (Americano) or pairs (Group Stage / Open) are sorted by ranking, the top `ceil(n/2)` go to the Main Draw and the rest to the Plate Draw. Then all Main entries are merged into one list and all Plate entries into another, each best ranking first, and the unchanged bracket code seeds them (1st vs last). A pair's ranking is the **sum of its two players' rankings**. Unranked players sort after ranked ones; ties and groups where nobody is ranked fall back to the group table (position, points, difference, games). Example: 4 groups x 8 players = 32 players: 4 x 4 = 16 to Main, 16 to Plate.
**2. Export Registered Players.** Organizer button on Players (everyone) and on a tournament's players/pairs tab (that tournament only). Columns: Full Name, Phone Number, Ranking, Skill Level, Email, Profile Picture URL, Tournament Enrolled In (several tournaments are joined with commas). The `.xlsx` is built by the same engine everywhere (no library), returned as base64 and saved straight to the device. Endpoint: `POST {action:'exportPlayersExcel', token, tournamentId?}` returns `{ok, filename, mime, base64, count}`; organizers/admins only. Demo mode builds the file in the browser; Apps Script and the Supabase Edge Function build it on the server.
**3. Tournament WhatsApp group.** New optional field `tournaments.whatsappGroupLink` (https://chat.whatsapp.com/... , also wa.me / whatsapp.com). Set it in Create / Edit tournament. Players see a *Join Tournament WhatsApp Group* card with a *Join WhatsApp Group* button on the tournament page.
**4. WhatsApp icon beside phone numbers** (`https://wa.me/<digits>`, UAE numbers starting with 0 get 971): Players list, profile popup, tournament player / pair lists, group assignment list and the Main / Plate draw lists. UI only, no backend. Phone numbers are only loaded for organizers, so the icons appear on organizer screens and in the popup.
**New fields:** `players.ranking` (integer, empty allowed), `players.email` (optional contact email, not the login, private like phone), `tournaments.whatsappGroupLink`. Apps Script: new columns are appended and `SCHEMA_VERSION` is 6, run `setup` once. Supabase: run `02` (existing tables) or re-run `01`, then `03` and `04`, and redeploy the function.

## Update 11 — Both Side, new skill levels, Instagram icon, enrollment success page
- **Preferred side** now has a third choice, *Both Side* (`BOTH`), on registration and in Edit user. Stored in `players.preferredSide`.
- **Skill levels** are `BEGINNER` (Beginner), `D` (D / D+), `C` (C- / C), `C_PLUS` (C Strong / C+). Players and tournaments use them (a tournament can also be `OPEN`). Old data is converted automatically: Intermediate becomes C- / C, Advanced becomes C Strong / C+ (in the browser on read, by `setup` in Apps Script, by `01_schema.sql` in Postgres). Old clients that still send Intermediate / Advanced are converted on write.
- **Level descriptions** appear under the dropdown and change with the selection (registration, Edit user, Create / Edit tournament). Texts live in `LEVEL_DESC` in `js/engine.js`.
- **Instagram icon** in the top menu (always visible, next to the title on phones). The address is global: set `instagramUrl` in `js/config.js` (for example `https://www.instagram.com/yourpage/`). With no address the icon is hidden. It opens in a new tab and only `https://instagram.com/...` links are accepted.
- **Enrollment success page**: confirmation, a *Join WhatsApp Group* button (uses the tournament's `whatsappGroupLink`, opens the invite link in a new tab, no auto-join), and *Continue to dashboard* / *Open tournament*. Without a group link the WhatsApp card is not shown.
- Apps Script: `SCHEMA_VERSION` is 7, paste the new `Code.gs` and run `setup` once. Supabase: re-run `01_schema.sql` (it converts old level values), then redeploy the function.


## Update 12 — withdraw players, match windows, History, Finish, League, Tournament Type, gender rule
- **Tournament Type** (Men / Ladies / Mix Double): new required field on *Create tournament*, editable later. Stored as `tournaments.category` (`MEN` | `LADIES` | `MIX`); the existing `type` field (Americano / Group Stage / Open) keeps its meaning and is now labelled *Tournament format* in the form. Tournaments made before this update read as Mix Double.
- **Enrolment by gender.** Women: Ladies and Mix Double. Men: Men and Mix Double. Otherwise the player sees *"Depends on your gender you can't enroll in this tournament. Please enroll in your category tournament."* The chosen partner is checked too, and partner search hides players who do not fit. Players whose gender is *Other* are not restricted. Organizers who add entries by hand are not restricted. Mix Double does not check the pair composition (one man + one woman is not enforced). Enforced in the engine (browser, Apps Script, Edge Function) and in SQL (`teams_guard`).
- **Organizer: Withdraw Player** (tournament page, *Organizer actions*; action `withdrawPlayer {tid, playerId}`, API `tournament/withdrawPlayer`). Removes the entry, the group place and the player's (or pair's) matches in that tournament, notifies the player and the partner (who becomes a single entry). Refused once the knockout draws exist and on closed tournaments.
- **Player dashboard match window.** Matches (upcoming with opponents, court, time; live; results; ranking; bracket) show from **one day before** the tournament date until the end of the tournament date. Before that the dashboard says when they appear; after it they are hidden and a button opens History. Uses the tournament `date` and the device clock.
- **History** tab (players and organizers who play): lists every tournament the player was in that is closed or whose day has passed. Filter by tournament, or by league once leagues exist, then see each match: opponents, score, date, court, Win / Loss / Tie. Computed from the stored matches (`playerHistory`), so closed tournaments stay in the archive. API: `history` / `players/history` (always the caller's own).
- **Mark as Closed / Finished** (organizer only, tournament page; action `finishTournament`, API `tournament/finish`). Works at any stage, refused while a match is live. The tournament becomes read-only (all matches freeze), leaves player dashboards and the browse list, and stays in History. (`closeTournament` still closes automatically after the last final.)
- **League** tab: top-level, empty ("coming soon"). Backend is ready: `leagues` collection / table (`id, name, season, status, createdAt`) and `tournaments.leagueId`.
- **Browse list for players**: only active tournaments (`isActive`, not closed or finished). *Active = off* is what hides a tournament whose enrolment has not opened yet.
- Apps Script: `SCHEMA_VERSION` is 8, paste the new `Code.gs`, run `setup` once (adds `category`, `leagueId`, the `Leagues` tab; old tournaments become Mix Double), then a new deployment version. Supabase: re-run `01_schema.sql`, `03_functions.sql`, `04_rls.sql`, `05_indexes.sql` (all safe to re-run), then rebuild (`node tools/build-edge.js`) and redeploy the `api` function.


## Update 13 — League module
**What it is.** A top-level *League* module with three leagues, each split into divisions of 8 players, played weekly as an Americano. Everything runs in the shared engine (`js/engine.js`), so the browser demo, Apps Script and the Supabase Edge Function behave the same. Organizer screens and the player dashboard are in `js/league.js`.

| League | Divisions | Players | Day / time | Courts (changeable) |
|---|---|---|---|---|
| League A | Div 1–3 | mixed | every Monday 6:00–10:30 PM | Court 1 & 2 |
| League B | Div 4–6 | mixed | every Monday 6:00–10:30 PM | Court 3 & 4 |
| Ladies Beginners | Div 1–3 | female only | every Sunday 7:00–10:00 PM | Court 3 & 4 |

- **League fields:** name, start date, duration (weeks), total games (race), courts, fixed weekly day and time. *Create the three leagues* makes the missing ones in one step; a custom league can also be created. A 9-week league has 9 league days per division.
- **Division times** (League A, proven by the brief): Div 3 6:00–7:30, Div 2 7:30–9:00, Div 1 9:00–10:30 (lowest level first). *Assumptions, please confirm:* League B uses the same pattern (Div 6, 5, 4); Ladies Beginners splits 7–10 PM into three 60-minute blocks, Div 3 first.
- **Weekly flow (organizer, Weekly tab):** open the league day → each division shows its 8 places with *last week's position*, **Confirm Yes/No** and a **Replacement** dropdown (all league players plus the replacement pool, with a search bar) → when everyone has an answer, **Generate Americano Matches**. Matches use the tournament module's Americano schedule (8 players = 7 rounds, 14 matches), spread over the division's courts and time slots; the court of a match or of the whole day can still be changed.
- **Game race:** the organizer sets the total (4, 5 or any number). Enter one team's games and the other team gets the rest (total 5, one team 3 → other 2). A result must add up to the total.
- **Ranking (positions 1–8 per division):** stored per week, per league and per division. A win is 3 points, a tie 1. League position = total points, then game difference, then games won, then name; the day's own order is stored too. Recomputed after every result.
- **Replacements:** a replacement for Player Y is a player X who is not already playing that division that day and does not play an overlapping division. Results and stats go to X's profile; the ranking place stays Y's. Ladies Beginners replacements must be female. Only organizers choose replacements; players answer Yes/No for themselves.
- **Visibility:** only people in a league see league data. Members see their league (all its divisions, never the replacement pool). A replacement sees their division's day once it is assigned and the matches exist. Everyone else sees nothing. Enforced in `leagueStateFor`, which Apps Script and the Edge Function apply to every response; in Postgres the league tables are readable by organizers only.
- **Player League tab:** division / league day pickers, a Yes/No confirmation card, who is playing, matches, ranking per league day, weekly stats, best partner (most wins together, then difference), totals and league history.
- **Career stats:** matches, wins, losses, ties, win rate, total games played / won / lost and leagues played, in the dashboard and in History (*League history*).
- **Not included:** promotion / relegation between divisions at the end of the league.
- **API:** `league/create, setup, update, delete, division/update, member/add|remove|move, replacement/add|remove, week/open, attendance, generate, week/courts, court, score` (all run engine actions; organizer-only except `attendance`, which a player may use for themselves) and `league/dashboard` (the caller's own league view).
- **Tests:** engine 65, league 10, Apps Script backend 32, SQL 149, API + store 26, services 20; all pass.
- Apps Script: `SCHEMA_VERSION` is 9; paste the new `Code.gs`, run `setup` once (adds 6 league tabs and 9 columns on `Leagues`), then a new deployment version. Supabase: see MIGRATION §13. Old browser demo data will not contain League A until the demo state is reset.

## Update 14 — League v2 (replacements, sub players, overall ranking) and Tournament waiting list
**League**
- **Replacements:** any league player, sub player, or player of another league can replace in any division, and a player can play his own division and replace in another the same day. The Replacement dropdown is searchable and grouped: Sub players, League players, Players of other leagues.
- **Sub players** (Divisions → *Sub Players* tab): automatically in every replacement list, never in the main ranking. They earn the points of the position they finish in, kept in a separate **Sub Ranking**. Add more at any time.
- **Points:** a division day's finishing position gives league points (superseded by Update 15: each division has its own range). Match points inside a day stay win 3 / tie 1 / loss 0.
- **Replaced players** take the last place of that day; the others move up one place (weekly ranking). For the overall ranking the first player replaced gets the last place, the second the second-last, and so on, with the points of that forced place. A league player who replaces in another division scores nothing for that match.
- **UI:** Weekly has week tabs and division tabs; Divisions has one tab per division plus Sub Players; Rankings has **Overall Ranking** and **Sub Ranking** switches and a grid: Player Name | Week 1 … Week N Points | Total Overall Points. Players see their division grid, and the overall grid (positions 1 to 24) when they are league members. Sub points are visible to organizers and the sub only.
- Ladies divisions are named "Ladies Div 1…3".

**Tournament waiting list**
- Create/edit a tournament with **Waiting List Enabled**. When capacity is full, extra players join the waiting list (ordered by enrolment time). The tournament page has a *Waiting List* tab next to Players.
- When a main player withdraws (or the organizer removes one, a user is deleted, or capacity grows) the first waiting player is promoted automatically (while registration is open), removed from the list, confirmed by an alert, and the organizer is notified.

**Data model:** `tournaments.waitingList`, new `waitingList` table `{id, tournamentId, playerIds[], at, seq}`, `leagueEntries.outAt`, `leagueRankings.{kind MEMBER|SUB|GUEST, forId, out, dayPosition, awardPosition, awardPoints, totalAward}`.
Tests: engine 65, league 17, waitlist 6, backend 33, Supabase 149 + API 27, services 20.

## Update 15 — sub player rules, per-division points, replaced-player order
- **Points ranges** (`E.LEAGUE_POINTS`, `E.leaguePointsRange`, `E.leagueAwardPoints`): League A Div 1 48 to 41, Div 2 40 to 33, Div 3 32 to 25; League B Div 4 24 to 17, Div 5 16 to 9, Div 6 8 to 1. One point less per place. The brief wrote Div 4 as "16 to 24" (nine values, overlapping Div 5); I used 17 to 24. Ladies Beginners League (v26n): Ladies Div 1 24 to 17, Div 2 16 to 9, Div 3 8 to 1. Custom leagues use the League A ranges. Main players score in the main ranking, subs in the Sub Ranking, league players replacing elsewhere score nothing.
- **Sub players belong to no division.** They exist only in the replacement list and the Sub Ranking. Assigning a sub to a division (Divisions → division tab → *Add player*, "Sub players (become main players)") makes him a normal league player and removes him from the sub list for good; he leaves the Sub Ranking, the sub points of days he already played are kept in his history. A division player cannot be added as a sub, and a main player cannot be a sub again while he is in a division.
- **Replaced players:** the replaced player takes the last place of that day, the others move up one place. With two or more out, the one whose replacement finished lower is last, the one whose replacement finished higher is second last. An absent player nobody replaced is below every replaced player; ties and days without results fall back to the time they dropped out. These forced positions give the overall points of that day.
- No database change: nothing to re-run in Supabase or Apps Script. Rebuild and redeploy the `api` function and paste the new `Code.gs` so the new engine runs there.

## Update 16 — adjusted weekly ranking (sub removed, absent at the bottom)
- `dayPosition` is the **raw** finishing order of everybody who played (subs and guests included). A **sub** is paid by his raw position, in the Sub Ranking only (Div 1: raw C, A, K, B, H, G, E, D with F absent gives K 46).
- **Main players are paid by the adjusted weekly position** (`weekPosition`): subs and replacements from other divisions are removed, everybody else moves up, absent players fill the bottom places in the order their replacements finished (higher finish = higher bottom place). Example: C 48, A 47, B 46, H 45, G 44, E 43, D 42, F 41. A replacement from another division earns nothing and only orders the absent players. Weekly points add up into the overall ranking.
- League B Div 4 is kept at 24 to 17 (the brief says 24 to 16, which is nine values for eight places; Div 5 starts at 16).
- No schema change. Rebuild and redeploy the `api` function and paste the new `Code.gs`.

## Update 17 — dashboard cards, league rounds, responsive layer
- **Player dashboard:** small cards at the top for every active tournament the player is enrolled in and every active league he plays in (name, date, status, category). They link to the tournament page / the league page. The section is hidden when there is nothing to show. A sub player sees a league card once he is assigned to a league day. (`E.leagueCardsFor`, `involvementCards` in `js/player.js`.)
- **League rounds:** matches of a division day are grouped into collapsible rounds detected from the start time (same time = same round), numbered Match 1..n over the day, on the organizer's Weekly tab and on the player's page. Unfinished rounds start open, finished ones closed; your open/closed choice survives screen refreshes.
- **Responsive:** new CSS layer at the end of `css/styles.css` (phones, small phones, tablets, phone landscape): no page-level horizontal scroll (wide tables scroll inside their box), 44px touch targets, 16px form fields (no iOS zoom), slightly smaller type on phones, safe-area padding for notches, full-width combo dropdowns, bottom-sheet popups. Checked with an automated Playwright sweep of every player and organizer page at iPhone 390x844 / 844x390, Android 360x800 / 800x360, small phone 320x640, tablet 768x1024 / 1024x768: no horizontal overflow, no script errors.
- **Setting:** `leagueForPlayers` in `js/config.js` (default `true`). Set it to `false` to show the League menu, pages and dashboard cards to organizers only.
- No backend or database change.

## Update 18 — round buttons, mobile confirmation cards, scrollable ranking, no email at registration
- **League rounds.** Each round (time slot) is a button at the top of the matches list, scrolling sideways on a phone; the active round is highlighted and only that round's matches show. The first round with an unfinished match opens by default. Same on the organizer Weekly tab and the player league page.
- **Confirmation and Divisions.** One card per player with large Yes/No buttons and a full-width searchable dropdown (bottom sheet on phones, Close button, tap outside or Esc to close, smooth scrolling). The Divisions and Sub Players tabs use the same cards.
- **Ranking tab.** Grids scroll sideways with touch momentum; player name stays pinned, nothing is cut off; smaller font on phones plus a "swipe sideways" hint.
- **config.js.** Replaced with the Supabase project settings, `leagueForPlayers: false` (League hidden from players) and an empty `sheetsUrl`. With the Supabase URL and key set, the app runs in Supabase mode.
- **Email removed.** The registration form, profile editor, profile view and Excel export no longer have an email; the backends (browser demo, Apps Script, Edge Function) no longer read or validate it. The optional `players.email` column stays in the database/sheet, unused, so no SQL needs to run and old data is untouched.
- Rebuild/redeploy: `node tools/build-edge.js`, `node tools/build-appsscript.js`; redeploy the `api` function (and paste the new `Code.gs` if you use Sheets).

## Update 19 — league waiting list, weekly promotion / demotion
- **Waiting list** (per league, Divisions tab, "Waiting List"). Separate from the divisions and the sub list; unlimited; ordered by when a player joined it. A player gets onto it only by being removed from a division or the sub list (buttons "To waiting list" / "Remove" — Remove leaves the league), or by the weekly demotion out of the bottom division. Waiting players still see the league (menu, dashboard card "Waiting list · place", page with their place), can be picked as replacements (group "Waiting list players", no league points) and what they play counts in their career statistics. The organizer promotes from the list per player ("Promote into a division") or with "Fill Div N" (next in line first).
- **Promotion / demotion** (Settings tab, "Weekly promotion and demotion"): per division how many are promoted and demoted. Defaults Div 1 0/2, Div 2 2/3, Div 3 3/4 (same for League B Div 4-6). The demotion of a division must equal the promotion of the one below (those players swap); the bottom division's demotion goes to the waiting list.
- **Mapping** (from each division's weekly ranking): 7th/8th of Div 1 become 1st/2nd of Div 2; 1st/2nd of Div 2 become 7th/8th of Div 1; 6th-8th of Div 2 become 1st-3rd of Div 3; 1st-3rd of Div 3 become 6th-8th of Div 2; the bottom 4 of Div 3 go to the bottom of the waiting list (ranking order). Div 3 is then left with free places for the organizer to refill.
- **Indicators.** Weekly ranking rows show a green ↑ (promoted) or red ↓ (demoted) once a day is finished, before the next day is opened, plus a "Promotion and demotion" summary under each division ranking. Players see the markers in their ranking too.
- **Auto-update.** Opening league day N (Weekly tab, "Open Week N") first applies the moves of day N-1 for the whole league (divisions, waiting list, start places in each division, notifications to the players). It needs day N-1 finished in every division with players; "Open without promotion / demotion" skips it. Applied once per day. Ranking points and statistics carry over: the overall grid keeps every week's points, and players now on the waiting list show as "Waiting list".
- Data: `leagueMembers.kind` WAITING + `seed`; `leagueDivisions.promote/demote`; `leagues.movedWeek`. Existing leagues keep working: defaults are filled in, and days already opened are not moved retroactively.
- Deploy: Supabase re-run `01_schema.sql`, rebuild (`node tools/build-edge.js`) and redeploy the `api` function. Apps Script: paste the new `Code.gs` and run `setup` once (SCHEMA_VERSION 11).
- **Fix (Update 19b).** After a weekly move, a division's ranking grid listed players who had moved away, so players looked duplicated (a demoted player in both Div 1 and Div 2). A division grid now lists only the players who are in the division now, once each, with all their league days. Season totals and the division position now carry across divisions (points earned before the move count), instead of restarting in the new division.
- **Fix (Update 19c): duplicate lines on the Confirm list, missed promotion.** A league-day line now has a fixed id (`le_<day>_<player>`), so a repeated or double-tapped "Open Week" can no longer create a second copy; the buttons also lock while a request runs. Duplicates already in the database are removed automatically the next time the data is read (the line with a Yes/No answer is kept). New button on an open day (Weekly tab): **"Apply and rebuild day N"** applies the promotion / demotion of the day before if it was missed (for example the day was opened before this update) and rebuilds every division's list; **"Rebuild day N"** just rebuilds the lists. Both clear that day's answers and are refused once matches exist. New column `leagues.movementWeek` (re-run `01_schema.sql`; Apps Script `setup`).

## Update 20 – League player experience (Ladies Beginners League first)

- **Weekly confirmation cards:** each division lists its players as square cards (name, Confirm Yes/No, searchable Replacement). 3 per row on desktop, 2 on tablets, 1 on phones so the dropdowns stay touch-friendly. Behaviour is unchanged.
- **Dashboard:** the league card sits at the top of the player dashboard next to the tournament card (main players, subs and the waiting list) and opens the league page.
- **Player league page:** *My league information* (current division with "Same as last week", past division, overall ranking and points), *League statistics* (matches, W/L/T, win rate, games played/won/lost, best partner) and a read-only *Past weeks* browser with only the player's own matches, results and points.
- **Subs:** own matches and sub points only; no division or overall ranking. **Waiting list:** registered in the league, no division ranking or weekly setup; matches and statistics only if played as a replacement. Enforced in `leagueStateFor`, so the server never sends other players' matches.
- **Menu:** the League menu shows for every player. Only players of the Ladies Beginners League (code `LADIES`) open the pages and see the dashboard card; everyone else sees "Stay tuned, league will be coming soon." `leagueForPlayers` in `config.js` is no longer used.
- Redeploy: Supabase `api` function and `Code.gs` (engine changed); no schema change.

## Update 21 – Promotion/demotion for every league, History, 24-hour alerts

- **Promotion / demotion (League A, B and Ladies Beginners):** the rule set is the same for all leagues. It failed when a lower division had fewer players than the upper one demotes (typical for the Ladies league while it fills up: Div 2 empty, so nothing moved). Demoted players now move down into free places; players leaving the last division still go to the waiting list. The movement is applied when the organizer opens the next week; the green ↑ / red ↓ markers show as soon as the day is finished.
- **History:** lists ongoing and past leagues and tournaments (filter All / Leagues / Tournaments), never future ones. Players see only what they took part in (member, sub/replacement, waiting list); organizers see everything. Open an item for the details (own matches, results, points).
- **League page:** "Your league history" removed; History is the only place for it.
- **Alerts:** every alert is stamped in UTC (`at`) and disappears after 24 hours (dashboard, Alerts page, unread counters). Expired rows are deleted from Supabase / the sheet whenever data is read. Optional DB sweep: `delete from public.alerts where at ~ 'Z$' and at::timestamptz < now() - interval '24 hours';`
- Redeploy: Supabase `api` function and `Code.gs`. No schema change.

## Update 22 – Organizer league section and statistics, Div Organizer, player filters

- **WhatsApp icon:** sits next to the player name (Players page too), 32 px (36 px on phones), never wraps into or over text.
- **Player filters:** Gender, Level and Preferred side next to the search box (Players, Organizers, partner search when enrolling). They combine with each other and with the text, and update instantly.
- **History:** a league whose first day is open counts as started (even before its start date). Organizers see everything and have a *My history* switch for their own player history.
- **Organizer dashboard:** a *League* filter next to All / Americano / Group Stage / Open; leagues also appear under *All*. New *Statistics* section (cards and charts) and *My statistics (as a player)* with the same numbers as any player.
- **Organizer = player:** organizers (and admins) can be added to any division, play, rank, move up and down, and have their own player view (*My player view* on the League page, *My dashboard*).
- **Div Organizer:** per league day and division, the organizer picks any league player in the Weekly tab. That player sees the day's matches on his League page and enters/saves the scores (nobody else can). Change him any time, also after the day is open.
- **Player dashboard:** *League matches* cards with round, time, court, opponents and status (Not Started / In Progress / Completed).
- Redeploy: `api` function and `Code.gs`; **schema change**: see MIGRATION.md §18 (`leagueWeeks.divOrganizerId`).

## Update 23 – Theme selection
- New **Themes** menu item (players and organizers): four preview cards (Default, Padel Pro, Ladies, Men's) showing colours, background, sample text and sample buttons. 2 cards per row on mobile, 4 on desktop.
- Tapping a card applies the theme at once (live preview) and saves it to the player profile (`players.preferredTheme`: `default | padel-pro | ladies | men`) with the toast "Theme saved successfully." **Reset to Default Theme** saves `default` ("Theme reset to default.").
- The saved theme is applied on every sign-in and on every page (dashboard, tournaments, league, history, registration, organizer screens). Signed-out pages and players who never chose one use Default. The last theme is also cached in the browser so there is no flash on reload.
- Architecture: `css/themes.css` holds one `[data-theme="..."]` block of CSS variables per theme (colours, card/button styles, shadows, borders, fonts, optional background pattern); `css/styles.css` only uses those variables. Add a theme = one more block + its key in `THEME_KEYS` (js/engine.js) + a card in `js/themes.js`.
- Engine: action `setPreferredTheme`; `normalise` gives every player a valid `preferredTheme`. Tests: `node tests/theme.test.js`.

## Update 24 – Installable app (PWA)
- `manifest.json` (standalone, portrait, black/gold, icons 192/256/384/512 + maskable), `service-worker.js` (pre-cached app shell, network-first pages, stale-while-revalidate files, cached fonts, API calls never cached, versioned caches, old caches deleted), `offline.html`, `icons/`, `splash/` (17 iOS splash screens), `js/pwa.js`.
- **Install App** menu item and page (`#/install`): Android install button (`beforeinstallprompt`), step-by-step iPhone (Safari) and Android (Chrome) instructions, "installed" state.
- iOS tags: `apple-mobile-web-app-capable`, status bar `black`, 180×180 touch icon, startup images. No scroll bounce (`overscroll-behavior`), safe-area padding in full-screen mode.
- Offline: the shell opens with no internet; for Supabase / Google Sheet modes the last snapshot is saved on the phone and shown read-only with an offline notice (cleared at sign-out).
- Updates: banner "New version available — refresh to update"; Refresh activates the new worker, drops the old cache and reloads. After changing any shell file run `node tools/build-pwa.js`.
- Organizer guide: `docs/INSTALL-APP-ORGANIZER-GUIDE.md`. Tests: `node tests/pwa.test.js`.

## Update 25 – Players menu, Supabase gallery, Halloween theme, Statistics structure
- **Players menu (all players):** browse, search and filter every player, open any Player Card (name, level, gender, side, statistics, tournaments) and tap the green WhatsApp icon. Read-only: no password reset, edit or delete for players (the card hides those buttons and the server refuses the actions). Organizers keep the full Players page (`Players` under the organizer menu).
- **Tournament gallery on Supabase Storage:** pictures go to bucket `tournament-gallery`, one folder per tournament named after it (`ladies-halloween/…`). Everyone can browse, open full size (swipe / arrows / Esc) and download; organizers upload several photos at once and delete. The old "added by link" text, Caption, Court, Album and Date fields are gone. (Google-Sheet mode cannot store files, so it keeps a single image-link field.)
- **Halloween theme** (`halloween`): pumpkin orange, black, dark purple; bats / pumpkins / moon pattern; Creepster headings; orange glow on button hover. It appears on the Themes page.
- **Organizer dashboard:** Statistics now has **All · Leagues · Tournaments**. Each view has summary cards, charts and quick access to the leagues / tournaments; All combines both.
- Tests: `node tests/v25.test.js`; server gallery tests in `supabase/tests/api.test.mjs`.

## Update 26 – League picture, Active / Closed / Leagues tabs, grouped My Games
- **League picture** (`imageUrl`, JPG/PNG): upload when creating a league and under league Settings; shown on the league list, league details, player league page and the player dashboard league card (round picture, initials fallback). The image is uploaded to storage (Supabase `images/leagues/`, Apps Script Drive) and the URL is saved on the league row.
- **Tournaments** has three tabs: **Active** (default – final not yet submitted), **Closed** (final submitted), **Leagues** (every league with its picture). The category filter keeps the chosen tab.
- **My Games** now lists your tournaments and leagues as cards (picture, name, live / upcoming / played counts). Tapping a card loads only that group's matches (Live now, Upcoming, Results). There is no "Show All".
- API: `uploadImage {kind:'league'}`, `tournaments/byStatus {status}`, `games`, `games/matches {kind,id}`; the snapshot carries `leagueDirectory` for everyone.
- Tests: `node tests/v26.test.js`.

## Update 26b – Americano Test Tournament, deep delete, Create Game
- **Test Tournament (Organizer Only):** a toggle on Create tournament (Americano only; field `isTestTournament`, shown as "Americano (Test Mode)"). Players cannot enroll or withdraw; only the organizer adds players (Add player / Register as Player). It is never announced, never in public lists (Tournaments tabs, history), and invisible – also by direct link and in the server snapshot – to players who were not entered. Entered players see their groups, matches (My Games), results and ranking, read-only. Otherwise it plays like a normal Americano.
- **Deep delete:** deleting a tournament removes its enrolments, groups, matches, main/plate draws and pairs, gallery pictures, alerts, waiting list and any other row that carries its id; wins, points, ranking and achievements are computed from those rows, so profiles, dashboard, My Games and rankings keep nothing. The tournament picture and gallery files are deleted from storage (Supabase) / moved to the Drive bin (Apps Script). `E.tournamentLeftovers()` proves a clean delete.
- **Create Game:** a "Create Game · Coming Soon" button next to "Hello, <name>" on the dashboard; it does nothing yet.
- API: `createTournament {isTestTournament}`, `addPlayerEntry`, `deleteTournament` (returns what was removed), `live {tid}` / `games/matches` for the matches (respect visibility). Tests: `node tests/v26b.test.js`.

## Update 26c – Create Match
Any player can create a match: **Create Match** (button next to "Hello, <name>", also under the Matches menu) → date, time, court, and where you stand (Team A, Team B, or only organise).
- **Court view** (`#/match/<id>`): blue 3D court, Team A left and Team B right, two player circles per side with initials / photo and a name tag, open places show "Open" with a +. Tap a free place to join; the creator taps it to add anyone (search) or removes players with the × on the circle. Join / leave animate. When four places are filled the match turns **Active**.
- **Share:** the match link (`#/match/<id>`, stored as `sharedLink`) can be copied or sent through WhatsApp / the phone's share sheet. Someone who is not signed in logs in and lands on the match.
- **Result:** any player of the match (or the creator / an organizer) enters the set scores on or after the match day. Submitting **locks** it: it cannot be edited or left. Only an organizer can delete a locked match.
- **Statistics (PlayerStats):** computed from the locked results, so every player is updated at once: matches, wins, losses, points (win 3, loss 1) and ranking (points, then wins, then game difference). Shown on the dashboard ("Match statistics") and in the search results.
- **Visibility:** the **Matches** page is public to every signed-in player: all matches, tabs All / Open / Active / Played / Mine, and a search by player name (history, results, court and date, plus the player's statistics). The dashboard lists a player's own matches.
- Data: `playerMatches { id, date, time, courtId, teamA[], teamB[], result, winner, gamesA, gamesB, createdBy, createdAt, sharedLink, isLocked, lockedAt, lockedBy }`; MatchEnrollment (`match_id, player_id, team_side`) is `matchEnrollments()` over teamA / teamB.
- API: actions `createPlayerMatch`, `joinPlayerMatch`, `assignMatchPlayer`, `leavePlayerMatch`, `updatePlayerMatch`, `submitMatchResult`, `deletePlayerMatch`; reads `pmatches/list {q, playerId, status}`, `pmatches/get {id}`, `pmatches/stats {playerId}`.
- Tests: `node tests/v26c.test.js`.

## Update 26d – player pop-up, singles, Individual Matches, result blocks, invite flow
- **Player search pop-up** replaces the dropdown: search by name or phone (3+ digits, server-side – phones are never returned), avatar + name + **Select**, fade in/out, bottom sheet on mobile, results update as you type. Players already in the match are left out.
- **Singles (1 v 1)** is a new match type next to Doubles (`type` = `TEAM` / `INDIVIDUAL`). History → **Individual Matches** tab (`#/history?k=individual`).
- **Player visuals:** round picture + clickable name (opens the player profile) on the Dashboard, Matches, search results and History.
- **Result blocks:** up to three stacked blocks (Result 1/2/3), centred; green = set won, red = set lost from the viewer's side (non-participants see the winner's side). Winner/loser sides coloured green/red.
- **Share link:** registered user opens it and taps an open place → auto-filled. Logged-out visitor → Create Account (invite banner, Sign in link) → back to the match after login → taps a place.
- **Data:** `playerMatches` gains `type`, `resultBlocks`, `winnerId`, `loserId` (doubles: the two ids joined by a comma). MatchHistory is computed (`matchHistoryRows`, `pmatches/history`). New endpoints `pmatches/players`, `pmatches/history`, `pmatches/invite` (public).

## Update 26e – career match statistics, one-game dashboard, match filters
- **Career statistics** now start with Matches, Wins, Losses, Sets won, Sets lost and Win rate (Wins / Matches x 100, rounded down). Every Create Match result, tournament match and league match counts, and the numbers change the moment a result is saved. Tournament and league matches are one scored set each (the winner takes the set); a Create Match counts every set of its result. Shown on the dashboard, Profile and the player profile pop-up.
- **Match statistics** (dashboard, player cards on the Matches page) show only those six figures, for Create Match matches.
- **Dashboard:** only the active game (all places filled, not yet played; the soonest if several), otherwise only the last completed game, with a **View All** button to the full list. A one-line note appears if you only have matches still waiting for players.
- **Match filters** (Matches page and History > Individual Matches), under *Match status*: By date (single date or range, calendar pickers), By status (All / Win / Lose) and By players (name). They combine and update as you change them. Win / Lose is judged for the player you picked, else the players the name search matched, else you.
- **API:** `pmatches/list` accepts `from`, `to`, `result` (WIN / LOSS) and `type`; new `pmatches/dashboard`; `pmatches/stats` adds `setsWon`, `setsLost`, `winRate`. No schema change.


## Update 26f – gender rules, tie, organizer matches, Show Matches, full-match alert, waiting-list add, hamburger menu
- **Tournament gender:** Men = men and ladies can register; Ladies = ladies only (a man sees "This tournament is for ladies only."); Mix = both. Enforced on self-enrolment, partner choice and when an organizer adds a player. The tournament page shows "Who can register".
- **Tie:** a Create Match with one set each (e.g. 6-3, 2-6) is a TIE: no winner, no loser. Statistics gain **Ties** (`ties` / `tieMatches`); a tie counts as a match, gives each side one set won and one lost, and 2 ranking points (win 3, loss 1). History, filters (Win / Lose / **Tie**) and the dashboard show it.
- **Organizers** create, join, play and submit matches like players; their matches appear in the dashboard, History, statistics and the match search.
- **Show Matches** button next to Create Match (dashboards) opens the open matches (soonest first): date, time, court, players, open spots and a Join button.
- **Match full:** when the last place is filled every player in the match gets the alert "Your match is now full. Get ready!" (also shown as a phone notification, see Settings).
- **League waiting list:** Divisions > Waiting List > "+ Add player to waiting list" (same picker as Sub Player). Only players enrolled in that league (division members and sub players) can be added; the list is per league.
- **Division organizer** must be enrolled in that league: "You must be enrolled in this league to be a division organizer."
- **Menu:** 3-line hamburger on the right opens a slide-in panel: Dashboard, Create Match, Show Matches, Tournaments, Leagues, History, Profile, Settings, Logout (plus a small "More" group: Alerts, My games, Players, and the organizer pages). **Settings** holds Themes, notifications, Install App and (organizers) Connection.
- **Phone notifications:** use the browser Notification API through the installed app. They appear while the app is open or running in the background; delivery with the app fully closed needs a Web Push service (not included).
- No database change. New action `addLeagueWaiting`; `pmatches/list` accepts `result=TIE`.


## Update 26g – JVT residency, organizer-only matches, three Americano draw methods, re-pairing and bracket reassignment
- **Residency.** `players.is_jvt_resident` (boolean). Only an organizer/admin changes it (Players page switch, or the Edit form on the player card; action `setResidency`). Accounts that already exist stay residents; **new sign-ups start as Non JVT** until the organizer switches them on. The player is alerted when it changes.
- **Non-JVT access.** Menu: Dashboard, Tournaments, History, My games, Settings, Logout. They can open upcoming tournaments but cannot enroll (the organizer enrolls them); they cannot be picked as a partner by players and cannot create or join matches. Pages outside this list redirect to the dashboard. Exception: a woman enrolled in the Ladies Beginner League sees the League pages.
- **Create Match / Show Matches** (replaced in 26h by `allow_players_create_match`; the 26g column `can_create_match` is no longer used) (Settings → "Create Match & Show Matches"; an admin can set it for any organizer on the Organizers page). Non-JVT players show **Non JVT** under their name in match details and in the player search.
- **Americano draw methods** (`tournaments.drawMethod`, chosen when the tournament is created or on the Draws tab until the knockout has started): *Group-Based* (default, top 50% of each group → Main), *Overall Points* (top 50% by total points → Main), *Group-Priority* (the top half of the groups → Main). Main and Plate lists are shown best first with their ranking.
- **Re-pairing** (actions `repairDraw`, `swapDrawPlayers`) and **bracket reassignment** (`reassignMatch`) are on the Draws tab → "Adjust the draw". Only matches that have not started can change; the bracket and the next rounds update at once and the affected players are alerted.
- **Redeploy.** Google Sheet: paste the new `Code.gs`, run `setup()` (schema 19 adds the columns). Supabase: run `02_upgrade_existing.sql` (or `01_schema.sql` on a new project), then `03_functions.sql` and `04_rls.sql`, and redeploy the `api` function.

## Update 26h – organizer switch for Create Match / View Matches, three ways to add a player
- **Switch.** Settings → "Enable Create Match & View Matches for Players" (`allow_players_create_match`, off by default; action `setAllowPlayersCreateMatch`). One switch for the academy: it is written on every organizer / admin row, and a newly promoted organizer inherits it. **Organizers and admins always see Create Match and View Matches.** ON: JVT residents see both on the dashboard and in the menu and may create matches. OFF: residents lose them at once (next sync). Non-JVT players never get them.
- **Players table.** `is_jvt_resident` is unchanged (organizer-only edit). Redeploy: Sheets run `setup()` (schema 20); Supabase run `02_upgrade_existing.sql` (or `01_schema.sql`), `03_functions.sql`, `04_rls.sql`, and redeploy the `api` function.
- **Add-player pop-up** (Create Match and any open place): tabs **Search players** (name or phone, picture, JVT resident / Non JVT status), **Non JVT players** (only `is_jvt_resident = false`) and **Add name** (type a name). Non-JVT and typed-in players show "Non JVT" under their name in the match.
- **Typed-in names (guests).** Stored in the match's player list as `guest:<random>:<url-encoded name>` (no new table or column). A guest has no account: no profile, no statistics row, no alerts; the match, its result and history work as usual. Names are cleaned and capped at 40 characters.

## Update 26i – new accounts start as JVT residents
- `players.is_jvt_resident` now defaults to **true** for every new account (Create Account in demo, Google Sheet and Supabase; `NEW_PLAYER_RESIDENT = true` in the engine). Only an organizer can switch a player to Non-JVT, with the **JVT Resident / Non-JVT** switch on Organizer → Players or in the player's edit form; players cannot change their own residency (the server refuses it).
- Residency still decides Create Match / View Matches (together with the organizer switch from 26h), tournaments (enrolling), leagues, the menu, and the "Non JVT" tag under a name in match details.
- Existing accounts keep their current value. No database change is needed: the column default was already true. Redeploy `Code.gs` (Sheets) or the `api` function (Supabase) so new registrations use the default.

## Update 26j – speed (Supabase `api` function)
- All tables are now read in parallel instead of one after another, and the sign-in check runs at the same time as the data read (`snapshot` and every write). Row writes of one table also go out together. No data or screen change; redeploy the `api` function to get it.

## Update 26k/26l – Residency labels, 3-tab player picker, "Top 2 + partner selection" Americano

**Players menu.** Every row shows "— JVT Resident" or "— Non-JVT Resident" next to the name (players and organizers). Organizers can change it (switch on each row / edit form); players cannot.

**Add Player popup (match creation).** Three tabs: *JVT Residents* (search filters only residents), *Non-JVT Residents* (search filters only non-residents; shown as "Non JVT" in match details) and *Add Name Manually* (typed name is stored as a Non-JVT guest). Filtering is done by the backend (`pmatches/players` takes a `scope`).

**New Americano draw method "Top 2 per group + partner selection"** (`drawMethod = TOP2`, choose it in the tournament form or on the Draws tab before any draw exists):
1. Top 2 of every group are seeded 1..8 by points (max 8 seeds).
2. Each seed picks a partner from the remaining players (seed himself on the tournament page, or the organizer on the Draws tab; "Assign the remaining partners automatically" is available).
3. Main Draw is generated with standard seeding 1v8, 4v5, 3v6, 2v7; Plate Draw gets everyone not seeded or picked.
4. "Adjust the draw": re-pair teams, reassign matches, and set court and time for each knockout match.

Picks are stored in the new `tournaments.partnerPicks` column (Sheets schema 21, Supabase `text[]`).

**Redeploy.** Sheets: paste the new `Code.gs`, run `setup()`. Supabase: run `02_upgrade_existing.sql`, `03_functions.sql`, `04_rls.sql`, redeploy the `api` function. Then upload the front-end files.

## Update 26m – League: edit confirmations after the matches exist, Regenerate Matches, organizer-only

**Edit confirmation after the matches are generated.** On the organizer's division day the Yes / No buttons and the Replacement picker now stay available after "Generate Americano Matches", until the division starts. Changing a player to No with a replacement gives the replacement every match slot of that player (same matches, partners' places, courts and times); changing the replacement or bringing the player back Yes swaps again. The replacement list is the same as before (sub players, other league players, waiting list, players of other leagues; a player of this division cannot replace in it, because they already play). Validation: the replacement must not already play in this division that day or another division at the same time, must be eligible (Ladies league: female) and cannot be the player themselves. A day where somebody is out with no replacement, or a replacement was added late, is shown as "players changed, regenerate".

**Regenerate Matches.** New button on a generated division day (with an "Allow fewer players" checkbox when somebody is out without a replacement) and a warning dialog: *"Regeneration only allowed before start time."* Allowed only while the division has not started (day + the division's start time or the first match time, whichever is earlier, compared with **Dubai time**, UTC+4, whatever the server's clock is) and no match is live or played. It deletes the day's matches, draws the Americano matches again for the players who are in, keeps the courts of the day, spreads the times over the same window, rebuilds the day's table (the overall ranking is computed from the days, so it follows) and leaves empty score placeholders (NOT_STARTED, no score). Action `regenerateLeagueMatches` (REST `league/regenerate`). Everyone gets a "Matches updated" notification.

**One layout fix.** A time slot never holds two rounds now. Before, with more courts than matches in a round (4 courts, or a day with 7 players) the generator could ask one player to play two matches at the same time.

**Organizer-only.** Editing a confirmation after generation, replacements and regeneration are organizer-only in three places: the UI shows the controls only on the organizer pages, the engine/API refuses a player (`setLeagueAttendance` after generation, `regenerateLeagueMatches`, `generateLeagueMatches`: "Only organizers can do that."), and the new SQL functions start with `league_assert_organizer()` (error 42501). Players can still view matches, rankings and live scores, and answer Yes / No for themselves while the day is open (before generation). League tables stay readable only by organizers through RLS; players read through the `api` function.

**New fields (data model).** `leagueEntries.changedBy`, `leagueEntries.changedAt` (who last changed the confirmation / replacement, and when), `leagueWeeks.regeneratedAt`, `leagueWeeks.regeneratedBy`. Sheets schema 22. The replacement's `replacement_for` is stored as `leagueRankings.forId` (the place being replaced) and as `leagueEntries.replacementId` on the dropped player's entry; the screen shows "replacing <name>".

**SQL.** `supabase/07_league_admin.sql` (run after 01 to 06): `league_week_lock`, `league_set_attendance`, `league_regenerate_week`, `league_refresh_ranking`, `league_americano`. They do in Postgres what the app actions do (the test checks that the table they produce equals the engine's), for the SQL Editor and `supabase.rpc(...)`. They do not send in-app notifications.

**Redeploy.** Sheets: paste the new `Code.gs`, run `setup()` (schema 22). Supabase: re-run `01_schema.sql` (4 new columns), run `07_league_admin.sql`, redeploy the `api` function (`node tools/build-edge.js` first). Website: hard refresh. Tests: `node tests/v26m.test.js`; `cd supabase/tests && node api.test.mjs && node run.mjs`.

## Update 26q — Americano matches: same navigation as a league day (group > round > matches > one Save)

**Applies to Americano tournaments only** (Group Stage tournaments keep their match lists). The organizer's Matches tab now works like a league day:

1. **Group buttons at the top** (a scrollable strip; one button per group, showing "3/7 rounds"; green when the group is complete). Opens on the first group that still has an open round, or the group in the link (`?group=`).
2. **Round buttons under the group**: Round 1, Round 2 ... Round 7 with Saved / Open / Waiting under each. Selecting a group shows only that group's rounds; opens on its open round (`?round=` in the link, so the browser Back button and shared links work).
3. **Only the selected round's matches** are shown, in the league layout: Team 1, score box, separator, score box, Team 2 (stacked on a phone, one line on a wide screen). The round also shows each match's number, time and court.
4. **One Save at the bottom of the round** ("Save Round N", sticky on a phone). It stays disabled until every match of the round has both scores adding up to the scoring target (typing one score fills in the other). Pressing it saves all results of the round together and moves you to the next round. A saved round is read-only in the same layout, with *Unlock to correct a score* on the last saved round. A Waiting round shows its matches read-only until the round before it is saved.

**Backend.** No new logic was needed beyond 26o/26p: `saveAmericanoRound` already checks every score before writing anything, saves rounds in order per group, and does not touch other groups; `unlockAmericanoRound` and the SQL `americano_save_round` / `americano_unlock_round` (11_americano_rounds.sql) are unchanged. **No SQL to run for this update, no data-model change.** Redeploy = upload the site files.

## Update 26p — One score layout, one Save per round (League and Americano), same round structure

**1. Match recording layout (all matches).** League matches, Americano group matches and knockout matches use one layout (`UI.scoreStack`): Team 1 name, its score box, a separator line, the Team 2 score box, Team 2 name. On a phone (up to 640 px) it is stacked top to bottom with large 52 px score boxes, a full-width line between the two boxes and a sticky full-width Save bar. On a wide screen it stays on one line as before.

**2. One Save per round (League + Americano).** The per-match buttons are gone (League: *Save result* and *Set live*; Americano: *Start / Update live / Finish*). The organizer enters every score of the round and presses **Save Round N**. The button is disabled until every match has both scores, whole numbers, adding up to the total (League: the day's race-to total; Americano: the scoring target); typing one score fills in the other. Save writes all results at once (all or nothing) and rebuilds the ranking once. A saved round is locked; the organizer can **Unlock** a round to correct a score (the ranking is recalculated without it until it is saved again). In a league, the Div Organizer of that day can also Save a round, but only the organizer unlocks. Courts are chosen in the same form and applied with the Save. Knockout matches (one match per stage, no rounds) keep their own Finish button but use the new layout.

**3. Round structure.** Americano: **Group name > Round name > matches (new layout) > Save Round**, the same as a league day (League: division tab > round tab > matches > Save Round). Later Americano rounds stay closed until the round before is saved.

**4. Backend.** New engine actions `saveLeagueRound` (organizer or the day's Div Organizer) and `unlockLeagueRound` (organizer). Validation, in order: day generated; round exists and is not already saved; for every match both scores filled, whole numbers, 0 to total, summing to the total ("Match 3: ..." says which one); only then everything is written. The old `saveLeagueMatch` stays for older clients. New SQL file `supabase/12_league_round_save.sql` (`league_save_round`, `league_unlock_round`, helpers) and `07_league_admin.sql` now has `league_rebuild_ranking_internal` (the organizer-checked `league_rebuild_ranking` wraps it); run **07 then 12** again. Americano keeps `americano_save_round` (11).

**5. Data model.** No new tables or columns. A league round is the existing `leagueMatches.round`; a locked round = all its matches `FINISHED`; unlocking sets them back to `NOT_STARTED` and keeps the scores.

**6. Redeploy.** Supabase: run `07_league_admin.sql`, then `12_league_round_save.sql`, redeploy the `api` function. Sheets backend: new `Code.gs`. Upload the site files.

## Update 26o — Americano tournaments: rounds with one Save, points ranking, two draw methods, editable teams, bracket editing, stars

**Workflow, start to finish**

1. **Groups and matches.** Create the groups (for example 4 groups of 8), then *Generate Americano matches*. Matches are split into **rounds** per group (every player partners every other player once).
2. **Rounds (Matches tab).** Each group shows its rounds, the matches under each round. The *open* round has one form: enter the score of every match (type one side, the other fills in so the two add up to the scoring target), choose a court if needed, then press **Save Round N**. There is only one Save button per round (the old Start / Update live / Finish buttons are gone for Americano group matches). **Save is disabled until every match has a valid score.** A saved round is locked; the next round opens. Organizer can *Unlock to correct a score* on the **last** saved round only (not once a later round has results, nor after the bracket exists).
3. **Ranking after the group stage.** Points: win 3, tie 1, loss 0; then game difference, games scored, name. The Draws tab opens with the **Group stage result**: the overall ranking with each player's group, place, points and where he goes (Main / Plate). It is marked *Provisional* until every round of every group is saved. The profile ranking no longer decides anything.
4. **Draw method (only two).** *Group-Based 50% Split*: the top half of every group goes to Main, the bottom half to Plate (4 groups x 8: top 4 of each group = positions 1-16 in Main, bottom 4 = 17-32 in Plate). *Overall Ranking 50% Split*: the best half of all players by total points goes to Main, the rest to Plate. It applies to every Americano tournament (Men, Ladies, Open, Mixed ...). Old tournaments saved with a removed method (Group Priority, Top 2 + partner selection, Overall Points) are read as Group-Based. Top 2 and partner selection are removed.
5. **Make teams, then edit.** *Make teams* builds the Main and Plate teams (strongest with weakest) as a **draft**. Nothing is published. Change any player in a team box: the two players swap places, so partners change; players who are in the draw but in no team show as "Not in a team" and can be swapped in. *Make the teams again* restarts, *Clear the made teams* removes them. A draft is thrown away automatically if a group score, a withdrawal or the method changes (it was made from the old table).
6. **Confirm and create the bracket.** *Confirm teams & create bracket* publishes the quarter-finals / semi-finals / final (up to 8 teams per bracket, byes for the top seeds).
7. **Edit or regenerate the bracket.** *Regenerate bracket* redraws all rounds from the confirmed teams. *Edit bracket*: choose the two teams of a match (QF1: T1 vs T8 instead of T1 vs T4; the displaced team takes the place you freed), *Swap matches* (re-order, QF1 <-> QF3), *Regenerate the semi-finals / final* (refilled from the winners of the round before). Later rounds can be changed once the round before is finished. A match that has started cannot change; once a knockout match of a draw was played the whole bracket cannot be regenerated.
8. **Stars.** Per group, the top half has a **green star** (Main) and the bottom half a **yellow star** (Plate), in the group ranking page, in the player list of the group (Groups tab) and in the organizer summary. Stars are provisional (lighter) until every match of that group is finished. With the Overall method the stars still show the group half; the summary column *Goes to* shows the real destination.

**Backend**

- Engine (browser, Apps Script, Supabase edge function, all the same code): new actions `saveAmericanoRound`, `unlockAmericanoRound`, `prepareDraftTeams`, `editDraftTeams`, `swapDraftPlayers`, `discardDraftTeams`, `regenerateBracket`, `regenerateRound`, `swapBracketMatches`; `reassignMatch` now also works in later rounds. All organizer only. `generateDraw` for Americano needs confirmed draft teams. Removed: `setPartner`, `autoPartners`.
- **Data model: no new tables or columns.** A draft is a `draws` row with `status = 'DRAFT'` (size 0) plus its `drawTeams`, and no matches. The `partnerPicks` column stays as an unused legacy column.
- **SQL: run `supabase/11_americano_rounds.sql`** (safe to run twice): `americano_group_ranking(tid)` (rank, points, difference, zone, star, final), `americano_overall_ranking(tid, method)` (position, Main / Plate), `americano_save_round(group_id, round, scores jsonb)` (organizer, all or nothing, same rules as the app) and `americano_unlock_round(group_id, round)`.

**Redeploy**

1. Supabase: run `11_americano_rounds.sql` in the SQL editor, then redeploy the `api` edge function (`supabase functions deploy api`). Google Sheet backend: paste the new `Code.gs` and redeploy the web app.
2. Upload the site files (new service worker version forces a refresh).

**Assumptions**: Save Round is organizer only (as before, players never enter Americano scores); the knockout bracket holds at most 8 teams per draw; with an odd Main zone one player sits out as before; a round's courts can be changed in the same Save.

## Update 26n — Ladies Beginner League: end-time lock, correction after the day, points 24 → 1

**1. Lock logic (start no longer locks).** A league day stays editable from the moment it opens until the **division end time** (Dubai time, UTC+4):
confirmations, replacements and *Regenerate Matches*. After the end, or when the day is finished, everything is read-only.
SQL form of the rule: `division_end_time > now`. Engine: `leagueWeekLock` / `leagueWeekEndIso`; SQL: `league_week_lock(week_id)`.
Regeneration is also refused when any match already has a result (nothing played is thrown away) — use the replacement for the players still to play.

**2. Correction after the day (organizer only).** A mistake found after the division ended (your Amira → Rima case) cannot use the normal path, which is now read-only.
The organizer opens the day → *Correct a confirmation after the day* → Yes/No + replacement. The replacement takes the player's place in **every** match (played ones too,
scores, partners, opponents and slots untouched), then the ranking of that day **and every later day** is rebuilt. Action `correctLeagueAttendance`; SQL `league_set_attendance(entry, 'NO', replacement, true)`.

**3. Replacement rules (unchanged, now applied to played matches).** A replacement from another division of the same league gets **0 points** (row kind `GUEST`);
a sub player scores in the Sub Ranking only. The player who is out is placed **last** in the division that day; with two players out, the one whose replacement finished lowest takes the last place.
Week 2 follows the existing promotion/demotion logic from the Week 1 standing. I did not add a special "7th and 6th" rule for Amira (the sentence was ambiguous): if she finishes last in Div 3 she falls under that division's *demote* count (Settings → movement). Tell me if you want a fixed rule.

**4. Points 24 → 1.** `LEAGUE_POINTS` in `js/engine.js` and `league_points_top()` in SQL: Ladies Div 1 24–17, Div 2 16–9, Div 3 8–1. League A (48–25) and League B (24–1) are unchanged. Americano scoring is untouched (win 3, tie 1, game difference, games won).
**Recalculate rankings** button (League → Rankings, organizer) = action `rebuildLeagueRankings`; SQL `league_rebuild_rankings(league_id, from_week)`.

**SQL files** (Supabase SQL Editor, in this order, all safe to repeat):
- `supabase/07_league_admin.sql` — updated: end-time lock, `league_award_points`, `league_rebuild_ranking(week)` / `league_rebuild_rankings(league, from_week)` (ranking incl. played matches), correction flag on `league_set_attendance`, regeneration guards. The old 3-argument `league_set_attendance` is dropped and replaced by the 4-argument one.
- `supabase/09_ladies_points_24_to_1.sql` — recalculates the Ladies league from Week 1 with the new table.
- `supabase/08_ladies_div3_week1_fix.sql` — the one-off: Amira → No, replacement Rima, matches updated, all rankings rebuilt. Looks players up by name, all-or-nothing, can be run twice.

**Redeploy:** Google Sheets: paste `apps-script/Code.gs` (no new columns). Supabase: run `07`, then `09`, then `08`; redeploy the `api` function (`node tools/build-edge.js` already done); hard-refresh the site.
No new columns were added in 26n. Tests: `tests/v26n.test.js`, `tests/v26m.test.js`, and the Postgres parity checks in `supabase/tests/api.test.mjs` (SQL ranking == engine ranking, including played matches, a correction and the one-off script).

## Update 26r - group court & time, group organizers, live logic, grouped lists

**What changed**
1. **Group court + start time.** Tournament > Groups tab > "Group schedule" card per group: main court, first start time, minutes per round (default 30). Round *n* starts at `start + (n-1) x minutes` (Group A 07:00 -> 07:00, 07:30, 08:00). The court applies to the whole group; matches of the same round use the next active courts, so two matches never share a court. A court changed by hand on one match is kept when the schedule is saved again. Saving also re-times matches generated later. Group Stage groups (no rounds) use the match order. A yellow warning lists court clashes. Players of the group get a notification.
2. **Group organizer.** Same card: pick any registered user (player or not). That user can save and unlock scores of **that group only** (Americano Save Round, group-stage match scores). They cannot change the schedule, other groups or the organizer. The main organizer keeps all groups. The tournament shows up for the group organizer (home: "Groups you organize"; default tab "Score").
3. **Visibility.** Every signed-in player sees all active (not closed) tournaments on the home screen, enrolled or not. Closed tournaments are only in the closed list.
4. **Live Now** = match not finished AND (status LIVE, or scheduled today and start time reached). Finished matches leave the list; refreshed every minute.
5. **Up Next** is grouped by group name (Group A: ..., Group B: ...), knockout matches by draw/round.
6. **Matches > All Matches** uses the same grouped structure.
7. **Mobile score boxes** are 56 x 56 px squares (league, tournament, Americano rounds, knockout).

**Data model** (`groups`): `courtId`, `startTime` ('HH:MM'), `roundMinutes`, `organizerId`. Engine actions: `setGroupSchedule`, `setGroupOrganizer` (organizer only); `saveAmericanoRound`, `unlockAmericanoRound`, `saveMatch`, `updateScore` accept the group organizer for their own group.

**Permissions:** organizer/admin = everything; group organizer = scores of own group; player = own matches as before.

**Redeploy**
- Supabase: run `supabase/13_group_schedule.sql` and the updated `supabase/11_americano_rounds.sql` (SQL editor), then redeploy the `api` function.
- Apps Script: paste the new `Code.gs` (the Groups sheet gets 4 new columns automatically), redeploy.
- Web: upload the files / new PWA build.

## Update 26s - several courts per group, From → To window, Halloween (Scary Edition), default theme, Live group tabs, organizer expiry

**1. Several courts per group.** Tournament > Groups > "Assign courts, time window and group organizer": every active court is a checkbox; tick 2, 3 or more per group. Data: `groups.courtIds` (array, in the order ticked; `courtId` = the first, kept for older data). The matches of a round take different courts at the same time (2 courts = 2 matches together); a round with more matches than courts takes extra time slots. The starting court rotates from slot to slot so every court is used equally. A court changed by hand on one match is kept when the schedule is saved again.

**2. From → To replaces Start Time + Minutes per round.** `groups.fromTime`, `groups.toTime`. Round length = (To − From) ÷ time slots, rounded down to whole minutes, where slots = for every round `ceil(matches in the round ÷ courts)` (Group Stage groups count as one round). The form shows the calculated length while you tick courts or type times (e.g. 7 rounds, 2 courts, 07:00–11:00 = about 34 minutes per round). A window under 5 minutes per round, a To before From, or a To without From is refused with a message. `roundMinutes` is now the calculated value (and the typed value for old groups that have no To time).

**3. Halloween (Scary Edition)** (`halloween-scary`): dark red + black, blood drips along the top bar and buttons, faint skulls / crossed bones / blood splatter on the background, a skeleton in the corner, glowing red scoreboard digits and score boxes, red-headed group tables, pulsing red live tabs. The older orange Halloween theme stays.

**4. Set as Default Theme** (Themes page, organizers/admins only; the engine refuses players). Stored in `settings` (`id = 'defaultTheme'`). Every tournament created afterwards starts with it (`tournaments.theme`); existing tournaments keep theirs. Inside a tournament, players who never picked a theme see the tournament's theme; a player's own choice always wins. Organizers can also change one tournament's theme (`setTournamentTheme`).

**5. Live tab.** One tab per group (plus Knockout once draws exist); the logged-in player's own group opens first (else the first group). Under it: **Running Now** (LIVE, or its scheduled time has come today and it is not finished), **Upcoming**, **Finished** (final scores). Each list holds the chosen group only. Links: `#/t/<id>?tab=live&lg=<groupId>&ls=running|upcoming|finished`. Page refreshes every minute so matches move between tabs by themselves.

**6. Group organizer permission lifecycle.** Assigned → can save/unlock scores of that group only → the last match of the group is saved: `groups.finishedAt` is stamped and `organizerExpiresAt = finishedAt + 20 minutes` → inside the 20 minutes he can still correct (unlocking a round reopens the group and clears the stamps) → after it he can only view (score tab shows "View only", the engine/SQL refuse with "The group is finished and the 20-minute grace period is over…"). He never could and cannot change courts, matches or group settings. The main organizer is never limited. The check is done on every action (no cron needed); the expiry job `expireGroupOrganizers` (action) / `expire_group_organizers()` (SQL) also lists the groups whose organizer lost the rights, for a scheduled call.

**APIs / actions:** `setGroupSchedule {tid, groupId, courtIds[], fromTime, toTime}` (older `courtId/startTime/roundMinutes` still accepted), `setGroupOrganizer`, `setDefaultTheme {theme}`, `setTournamentTheme {tid, theme}`, `expireGroupOrganizers`, `live {tid, groupId, status}` → `{board, groupTabs, selected:{matches, counts}}`. SQL: `set_group_schedule(group, court_ids[], from, to)`, `group_organizer_active(group)`, `expire_group_organizers()`, `set_default_theme(theme)`; `americano_save_round/unlock_round` now honour the expiry.

**Redeploy**
- Supabase: run `13_group_schedule.sql` (if not yet), updated `11_americano_rounds.sql`, then the new `14_group_courts_theme.sql`; redeploy the `api` function. Optional: schedule `select * from public.expire_group_organizers();` every 5 minutes (pg_cron).
- Apps Script: paste the new `Code.gs` (new columns on Groups and Tournaments and a new `Settings` sheet are created automatically), redeploy.
- Web: upload the files / the new PWA build.

## Update 26t - 7 matches per player, "Top 2 + Partner Selection" draw method (Men and Ladies)

**1. Match count.** Generation was already right (every player of an 8-player group gets 7 matches, checked for 4/8/12/16/24/32 players). The dashboard cut its Upcoming and Results lists at 6; that limit is gone. The dashboard now says "N matches in this tournament: X played, Y to play" and warns if the total differs from the expected group size - 1. API: `tournament/matchCounts {tid}` (per group: players, expected, min, max, per-player counts) and `dashboard.matchCounts`; `generateMatches` also returns `matchesPerPlayer`.

**2. New draw method `TOP2` - Top 2 + Partner Selection** (only Men and Ladies; Mix keeps the two other methods). Select it when creating the tournament or on the Draws tab.
1. Top 2 of every group (by Americano group points, then difference, then games scored) = the seeds. 4 groups give 8 seeds.
2. Seeds are ranked 1-8 by overall points (Top 8 ranking screen).
3. Each seed picks any partner who is not in the Top 8; a player can be chosen once. The organizer assigns partners by hand or presses "Fill the rest automatically" (strongest seed gets the weakest free player). "Clear partners" starts again.
4. Main Draw = 8 teams (seed + partner). Plate Draw = all other players (16 for 32 players) paired automatically. Teams cannot be made until all seeds have a partner. Then the existing flow: make teams, swap if needed, Confirm (Main and Plate can be generated together or each on its own).
Changing a pick or the method drops teams that were made but not confirmed. Picks are locked once the Main Draw exists.

**Data models.** No new columns: `tournaments.drawMethod = 'TOP2'`; `tournaments.partnerPicks` = `['seedId>partnerId', ...]` (partner-selection model); the top-8 ranking is computed (`topSeeds`), drafts and brackets use the existing draws tables.

**APIs** (Supabase edge function and Apps Script): `draw/top8 {tid}`, `draw/assignPartner {tid, seedId, partnerId}` (organizer; empty partnerId clears), `draw/autoPartners {tid, mode:'fill'|'clear'}` (organizer), `draw/generateMain {tid}`, `draw/generatePlate {tid}` (organizer), `tournament/matchCounts {tid}`. The generic `act` also accepts `setPartnerPick`, `autoPartnerPicks`.

**SQL.** `supabase/15_top2_draw.sql`: `americano_top_seeds(tid)`, `americano_set_partner_pick(tid, seed, partner)`, `americano_match_counts(tid)`.

**Redeploy.** Run `15_top2_draw.sql` in the Supabase SQL editor, redeploy the `api` function, upload the new site files; for Google Sheets paste the new `Code.gs` and redeploy.

## Update 26u - reset / load / rank a group by SQL
`supabase/16_group_reset_load_rank.sql`: `reset_group_matches(group_id)`, `insert_group_matches_with_results(group_id, matches jsonb)`, `recalculate_group_ranking(group_id, mode 'GOALS'|'WINS')`, `find_group_id(date, category, group)` and the table `group_rankings`. `16b_men_31oct_group_d.sql` is the one-off transaction for Men, 31 Oct 2026, Group D (run 16 first).

## Update 26v - Plate Draw "Select Partner" (manual partner assignment, Men and Ladies)
On the Draws tab of a Men or Ladies Americano tournament a **Plate Draw teams** card appears once the group stage is complete: choose **Automatic** (strongest with weakest, as before) or **Select Partner (Manual Partner Assignment)**. With Select Partner every Plate Draw player gets a **Select Partner** dropdown (eligible = the other Plate Draw players who are still free). Choosing B for A also makes A the partner of B; a player can be chosen once; choosing a new partner frees the old one. A banner lists who is still missing a partner; **Generate Plate Draw** forms the teams (strongest team = seed 1) and creates the bracket in one step. Once the Plate teams exist the selections are locked (clear the made teams to change them); the mode cannot change once the bracket exists. Works with all three draw methods (with Top 2 + Partner Selection the Plate players are known once the Top 8 have partners). Mix Double keeps automatic teams.
**Data:** `tournaments.platePartnerMode` ('AUTO'|'MANUAL'), `tournaments.platePicks` (['playerId>partnerId']); plate teams are the usual draw teams. View model `plateView`: players with partner, `missing`, `complete`, `errors`, `locked`, `canGenerate`.
**APIs:** `plate/partners {tid}` (read), `plate/mode {tid, mode}`, `plate/assignPartner {tid, playerId, partnerId}` (empty clears), `plate/clear {tid}`, `plate/generateTeams {tid}`, `plate/generateBracket {tid}`, `plate/generate {tid}` (teams + bracket). All writes are organizer only.
**SQL:** `supabase/17_plate_select_partner.sql` (two columns). **Redeploy:** run 17, redeploy the `api` function, upload the site files; for Google Sheets paste the new `Code.gs`.

**Fix (26v):** "duplicate key value violates unique constraint draws_unique" on Supabase sync. A draft draw that is replaced by the real draw (same tournament and kind, new id) is now deleted before the new row is written (`persist` in `supabase/functions/api/core.js`). Redeploy the `api` function. Covered by a redraw test in `api.test.mjs`.

## Update 26w - ranking types and Group Stage enrollment type
**Ranking Type** (tournament settings and league settings, with the explanation under every option): Standard (the old order, default), Option 1 games/points won, then match points, then difference; Option 2 match points, then games/points won, then difference; Option 3 as written in the request (same order as Option 1). Equal after that: head-to-head (net result against the others who are level), then a draw (a fixed hash of the player id, so tables never reshuffle). Used by Americano group tables, Group Stage tables, the overall order for the draws, and every league day and the overall league table. Changing the type recalculates at once (league days are rebuilt). Tables show GW / GL / +/- and the ranking line. Fields calculated per row: `gamesWon`, `gamesLost`, `matchPoints`, `gamesDifference`.
**Group Stage Enrollment Type**: Select Your Partner (Team Enrollment, fixed teams) or Individual Enrollment (organizer assigns partners). Old tournaments map from `fixedPairs`. The Pairs tab has a Partner assignment screen (Select Partner per waiting player, validation: one team per player, not yourself, enrolled players only; the team is created at once; "Generate teams for the rest automatically"). Locked once the groups exist.
**Data:** `tournaments.rankingType`, `tournaments.enrollmentType`, `leagues.rankingType`; per player row `teamId` / `partnerId` in the partner view. **SQL:** `18_ranking_enrollment.sql` (columns + `americano_group_ranking` follows the type; head-to-head is done by the api). **APIs:** `ranking/fetch {tid|leagueId}`, `ranking/type {tid|leagueId, type}`, `enrollment/type`, `enrollment/partners`, `enrollment/assignPartner`, `enrollment/generateTeams`.

## Update 26x - email capture, password e-mail, partner confirmation, No Partner, ranking names
**1. Email on next login.** Any signed-in account without an email sees a blocking pop-up ("Add your email"); only Save or Log out are possible. Any valid domain works (checked on the screen, in the engine `validateEmail`, in the API and by a database check). Saved lower-case on `players.email`. API: `act setMyEmail` / route `email/update {token,email}`. Profile has an Email form too.
**2. Forgot password.** The Forgot password screen asks for the username and e-mails the player a **new temporary password**. A stored password cannot be e-mailed back (Supabase Auth and the Sheet store only hashes), so this is the safe version of "send the password"; the mail tells the player to change it in Profile > Change password (new). Unknown usernames get the same answer (no account probing); one mail per player per minute; mail is sent first, then the password changes, so a mail failure locks nobody out. API: `forgotPassword {username}` (public), `sendPasswordEmail` / `password/sendEmail {playerId}` (`send_password_email(player_id)`: the player or an organizer; organizers also have an "Email new password" button in Players), `changePassword`. Template: `E.passwordEmail`. **Mail service:** Supabase: `supabase secrets set RESEND_API_KEY=re_xxx MAIL_FROM="JVT Padel <no-reply@your-domain>"` then redeploy `api` (without the key the screen says to ask an organizer). Google Sheet backend: uses Google `MailApp` (asks for the mail permission once when you re-deploy Code.gs).
**3. Partner confirmation (Group Stage, Team Enrollment).** Choosing a partner at enrollment sends a **request**; the chooser is "No Partner" until the partner approves. The chosen player gets an alert, a pop-up with Approve / Reject and a card on the dashboard. Approve = official team; Reject = the chooser is back to No Partner and the player is free again. A player with an open request (in or out) or in a team is locked: "Player already selected by another player." (greyed out in the list). Both choosing each other confirms at once. Organizer override: Make a pair / assign (cancels open requests), Cancel request button, Individual Enrollment unchanged. Requests end when a player withdraws or the groups are created. Data: `tournaments.partnerRequests` text[] of `fromId>toId>STATUS>time` (PENDING, APPROVED, REJECTED, CANCELLED). Status per player: `E.partnerStatusOf` = CONFIRMED / PENDING / NO_PARTNER. API: `partner/select {tid,partnerId}`, `partner/respond {tid,fromId,decision}`, organizer `cancelPartnerRequest`.
**4. No Partner.** First entry of every partner list. A player can enroll alone, pick or change the partner later (tournament page and Profile > My partner), or go back to No Partner (cancels the request).
**5. Ranking names.** Points (was Standard), Win/Draw/Loss (Option 1), Difference (Option 2), Head to Head (Option 3). Descriptions unchanged. Stored keys unchanged (STANDARD, GAMES_FIRST, POINTS_FIRST, GAMES_FIRST_3), so no data changes; the API accepts both the old keys and the new names.
**SQL:** `supabase/19_email_partner.sql` (`partnerRequests` column, email format check). **Tests:** `tests/v26x.test.js` (10), one more API test (mail, forgot, change password).

## Update 26y - "Looking for a partner" list, up to 3 requests, organizer assign / reset
Builds on 26x (it replaces the one-request-per-player rule of 26x).
**No Partner.** A player who joins a Choose-your-partner (Team Enrollment) tournament can pick **No Partner**. `partner_status = 'none'`: the player is listed in the public **Looking for a partner** list (tournament page; name, level and side only, no phone or email). Players that cannot enter the category (e.g. a man in a Ladies tournament) do not see the list. Confirmed players are not listed. Not enrolled yet? "Enroll and send request" enrolls and asks in one step.
**Requests.** Any player can press **Send Request** on someone in the list. Up to **3 active requests** per player (a 4th is refused until one is answered or cancelled); a player can receive many. The receiver gets an alert, the Approve / Reject pop-up and a dashboard card. Approve: both become `partner_status = 'confirmed'` (official team) and **every other pending request of both players is cleared** (the affected players are told). Reject: the sender is `none` again and can send new requests; the receiver stays available. A request from the other side confirms at once. Only a confirmed team locks a player: "Player already selected by another player." The list updates on the app's normal refresh (the same live refresh the rest of the app uses).
**Organizer.** Tournament > Pairs: **Looking for a partner** panel (counts, sent / received per player) with **Assign Partner**; **Confirmed teams** list with **Reset to No Partner** (dissolves the team, clears requests); pending requests list with Cancel. Pairing overrides every request; duplicate assignments are refused ("already in a pair"). Nothing changes once the groups are created.
**APIs** (both backends): `partners/available {tid}`, `partners/request {tid, receiverId}`, `partners/approve {tid, senderId}`, `partners/reject {tid, senderId}`, `partners/withdraw {tid, receiverId}`, `partners/assign {tid, playerA, playerB}` (organizer), `partners/reset {tid, playerId}` (organizer). Older `partner/select`, `partner/respond` still work.
**Data.** Requests are stored as before in `tournaments.partnerRequests` (`senderId>receiverId>STATUS>time`, one format for Supabase and Sheets). `supabase/20_partner_views.sql` adds the views `partner_requests (request_id, tournament_id, sender_id, receiver_id, status, timestamp)` and `player_partner_status (tournament_id, player_id, partner_status, partner_id, team_id)`. Removed requests are kept as `cancelled` for history (last 40 per tournament).
**Notifications:** in-app alerts. Email for requests is not sent (only the password email from 26x).
**Tests:** `tests/v26y.test.js` (7), API test for every route, SQL view test.

## Update 26z: waiting list + search, requests per tournament (tabs), UAE National Day theme

**1. Choose a partner later.** A player who joined as No Partner is `partner_status = 'none'` and is on the public **waiting list** (`waitingList: true`). When he opens the tournament he sees **Choose your partner** with two tabs: **Waiting list** (everyone marked No Partner) and **Search by name** (any player enrolled in that tournament, 2+ letters, no phone or email). Picking a player who is in a confirmed team is blocked with **"This player is already in a confirmed team."** (shown as a toast and a red banner; the same message the engine returns on every backend). Engine: `availablePartners`, `searchPartners`.
**2. Requests in tabs.** New page **Partner requests** (`#/requests/<tournament id>`, menu entry with a badge): one tab per tournament, each with requests to you and requests you sent, a status (pending / approved / rejected) and Approve / Reject / Cancel buttons. Confirming in one tournament confirms the player **only there**; requests in other tournaments stay active (each tournament keeps its own request list). Alerts for requests open the right tab. Engine: `requestsByTournament`, `requestTabs`.
**3. UAE National Day theme** (`uae-national-day`): red / green / black / white, red flag bar and green-white-black stripe under the header, skyline and falcon silhouettes in the background, themed tournament cards, buttons, champion / winner cards and the league tables and tabs. Pick it in Themes; an organizer can make it the default. Backend mapping: `E.themeConfig`, `E.themeList`, SQL table `themes`.

APIs (Supabase function and Apps Script): `partners/waiting-list` (= `partners/available`), `partners/search {tid,q}`, `partners/select {tid,partnerId}`, `partners/confirm {tid,senderId}`, `partners/reject {tid,senderId}`, `requests/by-tournament/<id>` (or `{tid}`), `requests/tabs`, `themes/list`.
SQL: run `supabase/21_waiting_requests_theme.sql` after 20: views `waiting_list`, `tournament_requests`, table `themes`, and `set_default_theme` now accepts every theme in that table.

## Update 26aa: search all players, auto-enroll on approval, duplicate-request block, richer UAE National Day theme

**1. Search all players.** The partner picker's second tab is now **Search all players**: every eligible player of the system (2+ letters; not the organizer, not non-JVT players, who the organizer enrolls by hand), enrolled or not. A player who is not enrolled yet is tagged "not enrolled yet: joins when they approve". Sending the request works as before (up to 3 active). The old enrolled-only search (`partners/search`) is kept.
**2. Auto-enroll on approval.** The not-enrolled player sees the request (alert, dashboard pop-up, Requests tab "Approve & join"). Approving enrolls him in the tournament and confirms the team in one step (`autoEnrolled: true`), then shows an **"You are in!"** confirmation. Checks at that moment: tournament open and still in registration, not full, JVT resident (or organizer), allowed gender, not already in a confirmed team (so no duplicate entry), his other requests in this tournament are cleared. Rejecting does not enroll him.
**3. Duplicate (opposite) request.** If Player1 already asked Player2, Player2 sending a request to Player1 is blocked: **"Player1 already requested to join you. Please check your Dashboard requests to approve or reject."** The app takes Player2 to the Requests tab of that tournament. This replaces 26y's "mutual request confirms at once". Same-direction duplicates were already blocked. It also covers "Enroll and send request" (no stray entry is created).
**4. UAE National Day v2.** Same key (`uae-national-day`), richer look: strong red / green / white / black plus gold, waving flag in the header, the hero and the winner cards, falcon soaring in the background, a gold Dubai skyline outline (Burj Khalifa, Burj Al Arab, Emirates Towers, Cayan, Dubai Frame), a black-to-desert-sand gradient, gold hairlines, and the partner selection screens themed. Motion respects "reduce motion". Assets: `assets/themes/uae/` (`flag-wave.svg`, `falcon.svg`, `skyline.svg`, `skyline.png`, `preview.png`), also embedded in `css/themes.css`; regenerate with `node tools/build-uae-theme.js`.

APIs: `partners/search-all {tid,q}`, `partners/request`, `partners/approve`, `partners/reject`, `theme/uae-national-day` (theme configuration, version 2). SQL: run `supabase/22_autoenroll_uae_v2.sql` (views `partner_request_flags` with `auto_enroll` and `collision`, `partner_request_collisions` which must stay empty, theme config v2).

## Update 26ab — Dashboard shows Active + Coming only; closed events live in History

- **Lifecycle**: coming = future date with nothing played; active = running / date reached; closed = finished (status `closed`, stage FINISHED). Closed → `inHistory` (computed in the engine, generated column in SQL).
- **Dashboards** (player + organizer, partner, registration, reminder/alert screens) no longer list closed tournaments or leagues; Active and Coming are separate sections.
- **History** (player and organizer): all closed events, search by name, date, category, champion/runner-up; detail shows result, rankings, teams, match scores, theme, media. "My history" keeps personal stats.
- **APIs**: `tournaments/active`, `tournaments/history`, `leagues/active`, `leagues/history`, `history/detail` (`tournaments/byStatus` kept).
- **SQL**: `supabase/23_history_visibility.sql` (run after 22): `"inHistory"` columns + views `dashboard_*`, `history_*`.
- Redeploy: run 23, redeploy `api` function, upload site, paste new `Code.gs`.

## Update 26ac — Phones always get the newest version

- `service-worker.js` now calls `skipWaiting()` on install, so a new version takes over immediately (before, it waited for a "Refresh" tap, which is why phones kept the old one).
- Own `.js/.css/.json/.html` files load **network first** (saved copy only when offline or slower than 4 s), instead of stale-while-revalidate.
- `js/pwa.js`: the page reloads itself when the new version activates, but waits while someone is typing or on a match/score screen (a small "updating when you finish" bar shows). Update checks run at start, on reopen, when back online, and every 10 minutes. The worker is registered with `updateViaCache: 'none'`.
- Always run `node tools/build-pwa.js` before uploading, and upload the whole folder.
- Phones still on the old version reload once on their own as soon as they open the app with internet.

## Update 26ad — Clickable notifications, partner tabs, cancelled events, organizer assignment

1. **Dashboard / History**: already Active + Coming only (26ab). New: a **Cancelled** tournament or league (`cancelTournament`, `cancelLeague`; organizer button "Cancel tournament" on the manage page) leaves every dashboard and stays in History with a Cancelled label. Nothing is deleted.
2. **Notifications**: every alert opens its source (`E.alertLink`, worked out from kind + tournament / match ids when shown or tapped; also used for phone push taps):
   partner request → Requests screen (pending request highlighted) · request accepted / team confirmed → Confirmed Teams tab · new tournament → registration page (or the tournament if already enrolled / closed to enrolment) · groups / draw / results / schedule → that tab · match → match page · closed event → History · organizer alerts → manage page.
   A deleted, hidden or inaccessible target is shown as "no longer available" (not a link); a general notice stays unlinked.
3. **Partner selection**: Search all players is first and selected by default, Waiting list second; switching needs no refresh.
4. **Default tab**: Groups once groups exist, otherwise Players (Confirmed Teams for choose-your-partner). Follows the real groups, so resetting returns it.
5. **Choose-your-partner tournaments** show **Confirmed Teams** and **Individual Players** instead of Players; pending requests never count as teams. Other types keep Players.
6. **View profile** chips removed from partner enrolment/search.
7. **Organizer assigns a partner** (`addPair` with `strict`): both players must be enrolled and free; the team is confirmed at once; every pending request of both players (incoming and outgoing) is cancelled and its owner notified; processed requests are kept; both players get "Pair confirmed". 
- SQL: `supabase/24_cancelled_events.sql` (run after 23).

## Update 26ae — Organizer "Assign Partner" picks from the whole platform

- **Root cause**: the Assign Partner list was built from `E.availablePartners` (players already enrolled in this tournament and waiting), and 26ad's backend check also demanded both players be enrolled. So nobody outside the tournament could be chosen.
- **Fix**: `E.assignablePartners(s, tid, playerId, q, role)` lists every platform player (organizers/admins excluded) except the player himself and anyone with a **confirmed team in this tournament** (a confirmed team elsewhere, or pending requests, do not block). The gender rule of the category still applies. API route `partners/assignable` (organizers only); the screen searches by name.
- **Backend enforcement**: `addPair` with `strict` re-checks eligibility (`assignEligibility`), refuses a full tournament, enrolls a not-yet-registered player automatically (removing him from this tournament's waiting list if he was on it), confirms the team, cancels every pending request of both players (processed ones are kept), and notifies both ("The organizer assigned your partner and enrolled you"). Other tournaments are untouched; duplicate teams/registrations are impossible.
- Normal player registration and partner-selection are unchanged. No SQL change.

## Update 26af — League delete with full data removal, division vacancies, Block Player, bracket champions, medals and crown

- **Delete player from a league** (`deleteLeaguePlayer`, organizer only; button "Delete all data" on each division card): removes the player's roster line, weekly entries, ranking lines (points, positions) and his place in that league's matches. Other players keep **exactly** the points they had (nothing is recalculated); the overall ranking is sorted by points, so everyone below moves up one place. His division place stays vacant. The old "To waiting list" / "Remove" buttons are unchanged. Other leagues of the same player are untouched.
- **Division vacancies** (`fillDivisionVacancy`): a "N places vacant" banner shows on the division; the add-player picker now has a first group "Players in other divisions". Picking one moves him (he leaves his old division, which becomes vacant) and he is a normal member, never a sub. Repeatable until every division is full. Past weekly results stay in the old division's history with the points already earned.
- **Block Player** (`setPlayerBlocked`, organizers/admins only; Players page → "Block Player"/"Unblock"): new column `players.blocked` (**run `supabase/25_block_players.sql`**; the Apps Script sheet gets the column automatically, schema 23). A blocked player cannot log in (clear message), an open session stops working, every action is refused, he cannot be enrolled, chosen or assigned as a partner, added to a league/sub list or to a match, and is hidden from partner search. His profile stays visible, with a red **Banned** label next to his name everywhere names are shown. Organizers and admins cannot be blocked. The block stays until an organizer lifts it.
- **Champion / runner-up in History** come from the bracket FINAL only (Main Draw): winner = champion, loser of the final = runner-up; group-stage positions are never used. No decided final → no champion shown. Americano (no bracket) keeps its own ranking; leagues keep their ranking.
- **Medals and crown** are computed from the finished, non-cancelled bracket tournaments (no stored counters, so they cannot drift): +1 gold per Main Draw win, +1 silver per lost final, permanent and cumulative. The **crown** sits on the picture of the winner(s) of the most recently closed tournament and moves automatically when the next one closes; medals never move. Doubles: both players of the winning team get the crown, the gold medal and the profile tiles.
- Tests: `tests/v26af.test.js` (7), API test for blocking; `supabase/tests` now include file 25.

### 26af follow-up — closed tournaments show champion, runner-up, medals and crown
Every closed tournament page (History detail, and the tournament page's champion cards) now names the Main Draw champion and runner-up from the final, as player links with their gold/silver medals, and the crown appears on the champions' pictures. Medals and crown are computed from all finished tournaments, so older closed tournaments are covered automatically; no SQL or data migration. Plate Draw cards show their own champion/runner-up the same way.

### 26af follow-up 2 — Americano too
Americano tournaments no longer list the group leaders as "Champion / Runner-up". Like every other tournament, the champion is the winner of the knockout FINAL and the runner-up its loser; an Americano that has no decided final shows "No final result was recorded". Medals and crown count Americano finals as well.

### 26af follow-up 3 — visibility of medals/crown
Profile tiles (Gold medals, Silver medals, Reigning champion) and name badges are computed in the app from the shared data, so they no longer depend on the server copy of the profile. The closed-events list shows medals next to the champion and runner-up, and a closed tournament with no champion now says why (no knockout stage / final not finished / no score / level).

### 26af follow-up 4 — version label
The menu now ends with "App version 26af-4", so you can see at once whether a phone or browser runs the latest upload. If it shows an older number (or none), close the app completely and reopen it, or clear the site data.

### 26af follow-up 5 — medal check line
Organizers see a small grey "Medal check" line on a closed tournament page that states what the medal system sees (closed, final decided, players in the winning/runner-up team, medals given). Version 26af-5.

### 26af follow-up 6 — medals for Americano draw teams (fix)
The medal check showed 0 players for the winning team: Americano knockout pairs are stored as "draw teams", which the medal code did not look at. It now uses the same team lookup as the rest of the app, so Americano champions and runners-up get their medals and the crown. Version 26af-6.

### 26af follow-up 7 — one crown per category
The crown is now held per category: the champion of the most recently closed Men, Ladies and Mix tournament each wear one (at most one holder pair per category). Medals are unchanged. Version 26af-7.

## Update 26ag — Close League, knockout size, byes, smart seeding, Confirm Bracket

Run `supabase/26_league_close_knockout.sql`, then `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify (Apps Script users: paste the new `Code.gs`; the sheet columns are added automatically, schema 24).

- **Close League** (organizer/admin, league admin page): the final overall ranking is sealed. 1st = League Champion (crown + gold), 2nd silver, 3rd bronze, stored for good in `leagues.podium`. Medals add up across leagues (shown as 🥇🥈🥉 next to names, in profile tiles and in History). The crown belongs to the latest closed league champion of each league gender; when a newer league closes it moves and earlier champions keep their gold. A league that finishes all its weeks is sealed the same way automatically.
- **Group qualification**: top 50% of each group go to the Main Draw; a group of exactly 5 sends 2 (4→2, 5→2, 6→3, 8→4).
- **Knockout stage size** (tournament form): Automatic, Semi Final (4), Quarter Final (8) or Round of 16 (16). Qualifiers per group are recalculated to fill that size (2 groups of 5 + Quarter Finals → top 4 of each, 5th eliminated). If fewer teams exist than slots, the missing places are byes.
- **Byes**: given to the best group winners first (best 1st overall, then second best, …), then best runners-up if still needed.
- **Smart seeding**: standard seeded layout; teams of the same group are placed in opposite halves and avoid meeting in round 1 whenever possible.
- **Confirm Bracket**: a new bracket is *not confirmed*. Move/swap teams (Edit bracket) or regenerate freely; press **Confirm Bracket** to lock it. Matches cannot start until it is confirmed. Unlock is possible until the first match starts. Brackets already under way count as confirmed.
- Assumptions: the crown rule "only one holder" is applied per league gender (Men/Ladies/Mixed) and tournament crowns stay per category; the swap is done with the existing selector controls (no drag-and-drop).

## Update 26ah — Mini Tournament and universal knockout sizing

No SQL changes. Deploy: `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify (Apps Script users: paste the new `Code.gs`).

- **Mini Tournament** (new tournament type): you enter the **number of teams** (2-128). The elimination bracket is generated the moment you save: 2-4 teams start at the Semi Final, 5-8 Quarter Final, 9-16 Round of 16, 17-32 Round of 32, 33-64 Round of 64, 65-128 Round of 128. Teams are entered as pairs like any fixed-pairs tournament. On the **Bracket** tab you drop any team into any slot of any round (empty first-round places become byes; a team can also go straight into a later round such as a quarter final when nothing feeds that place), or press **Auto place** (entry order or random; the top seeds rest). Moving a team onto an occupied slot swaps the two. **Confirm Bracket** needs every team placed; it locks the bracket, closes entry and lets matches start (Unlock until the first match starts).
- **Universal sizing** for Group Stage, Americano and Open: the bracket is always the next standard size for the qualified teams (up to 4 → semi final, 5-8 → quarter final, 9-16 → Round of 16, 17-32 → Round of 32 …; two qualifiers play the final). The old 8-team cap is gone. The Knockout stage size setting now also offers Round of 32 and 64.
- **Byes**: missing places become byes for the best-ranked qualified teams (group winners first, ranked globally, then the best runners-up). Example: 12 qualified, 16 bracket → top 4 rest, 8 play the Round of 16; 5 groups x 2 qualifiers → 10 teams, 6 byes (5 winners + best runner-up). Seeding keeps same-group teams apart and top seeds away from each other.
- Assumptions: a Mini Tournament has no groups, rankings or draw options; it is single-elimination with one Main Draw. Teams are real pairs of registered players (a team is "complete" when it has both players). Round Robin is not a separate type in this app; Group Stage covers it.

## Update 26ai — schedule conflicts, Mini Tournament type, Mini medals

No SQL changes. **Redeploy the backend**: `supabase functions deploy api --no-verify-jwt` (and paste the new `Code.gs` for Apps Script). A Mini Tournament that is refused with "Choose a tournament type: Americano or Group Stage" means the backend still runs the old code: the new one knows the Mini type.

- **Group schedule**: fixtures are placed in the earliest time slot that has a free court and where neither team is already playing, so a team is never in two matches at once (A-B and A-C no longer share 6:00 PM). The same check runs when a group's courts / From-To window are saved, so older tournaments are repaired by saving the group schedule again. `teamConflicts()` lists any remaining clash.
- **Mini Tournament** needs no other type: create it, enter the teams, press Auto place (or place by hand), Confirm Bracket, play.
- **Medals and crowns**: a Mini Tournament's champion and runner-up get gold and silver in the overall medal counts, but never the crown. The crown is only taken from Americano, Group Stage and Open tournaments (and the league crown); a Mini win does not move or remove it.

## Update 26aj — group matches by time, group selector, test players

No SQL changes. Upload the inner `padel-tournament-web` folder to Netlify (and `supabase functions deploy api --no-verify-jwt`; paste the new `Code.gs` for Apps Script).

- **Order**: group matches are generated, stored and listed by start time (date, time, then slot), so the earliest match is first whatever the group.
- **Group selector**: the organizer's Group matches tab and the player's Matches tab show one group at a time, chosen with the buttons at the top (Group A, B, C ...). The Live tab already worked this way.
- **Test data**: `apps-script/SeedPlayers.gs` adds 60 realistic players (first and last name, username, gender, level, password `padel`) to the Players sheet. Paste it as a new script file in the Sheet's Apps Script project, run `seedPlayers`; running it again skips names already in the sheet. `removeSeededPlayers` deletes only the rows it added (id starts with `seed_`).

## Update 26ak — group ranking rules and predefined Main / Plate bracket map

Run `supabase/27_bracket_map.sql` (adds `tournaments."bracketMap"`), then `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify. Apps Script users: paste the new `Code.gs` (schema 25, the sheet column is added automatically).

- **Group ranking** (Group Stage tables, also Americano groups): Points (win 3, draw 1, loss 0), then **Games Per Match** (games won ÷ matches played, 21 ÷ 4 = 5.25), then total games won, then the head-to-head result between the tied teams (points from the match between them; for 3+ tied teams, the points and games among them). A **G/M** column shows the ratio. The group table now decides who qualifies; the players' profile ranking is only used to break a tie across groups. League days keep their own ranking.
- **Bracket map** (Bracket tab of a Group Stage tournament, needs the groups to exist): for **Main Draw** and **Plate Draw** separately choose the size (2 to 128) and, for every slot, "1st Group A", "2nd Group B" ... or BYE. Slots 2n and 2n+1 meet in first-round match n (top slot = home). A team can sit in one slot only; the map is checked on save (rank must exist in the group).
- **Placeholders → teams**: before the groups are finished the bracket shows the placeholders. When the last group match is saved the placeholders are replaced by the real teams and the bracket is made as a **Draft**. Saving the map after the groups are finished builds it at once.
- **Draft and lock**: while a draft, use the existing swap / reassign controls to change teams; **Confirm Bracket** locks it (matches can start); **Unlock** reopens it until the first match starts. A confirmed bracket's map cannot be changed.
- A mapped kind decides which draws exist (Main only, Plate only, both). Without a map nothing changes: automatic 50% split and seeding as before.
- Assumptions: group numbers in the map follow the group names (Group A = 1); a first-round match with no team on either side blocks the draw and says which match to fix; Americano and Mini tournaments have no map.

## Update 26al — Overall Ranking tab, bracket map by ranking place, knockout size from the bracket

No SQL changes (the `bracketMap` column from 27 is reused). Deploy: `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify, paste the new `Code.gs` for Apps Script.

- **Overall Ranking tab** (organizer and player view, Group Stage tournaments): every team of every group in one table: Rank, Team, Group, MP, W, D, L, Pts, G/M (games per match) and GW (total games won). Ordered by the ranking method chosen in the tournament settings (default Points, Games Per Match, Games won, Head-to-Head). It is marked *provisional* until every group match has a result, and shows each team's Main / Plate Draw.
- **Knockout Stage Size removed** from the tournament form. The bracket map decides the size: 8 slots = Quarter Finals, 16 = Round of 16, 32 = Round of 32 (2 to 128). Without a map the number of qualified teams decides it. An old `knockoutSize` value is ignored.
- **Bracket map by Overall Ranking place**: every slot is chosen from *Open slot, BYE, Ranked 1, Ranked 2 ...* (one choice per team), in any order, for the Main and the Plate Draw separately. A place can be used once. Example: QF1 #1 v #8, QF2 #4 v #5, QF3 #2 v #7, QF4 #3 v #6. Group positions (v26ak, "1st Group A") are replaced: such saved maps must be set again.
- **Placeholders become teams** when the last group match is finished: Ranked 1 vs Ranked 8 turns into the real team names in Main and Plate, as a Draft (editable until Confirm Bracket).
- **Rules changes recalculate**: changing the ranking method in the tournament settings recomputes the Overall Ranking and rebuilds every draft bracket from the map. A bracket that is already confirmed is not touched (unlock it first, then save the settings again).
- **Seeding**: without a map the automatic split still takes the top 50% of every group, but the Main / Plate lists and the seeding order now follow the Overall Ranking.
- Assumptions: head-to-head between teams of different groups does not exist, so equal teams from different groups fall back to their group position, then the team name.

## Update 26am — Top 8 = Main Draw, Main / Plate knockout selector, knockout recorder, hidden live buttons

Run `supabase/28_knockout_recorders.sql` (adds `tournaments."koRecorders"`), then `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify. Apps Script users: paste the new `Code.gs` (schema 26, the sheet column is added automatically).

- **Overall Ranking labels**: ranks 1-8 carry a gold *Main Draw* label, every other team a *Plate Draw* label. With a bracket map the labels follow the map once the groups are finished. Without a map and with more than 8 teams the automatic split now really is Top 8 -> Main, the rest -> Plate (up to 8 teams the old per-group 50% split stays).
- **Main / Plate Knockout Draw selector** (organizer Draws tab and the player Draw tab), same look as the group selector: pick one and you see only that draw's cards, bracket and fixtures.
- **Knockout recorder**: on the Draws tab every drawn Main / Plate draw has a *Recorder* card (any registered user, notified). The recorder gets the *Enter scores* tab and a dashboard card and can enter, correct and finish the results of that draw's qualification round (its first round). Later rounds stay with the organizer.
- **Hidden controls**: Start match / Update live score, +1 home and +1 away are hidden with one CSS rule (`.live-ctl` in `css/styles.css`); markup, handlers and backend are unchanged. Delete that rule to bring them back.
- Assumption: "qualification round" = the first round of each draw.

## Update 26an — tiered Overall Ranking, Regenerate Overall Ranking, replace a team member after the groups

No SQL changes and no migration: the ranking and the replacement work on the data already stored, so existing tournaments get everything on the next deploy (`supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify, Apps Script users paste the new `Code.gs`).

- **Overall Ranking order**: all group winners first, then all 2nd places, then 3rd places and so on. Inside each level the tournament ranking rules decide (default Points, Games Per Match, Games won; head-to-head only inside a group). The Top 8 / Top 12 / Top 16 are therefore the winners, then the best runners-up, then the best 3rd places. Teams outside the qualification spots keep the same order, so every team has a rank.
- **Deterministic**: ties end on the team name and then the team id, so the same data always gives the same table.
- **Regenerate Overall Ranking** (organizer only, Overall Ranking tab): recalculates from the current results and rules and rebuilds the unconfirmed draft brackets; confirmed or started brackets are not touched.
- **Replace a player** (Pairs tab, every team, any stage until the tournament closes): the new player must be enrolled in this tournament as a single entry (not in another team, not on the waiting list). The team keeps its id, so its group, fixtures, scores and standings stay. The replaced player goes back to a single entry (still registered) and both are notified.

## Update 26ao — ranking type Points → Goal Margin → Games Won

Run `supabase/29_ranking_points_margin_games.sql` (allows the new value and teaches the Americano group ranking function the new order), then `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify. Apps Script users paste the new `Code.gs`.

- New option **Points → Goal Margin → Games Won (PTS → G/M → GW)** in the ranking choice of the tournament form (create and edit), next to the four existing types. Order: Points (win 3, draw 1, loss 0), then Goal Margin (games won − games lost), then total Games Won, then the head-to-head result, then the team name.
- It drives everything that uses the tournament ranking: group tables, the Overall Ranking, best 2nd / 3rd place selection, the Top 8 Main Draw split, bracket maps and the Standings tab. Changing the type recalculates them (unconfirmed draft brackets are rebuilt).
- Existing tournaments keep their current type (no data changes); an organizer can switch any of them on the edit screen, as with the other types.
- Goal Margin here is games won − games lost, the same value the tables show as "Diff".

## Update 26ap — recorder for the whole knockout path, locked results, knockout stage formats, Match Tiebreak

Run `supabase/30_knockout_formats.sql` (adds `tournaments."koFormats"` and `matches."setScores"`; nothing is changed or deleted), then `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify. Apps Script users paste the new `Code.gs` (schema 27, the columns are added automatically).

- **One recorder for the whole path**: the recorder of a Main / Plate draw (Draws tab → Recorder) enters the results of every knockout round of that draw, Round of 16 to the Final, without being assigned again. Their *Enter scores* tab lists all rounds.
- **Locked after submission**: when a recorder finishes a knockout match it becomes read-only for them ("Result locked, contact the Tournament Organizer"). The engine refuses a second save from the recorder. Organizers keep *Correct result* on every match.
- **Knockout Stage Match Configuration** (tournament form, create and edit): per stage (Round of 32, Round of 16, Quarter, Semi, Final) choose 1-5 sets, a Match Tiebreak and its target (default 10). One set = a plain score as before. An even number of sets always has the tiebreak (a 1-1 result is decided by it); an odd number (3, 5) with the tiebreak uses it as the deciding set. Every combination is allowed, for example R16 1 set, QF 1 set, SF and Final 2 sets + tiebreak.
- **Match Tiebreak rule**: first to the target and two points clear, no cap (10-8, 11-9, 12-10, 13-11 ...; 10-9 and 12-9 are refused).
- **Match screen follows the stage**: Set 1 only for a one-set stage; Set 1, Set 2 ... for sets stages; the *Match Tiebreak (Race to 10)* line appears by itself when the sets are level (and disappears again if a set is corrected). Sets won become the match score (2-1) and drive the bracket; the set scores are shown in the result (6-4 3-6 [12-10]).
- **Existing tournaments**: no data is touched. Until an organizer sets a format every stage is one set, exactly as before. Saving a format applies to every match not played yet (also in brackets that already exist); played matches keep their result and are not re-scored.
- Assumptions: a set only has to be a whole-number result that is not level (no 6-x validation, so short sets work); live scoring (hidden) still uses a plain score.

## Update 26aq — Qualification Draw Seeding Method and the Special Tournament Format (pools)

Run `supabase/31_special_format.sql` (new columns, allows the pool brackets, and sets the *UAE National Day* tournament to None while it has no knockout matches), then `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify. Apps Script users paste the new `Code.gs` (schema 28) and set the seeding method on the tournament edit screen.

- **Qualification Draw Seeding Method** (tournament form): *Overall Ranking* (default, what every existing tournament already does: Rank 1, Rank 2 ... Top 8 = Main Draw), *Group Ranking* (seeded by position inside each group, top half of every group plays the Main Draw) and *None (Special Tournament Format)* (no automatic qualification). It cannot change once knockout matches exist.
- **None = pools** (Draws tab): Pool 1 = Groups A-C, Pool 2 = Groups D-F by default (you can move groups between pools, rename Pool 1 / Pool 2 / the CUP / MAIN FINAL / the PLATE FINAL). Each pool qualifies the winner of every group plus the best runner-up, ranked with the tournament ranking rules.
- **Manual semi finals**: when the groups of a pool are finished, choose who plays SF1 and SF2 (the 1st v 4th, 2nd v 3rd suggestion is only a default), then *Create bracket*: SF1, SF2 and the Pool Final. It can be re-created until a pool match is played.
- **Connected brackets**: the Pool 1 final winner goes to the CUP / MAIN FINAL (home) and the runner-up to the PLATE FINAL (home); Pool 2 fills the away sides. A pool final result is refused for correction once the cup or plate final has started. The tournament closes when both finals are played (CUP champion and PLATE champion).
- Recorders, knockout formats (sets, Match Tiebreak), result locking and the selector tabs work for the pools and finals too. Players see Pool 1 / Pool 2 / CUP / PLATE tabs on the Draw tab.

## Update 26ar — Group Ranking shows group places (1st Group A, 2nd Group A ...) and applies to existing tournaments

No SQL changes. Deploy: `supabase functions deploy api --no-verify-jwt`, upload the inner `padel-tournament-web` folder to Netlify, Apps Script users paste the new `Code.gs`.

- With **Qualification Draw Seeding Method = Group Ranking** the Overall Ranking tab (organizer and players) now lists the teams group by group as **1st Group A, 2nd Group A, 1st Group B, 2nd Group B ...** (column *Seed*) instead of Rank 1, Rank 2. Main / Plate labels follow the top half of every group.
- The **bracket map** dropdowns offer those group places (1st Group A, 2nd Group B ...) instead of "Ranked n"; once the groups finish they become the real teams.
- **Switching the method on an existing tournament** now takes effect at once: its bracket map is converted (Ranked 3 becomes the group place of that team, and back; places that cannot be matched before the groups finish become open slots), draft brackets are rebuilt, and the tables relabel. The method can be changed until a bracket is confirmed or a knockout match has started.

## Update 26as — ranking type PTS → G/M → +/- AVG, Refresh Overall Ranking

- **New ranking type "Points → G/M → +/- Average (PTS → G/M → +/- AVG)"** replaces "Points → Goal Margin → Games Won". Order: 1. **Points per match played** (match points ÷ matches played, so a team that has played fewer matches is not ranked below teams that played more: 3 pts in 1 match = 9 in 3 = 12 in 4; with equal matches it is the same as total points), 2. **G/M = average games won per match** (games won ÷ matches played), 3. **+/- AVG = total +/- (games won − games lost) ÷ matches played** (17 ÷ 3 = 5.67 beats 21 ÷ 4 = 5.25), 4. total games won, then head-to-head. It is used by the group tables, the Overall Ranking, best 2nd / 3rd selection, qualification and the Americano group tables, which show G/M and +/- AVG columns for this type.
- **Existing tournaments / leagues** that used the old type (`POINTS_MARGIN_GAMES`) are moved to the new one automatically (in the app on load, and in the database by `supabase/34_ranking_points_margin_avg.sql`). The old key is still accepted and means the new type.
- **Refresh Overall Ranking** (was "Regenerate Overall Ranking"): recalculates the ranking and, in the same step, rebuilds the unconfirmed Main / Plate bracket drafts and placeholders. Changing the ranking type from the tournament settings does the same. Every screen re-renders at once; confirmed brackets and played matches never change.
- Redeploy: run `supabase/34_ranking_points_margin_avg.sql` in the SQL editor, redeploy the `api` edge function, upload the inner `padel-tournament-web` folder to Netlify. (Apps Script users: paste the new `apps-script/Code.gs`.)
- One-off data fixes for the LADIES 28 Nov tournament: `supabase/32_*.sql` and `33_*.sql` (not part of the normal upgrade order).

## Update 26at — fixed ranks in the Overall Ranking (special exception)

- **Overall Ranking tab → "Fix a team at a rank (special exception)"** (organizer only): a team gets exactly that rank whatever its results; every other team keeps the normal order and closes the gaps. The row shows a "Fixed rank" tag; Clear returns the team to its calculated rank. Unconfirmed Main / Plate drafts follow at once; use Regenerate bracket for a confirmed one — the bracket and the Top 8 / Plate split use the fixed ranks.
- New column `tournaments."rankOverrides"` (`supabase/35_rank_overrides.sql`, Apps Script schema 29).
- One-off script `supabase/36_fixed_ranks_gaurav_ahmed.sql`: Gaurav B. / Liam K. → 13, Ahmed S. / Namit G. → 14 (finds the tournament that has both teams, or set `t_name`).
- Redeploy: run 35 then 36 in the SQL editor, redeploy the `api` edge function, upload the inner folder to Netlify (Apps Script: paste the new `Code.gs`).

## Update 26au — AI Prompt File: schedule and draw generation

**Matches (Matches tab, after the groups exist, before any result):** *Generate Matches Using AI Prompt File*. Upload a `.md` file or paste the instructions (rest times, court reservations, which group starts first, VIP times ...), press **Analyze with AI**, check what the AI understood, press **Preview Generated Schedule**, then **Generate Schedule**. The result replaces the group matches and is published like the normal schedule.

**Draws (Draw tab):** *Draw Creation Mode* — **Follow Tournament Settings** (as before) or **Follow AI Prompt File** (upload / paste, **Analyze Draw Logic**, **Preview Bracket**, **Generate Draw**). The AI proposes the Main and Plate bracket (who sits in which slot, byes) and the time and court of every round. It needs the final group results. The result is saved as a normal **draft** bracket; you still press Confirm Bracket.

**Safety rules (checked by the app, not by the AI):** only enrolled teams and real courts are accepted. Similar names (order, case, one player's name) are matched to the real team and listed under "Names matched"; unknown teams/courts, wrong groups, a team or court booked twice, a final before its semi finals can finish — are shown as problems and block **Generate**. Rest time, unscheduled pairings and automatic times that clash are shown as warnings. The plan is checked again on the server when you approve. Nothing is saved before you approve.

**Setup (Supabase only):**
1. `supabase secrets set ANTHROPIC_API_KEY=sk-ant-...` (optional `AI_MODEL=claude-sonnet-5-5`).
2. Redeploy the function: `supabase functions deploy api`.
3. Upload the inner `padel-tournament-web` folder to Netlify.
No SQL change. Without the key the AI buttons show "not switched on". Demo and Google Sheet modes do not have the AI planner. The tournament's team/player names, group names and courts (and your instructions) are sent to the AI service while it analyzes; nothing else.

## Update 26av — hidden Test Players and Registration Approval

**Test players (Supabase):** run `supabase/37_test_players_approval.sql`, then `supabase/38_seed_test_players.sql`. This adds 32 test players (28 men, 4 women so Ladies tournaments can be tested). Username = `firstname.lastname` (for example `ahmed.hassan`), password `123456`. They are flagged `is_test_player` and are approved and active.
- Players never see them: not in search, partner pick-lists, the player list or any counter, statistic, export or report. Organizers see them with **Show Real Players / Show Test Players / Show All Players** on the Players tab.
- Adding teams: **Player Source** (Search Registered Players / Search Test Players) on the Pairs screen and in Assign Partner. Mixed teams (test + real) work. The server ignores the source for non-organizers.
- A test player an organizer put in a team still shows by name inside that tournament's team lists (the tournament would not make sense otherwise); nowhere else.
- To remove them all: `delete from public.players where is_test_player;`.
- Demo mode creates the same 32 players automatically (same password).

**Registration approval:** a new account is created `is_approved = false` (status PENDING) and cannot log in. The login says: *"Your account is still inactive. Please contact the organizer for support."* (A rejected account sees *"Your registration was not approved. Please contact the organizer for support."*) A session that was open before is stopped at once too.
- Organizers get a **New Registration Request** alert (name, email, mobile, date) with **Approve / Reject / Open Profile**.
- **Registrations** page (menu): counters Pending / Approved / Rejected, the list with **Approve, Reject, View Details**, and the approval history.
- Approve sets `is_approved`, `approved_by`, `approved_at` and the player can log in immediately. Reject can be reversed by approving later.
- Audit log: every approve / reject is stored in `"approvalLog"` (organizer name, time, action, player name).
- **Every account that exists when you run 37 stays approved**, so nobody is locked out. Organizers and admins never need approval.
- Google Sheet backend: the same columns and an `ApprovalLog` tab are added automatically (schema 30); empty cells count as approved.

Columns: `is_test_player`, `is_approved`, `approval_status` (PENDING / APPROVED / REJECTED), `approved_by` (organizer id), `approved_at` (UTC text). The players table is also protected in the database: other players cannot read pending or test rows directly.

Deploy: run the two SQL files, redeploy the function (`supabase functions deploy api`), upload the inner folder to Netlify.

## Update 26aw — user text and picture links made safe on every page

Security fix, nothing changes for normal data.
- **Division names** in the note under the league ranking grid ("Points by finishing position…") are now escaped. Before, a division name containing HTML would have been run as code on the league Rankings tab.
- **Picture and link addresses** (profile photos, league and tournament pictures, gallery and event photos, upload previews, the tournament WhatsApp group button) now go through `UI.safeImg` / `UI.safeLink`. Only `http(s)://`, `data:image/...` and `blob:` pictures and `http(s)://` links are used; anything else shows the initials / default banner, or hides the WhatsApp button. This matters because players can write their own `photoUrl` straight to Supabase, skipping the app's checks.
- New test `tests/v26aw.test.js`: renders the league pages with hostile names, checks the two helpers, and fails if a new `<img src>` skips `UI.safeImg`.
- Audit details and the browser crawl used to check every page: `escaping-audit/` in the project files.

Deploy: upload the inner folder to Netlify. No SQL or edge-function change.

## Update 26bp — SMM_TOKEN_KEY accepts any long random secret

Settings kept saying "Add these secrets to the smm function: SMM_TOKEN_KEY" when the secret was set but was not exactly 32 bytes in base64 or 64 hex characters (for example a 40-character random string). Now:
- `SMM_TOKEN_KEY` works as 64 hex characters, base64 or base64url of 32 bytes (unchanged, so a key already in use keeps working), **or any secret of at least 32 characters** (turned into the 32-byte key with SHA-256). Quotes and spaces around it are ignored.
- When it is set but shorter than 32 characters, Settings says so ("it is set but too short") instead of calling it missing.
- `docs/SOCIAL_INSTAGRAM.md`: how to choose the key without OpenSSL, and that the function needs redeploying after changing secrets.
- Test in `supabase/tests/api.test.mjs`. Nothing else changed.

Deploy: `supabase functions deploy smm --no-verify-jwt`. No SQL, no Netlify change.

## Update 26bo — Instagram connection through Facebook Login for Business

JVT's Meta app only offers Facebook Login for Business (no "Instagram Login" with its own app ID and secret), so the Social Media Manager's Instagram connection now signs in with Facebook. Publishing, approvals, the encrypted token, the schedule and every other part of the app are unchanged.
- **Sign-in**: Settings > Connect Instagram opens Facebook's dialog with the login configuration (`config_id`); the server swaps the code for a long-lived token on `graph.facebook.com`, checks that `instagram_basic` and `instagram_content_publish` were granted, and finds the Instagram account from the assets granted in the login (`debug_token`), or else through the admin's Facebook Pages (`me/accounts`).
- **Publishing** calls the same endpoints (media containers, status, `media_publish`, permalink, `content_publishing_limit`) on `graph.facebook.com`.
- **Renewal**: the token is exchanged again in its last 10 days; the expiry shown is the earlier of Meta's token expiry and its 90-day data-access limit, so an admin reconnects about every two months.
- **New secrets** (in the `smm` function): `SMM_META_APP_ID`, `SMM_META_APP_SECRET` (App settings > Basic), `SMM_META_CONFIG_ID` (Facebook Login for Business > Configurations), optional `SMM_IG_USER_ID`. The 26bm names `SMM_IG_APP_ID` / `SMM_IG_APP_SECRET` still work as a fallback.
- `docs/SOCIAL_INSTAGRAM.md` rewritten for this setup, with a table of which value goes in which secret.
- Tests: the fake Meta in `supabase/tests/api.test.mjs` now speaks the Facebook Login flow (plus a test for the Pages fallback, the account choice and renewal); new `tests/v26bo.test.js`.

Deploy: `supabase functions deploy smm --no-verify-jwt` and set the secrets above. No SQL, no Netlify change needed (the browser text in `js/social.js` changed slightly, so uploading the site is optional).

## Update 26bn — Privacy Policy and Data Deletion pages

Two public pages for Meta (Facebook/Instagram) App Review. They open without signing in and without JavaScript, so Meta's checker can read them. Tournaments, leagues, players and the Social Media Manager are unchanged.
- **`/privacy-policy`** (`privacy-policy.html`): Privacy Policy, last updated 7 December 2026, with your text: information collected, use, Instagram permissions, protection, third parties, retention, user rights, contact support@jvtpadel.com.
- **`/data-deletion`** (`data-deletion.html`): Data Deletion Instructions: how to ask (email support@jvtpadel.com), what is deleted, 30-day processing, revoking Instagram access.
- Same black and gold look as the app (its theme CSS plus `css/legal.css`), the saved theme (light and the others) applies, responsive, printable. Each page has its own title, meta description, canonical address on jvtpadel.com, and a header and footer linking the two pages.
- `netlify.toml` serves the clean addresses (with or without a trailing slash); the service worker leaves these pages alone, so the app's offline copy is never replaced by them.
- Links in the app: under the sign-in form and a new **Privacy and your data** card in Settings.
- `docs/SOCIAL_INSTAGRAM.md`: where to enter the two addresses in the Meta app.
- New test `tests/v26bn.test.js`.

Deploy: upload the inner folder to Netlify. No SQL or edge-function change. Then in the Meta app (App settings > Basic) enter `https://jvtpadel.com/privacy-policy` and `https://jvtpadel.com/data-deletion`.

## Update 26bm — Social Media Manager, phase 8: publishing to Instagram

Approved posts can now be published to @JVT.PAdel.Lovers through Meta's official Instagram API with Instagram Login. Nothing is published automatically and nothing without a matching approval. Tournaments, leagues and players are unchanged.
- **Connect Instagram** (admins only) in Social > Settings: Meta's own login page, then back to the app. The token is encrypted (AES-GCM, `SMM_TOKEN_KEY`) and never sent to the browser; renewed automatically before its 60 days run out. Admins can renew or disconnect; organizers see the status only.
- **Publish to Instagram** on approved posts, carousels, Reels and stories (admins and organizers, your decision 1), in the studios and the Approval Centre. The server re-checks the approval against the content fingerprint, the connection and the 24-hour publishing quota first.
- Publishing runs in steps because Instagram processes videos: the post shows **Publishing**, then **Published** with the Instagram link (and is locked against edits), or **Failed** with Instagram's reason and a retry button.
- **Publishing history** (`#/coach/social/history`): every attempt, who started it, the result and link.
- Photos must now be JPEG with an aspect ratio between 4:5 and 1.91:1 before a draft can be submitted (Instagram's rule).
- Server: new `smm` actions `ig/status`, `ig/connectUrl`, `ig/refresh`, `ig/disconnect`, `publish/now`, `publish/status`, `publish/history`, `publish/quota` and `cron/tick` (schedule secret only); players get HTTP 403. The Instagram calls live in `supabase/functions/smm/instagram.js`.
- New migration 49: `smm_instagram_account` (one row), `smm_oauth_states`, `smm_publish_log`, and the Instagram link columns on `smm_posts`. No existing app table is changed.
- Setup guide: `docs/SOCIAL_INSTAGRAM.md` (Meta app, secrets, schedule).
- New tests: `tests/v26bm.test.js`, five server tests (with a fake Instagram, no real calls) and eleven database tests.

Deploy: run `supabase/49_social_instagram.sql` (after 48); set the secrets in `docs/SOCIAL_INSTAGRAM.md`; `supabase functions deploy smm --no-verify-jwt`; add the `smm-tick` schedule; upload the inner folder to Netlify.

## Update 26bl — Social Media Manager, phase 7: Approval Centre

Nothing reaches Instagram without approval, and an approval covers exactly the content that was approved. Publishing itself arrives in phase 8. Tournaments, leagues and players are unchanged.
- **Submit for approval** at the bottom of every post, carousel, Reel and story. The server first runs the fact check again and checks the draft is complete: a caption, the right number of photos, a current rendered video, a current story picture, and no HEIC photos for Instagram.
- **Approval Centre** (`#/coach/social/approvals`): every submission with exactly what would be published (photos in order and cover, the video or story picture, caption, hashtags, alt text) and the author's note. **Approve**, **Request changes** or **Reject**; the last two need a note for the author. Below it are the approved drafts and the decision history.
- **Tied to the content fingerprint**: each submission and approval stores the draft's `content_hash`. Approving needs the fingerprint the reviewer saw (409 if the draft changed meanwhile). Any change to what would be published (caption, hashtags, alt text, photos, cover, a new video or story picture), or archiving, sends a waiting or approved draft back to Draft and records "Approval cancelled". A title change does not count.
- Admins and organizers can both decide (your decision 1). **Approval rules** in Settings: an admin can require a second person, so nobody approves their own submission.
- **Alerts**: a submission adds "Content waiting for approval" to the organizers' existing alert list, linking to the Approval Centre; it disappears once decided.
- Ready for phase 8: `publish/check` answers 409 unless the draft is approved for its current fingerprint, and a database trigger refuses to mark anything as publishing or published without a matching approval.
- Server: new `smm` actions `approval/queue`, `history`, `submit`, `approve`, `reject`, `requestChanges`, `publish/check` and the admin-only `settings/approval/set`; players get HTTP 403.
- New migration 48: table `smm_approvals` (append-only: updates and deletes are refused), the review states on `smm_posts`, the publish guard trigger and the approval rule setting. No existing app table is changed; the only engine change is the link for the new alert type.
- New tests: `tests/v26bl.test.js`, five server tests and twelve database tests.

Deploy: run `supabase/48_social_approvals.sql` (after 47); `supabase functions deploy api` and `supabase functions deploy smm --no-verify-jwt`; upload the inner folder to Netlify.

## Update 26bk — Social Media Manager, phase 6: Stories and Highlights

Instagram Stories and Highlight covers in the JVT style. Still nothing is published (approval is phase 7, Instagram phase 8). Tournaments, leagues and players are unchanged.
- **Stories** (`#/coach/social/stories`): six story types (announcement, results, winners, league update, training, recap). **Fill in from the app's facts** writes the headline and lines from the app's own records only (no AI, nothing invented); organizers can edit them. Pick a background photo from the campaign (HEIC and videos are not offered) or keep JVT black, choose JVT yellow or red for the headline, and see a live 1080x1920 preview with the logo and @JVT.PAdel.Lovers.
- **Make the picture** draws the story in the browser and saves a 1080x1920 JPEG in the private bucket. The server checks the file really is a 1080x1920 JPEG and that it was made from the saved words; if the words change afterwards, the picture is marked out of date. Every save runs the code fact check.
- **Highlights**: names up to 15 characters, a symbol and a JVT colour, the stories that belong in each, suggested highlights, and a cover picture drawn in the JVT colours.
- **Download pack**: every story picture and highlight cover with file names and the steps to add them in the Instagram app (Instagram has no API for Highlights). Links work for 24 hours.
- Server: new `smm` actions `stories/suggest`, `imageUrl`, `setImage`, `pack` and `highlights/list`, `suggest`, `create`, `update`, `archive`, `coverUrl`, `setCover`, all admin and organizer only (HTTP 403 for players). Stories are drafts (kind `STORY`) with the same content fingerprint as other drafts.
- New migration 47: `smm_posts.image_path`, kind `STORY`, table `smm_highlights` (closed to browsers). No existing app table is changed.
- New tests: `tests/v26bk.test.js` and four server tests.

Deploy: run `supabase/47_social_stories.sql` (after 46); `supabase functions deploy smm --no-verify-jwt`; upload the inner folder to Netlify.

## Update 26bj — Social Media Manager, phase 5: Post Studio and Reel Studio

Drafts of Instagram posts, carousels and Reels. Still nothing is published (approval is phase 7, Instagram phase 8). Tournaments, leagues and players are unchanged.
- **Post Studio** (`#/coach/social/post`): a photo post (one photo) or a carousel (2 to 10 photos and videos) for a campaign. Pick from the campaign's media, reorder, choose the cover, write the caption, hashtags (up to 30) and alt text, or let the AI write and rewrite them (Content Creator + Quality Controller). Instagram-style preview. Every save runs the code fact check; findings are shown and the draft is marked.
- **Reel Studio** (`#/coach/social/reel`): the **Reel Director** (Claude) plans a storyboard from the campaign's photos and videos: scenes, lengths, motion, transitions, short on-screen text, music from the library and a closing line. Organizers can ask for changes in plain words or edit the scenes by hand. The server keeps Reels between 15 and 30 seconds (2.5 s JVT end screen included), uses only the campaign's media and only licensed music, and fact-checks the on-screen text.
- **Rendering**: a new worker (`worker/smm-render/`, Node + FFmpeg) makes 1080x1920, H.264/AAC, 30 fps MP4s with the JVT end screen (logo, closing line, @JVT.PAdel.Lovers) and a cover image, and checks them with ffprobe. It runs on GitHub Actions (workflow *SMM Reel render*) or as a container job, and holds only its own secret: the `smm` function gives it signed links. If the storyboard changes after rendering, the studio says to render again.
- **Settings**: admins add **licensed music** (title, artist, mood and where the licence comes from) and the **logo** for the end screen. Organizers see the list.
- Every draft has a content fingerprint of what would be published; phase 7 ties approvals to it so an edit after approval is caught.
- Server: new `smm` actions `posts/*`, `reel/storyboard`, `reel/render`, `music/*`, `settings/logo/*` and the worker's `worker/claim`, `worker/finish` (worker secret only).
- New migration 46: tables `smm_posts`, `smm_render_jobs`, `smm_music` (closed to browsers); audio types added to the private bucket. No existing table is changed.
- New tests: `tests/v26bj.test.js`, six server tests, and `worker/smm-render/test.mjs`, which renders a sample Reel and checks it with ffprobe (CI installs FFmpeg).

Deploy: run `supabase/46_social_posts_reels.sql` (after 45); `supabase secrets set SMM_WORKER_SECRET=<random>`; `supabase functions deploy smm --no-verify-jwt`; set up the worker as described in `worker/smm-render/README.md`; upload the inner folder to Netlify.

## Update 26bi — Social Media Manager, phase 4: Media Library and AI assistant

Photos, videos and AI help for each campaign. Still nothing is posted to Instagram, and tournaments, leagues, players and the tournament gallery are unchanged.
- **Media Library** (`#/coach/social/media`): upload JPG, PNG, WebP or HEIC photos (up to 25 MB) and MP4 or MOV videos (up to 100 MB). Files go straight from the browser into a new **private** Supabase bucket `social-media` through one-time signed links; they are shown through links that expire after an hour. The browser makes a small JPEG preview and a fingerprint: an exact copy of a file already in the library is refused, a look-alike is flagged. Filter by campaign, type and archived; edit title, tags and campaign; archive and restore.
- **Campaign page**: the campaign's media, an upload button, and **Add the event's pictures** (links the tournament or league picture and the tournament gallery without copying them).
- **AI assistant** on every campaign page (Anthropic Claude, model `claude-opus-5-5` by default):
  - **Facts the AI may use**: built by the server from the app's own records with the rules engine (players taking part, final winners and final score of a finished tournament, league champion and top three, a finished league day's top three per division). Test players and guests are never named. What the app does not know becomes a **question for the organizer**; answers are saved on the campaign and count as facts.
  - **Event Analyst** (summary, highlights, story ideas), **Photo Curator** (scores the campaign's photos 0-10 and suggests cover / carousel / story / skip; it never names people), **Content Creator** (caption, hashtags and alt text for a post, carousel, story or Reel) and **Quality Controller** (a second AI read against the facts).
  - Every AI text passes a **code fact check**: player names not in this event, scores, dates, and winner or ranking words the app cannot back are listed, and the draft is marked "check before using". Drafts are not saved or published yet (Post Studio, phase 5).
  - Each AI call is logged (role, model, tokens, who) in `smm_ai_runs`; each person can use the AI 40 times an hour.
- **Dashboard**: number of photos and videos, and whether the AI is on.
- Server: new `smm` actions `media/uploadUrl`, `register`, `list`, `importEvent`, `update`, `archive` and `ai/facts`, `answer`, `analyse`, `curate`, `caption`, all admin and organizer only (HTTP 403 for players).
- New migration 45: private bucket `social-media`, tables `smm_assets` and `smm_ai_runs`, closed to browsers. No existing table is changed.
- New test `tests/v26bi.test.js` and eleven server tests with a fake AI (including one that invents a winner, which must be caught) and fake storage.

Deploy: in Supabase run `supabase/45_social_media_assets.sql` (after 44); the `smm` function uses the same `ANTHROPIC_API_KEY` secret as `api` (optional `SMM_AI_MODEL`, `SMM_AI_EFFORT`); run `supabase functions deploy smm --no-verify-jwt`; upload the inner folder to Netlify.

## Update 26bh — Social Media Manager, phase 3: dashboard and campaigns

The Dashboard and Campaigns pages of the Social Media Manager now work. Still nothing is created or published on Instagram, and tournaments, leagues and players are unchanged.
- **Campaigns** (`#/coach/social/campaigns`): a folder of Instagram work for one event. Choose a **tournament**, a **league**, a **league day**, a **training** session or a **community event**. A tournament or league campaign links to the existing record and takes its name and date from it (no copy, no duplicate events). Training and community campaigns have their own title and date. Test tournaments cannot have a campaign.
- Search and filter by title, kind and Active / Archived; edit title, date and notes (the kind is fixed); archive and restore. Every admin and organizer with access sees and edits every campaign, as they can all approve and publish.
- If a linked tournament or league is deleted, its campaign stays and says the link is gone.
- **Dashboard**: active campaigns, items waiting for approval (from phase 7), Instagram connection (from phase 8) and the five most recent campaigns.
- Server: new `smm` actions `dashboard`, `events/search`, `campaigns/list`, `get`, `create`, `update`, `archive`, all admin and organizer only (HTTP 403 for players, 422 for bad input).
- New table `smm_campaigns` (migration 44), closed to browsers. No existing table is changed.
- New test `tests/v26bh.test.js` and six server tests.

Deploy: in Supabase run `supabase/44_social_campaigns.sql` (after 43); run `supabase functions deploy smm --no-verify-jwt`; upload the inner folder to Netlify.

## Update 26bg — Social Media Manager, phase 2: menu and access control

First step of the Instagram Social Media Manager for @JVT.PAdel.Lovers (plan approved 2026-12-07). Nothing is created or published on Instagram yet; tournaments, leagues, players and sign-in are unchanged.
- **Who**: admins and organizers only, using the existing `players.role`. Organizers can create, approve and publish content (Ali's choice); Instagram connection, settings and organizer access stay with admins. Players, group organizers, knockout recorders, test, pending and blocked accounts have no access.
- **Menu**: a new "Social Media Manager" section in the side panel with Dashboard, Campaigns, Media Library, Post Studio, Reel Studio, Stories & Highlights, Approval Centre, Publishing History and Settings (`#/coach/social/...`). Only Settings works now; the other pages say which phase builds them. Hidden in demo and Google Sheet mode.
- **Access denied**: a player who types a `#/coach/social` address is sent home by the router, and the page itself shows Access denied.
- **Server**: a new edge function `smm` (`supabase/functions/smm/`) with one permission table. Every action checks the role on every call and answers with real HTTP codes: 401 not signed in, 403 wrong role, 404 unknown action, 422 bad input. The existing `api` function and the rules engine are not changed.
- **Settings**: admins can switch Social Media Manager access off and on for each organizer. Everyone with access sees the JVT brand colours.
- New tables `smm_settings` and `smm_access` (migration 43), closed to browsers (RLS, no grants). No existing table is changed.
- New test `tests/v26bg.test.js` and six server tests in `supabase/tests/api.test.mjs`. The 26bf reminder test now counts only its own tournament, so it no longer fails at certain times of day.

Deploy: in Supabase run `supabase/43_social_media.sql`; run `supabase functions deploy smm --no-verify-jwt`; upload the inner folder to Netlify. Redeploying `api` is optional: only the engine's version number changed.

## Update 26bf — WhatsApp notifications (UltraMsg)

Automatic WhatsApp messages, sent by the server, for every tournament and league event. Full guide: `docs/WHATSAPP.md`.
- **NotificationService** (`supabase/functions/api/notifications/`) with `sendRegistrationConfirmation`, `sendPartnerInvitation`, `sendPartnerAccepted`, `sendDrawReleased`, `sendMatchReminder`, `sendAttendanceConfirmation`, `sendResultsNotification`, `sendWinnerNotification`. Business logic never talks to UltraMsg: the provider is a plug-in (UltraMsg now, Meta WhatsApp Cloud API ready, a mock for tests and dry runs).
- **Triggered automatically** after every server action by comparing the data before and after it, so registrations, partner requests, draws, league days, attendance answers, scores, champions and league podiums all send messages. No engine rule changed.
- **Queue with retry**: 5 attempts with back-off (1, 5, 15, 60, 180 minutes), final errors stop at once, never sent twice. **History** in `notification_queue`, **append-only audit** in `notification_audit` (phone numbers masked).
- **Admin page** (admins only, More > WhatsApp): Connection status, Send test message, Notification logs (filter by status), Failed messages (retry one or all), Audit log, on/off switch per event, reminder lead time. Sending starts **switched off**.
- **Profile**: every player can switch their own WhatsApp messages off.
- Test tournaments, test players and guests are never messaged. Secrets live only in Supabase function secrets.
- New tests: `tests/v26bf.test.js`, the v26bf part of `supabase/tests/api.test.mjs` and the WhatsApp checks in `supabase/tests/run.mjs` (mock provider only, nothing is ever sent).

Deploy: upload the inner folder to Netlify. Run `supabase/42_whatsapp_notifications.sql`. Set the secrets `ULTRAMSG_INSTANCE_ID`, `ULTRAMSG_TOKEN`, `WHATSAPP_CRON_SECRET` (and optionally `APP_URL`), then `supabase functions deploy api`. Optional: the 5-minute pg_cron schedule in `docs/WHATSAPP.md` for reminders and retries.

## Update 26be — Admins play, league steps, statistics explained

In Ali's priority order:
1. **Admins can join any tournament as a player.** Admins now appear in every player search (Search all players, the partner dropdown search, enrolled-player search, player-match searches), in the Players page for everyone, and their player card opens for players. A player can pick an admin as partner and the admin approves like anyone; the admin joins with **Register as player** and keeps all admin rights. Organizers are still not offered in "Search all players" (unchanged).
2. **League Matches & Groups, step by step.** Division buttons (start-time order, earliest selected) > Week buttons > two big round buttons: **Matches** and **Player Confirmations**. Matches shows Round 1, Round 2 ... side by side; picking a round shows its matches with court, time, teams and score entry (Save Round as before), then the day's ranking. Player Confirmations shows the week for every division (yes / no / not answered, with links), the names still to answer, an "All / Not answered" filter, and the Yes / No / Replacement cards. Open Week and Rebuild day stay above the two buttons. Replaces the 26bd folding list.
3. **Statistics drill-down.** The "+N" after a record's names is a button: a popup (a bottom sheet on a phone) lists every holder with their value, record and the matches behind it; streak records list only the matches of the streak. `js/stats.js` adds `detail` to each record (read only).
4. **ℹ beside every statistic** (records, match records, tiles, Top 3): what it means, how it is calculated, why it matters.
5. **Red admin diamond.** Admins get a large red shining diamond (SVG, gently shining, still for reduced motion); organizers keep the blue 💎. Text-only places (pickers, score boxes) show 🔴💎. Notifications and e-mails are unchanged.
6. **Share removed** from Statistics / Facts (the page button and the per-card icons). Export PDF and Save image stay.
- New test `tests/v26be.test.js`; `tests/v26bd.test.js` and `tests/v26ba.test.js` updated for the new layout and the removed Share.

Deploy: upload the inner folder to Netlify. No SQL change. Redeploy the edge function (`supabase functions deploy api`) so the server uses the same engine.

## Update 26bd — League fixes: Total Games, division order, Matches & Groups, organizer diamond

1. **Total Games now takes effect at once.** Before, a league day kept the Total Games it had when it was opened, so changing 5 to 4 in Settings during a running week still checked scores against 5. Now saving a new Total Games updates every league day that is open or has matches (score entry, Save Round, the score boxes and "one side fills the other"). Finished days keep the total their saved scores were played to; days not opened yet already followed the league setting. No league or week reset needed.
2. **Divisions in start-time order.** League screens list divisions by start time, earliest first (Div 3 08:00, Div 2 09:00, Div 1 10:00), and open the first one by default: Matches & Groups, Divisions, Rankings, the Settings division forms and the player's division picker. Promotion, demotion and points still follow the division level (`E.divisionsOfLeague`); the display order comes from the new `E.divisionsByStartTime`. A player still opens on their own division.
3. **Matches & Groups tab** replaces the Weekly tab: Division > League week > Round, each level folds open and closed (works the same on a phone). Only the open week draws its lists and matches. Open Week / Rebuild day sit inside the open week. Divisions, Rankings, Statistics / Facts and Settings stay. `?tab=weekly` and `?tab=matches` both open it.
4. **💎 Organizer diamond** before the name of every organizer (and admin): player lists and profile links, the profile popup, league lists, attendance, replacements, league and tournament matches, teams, group lists, standings, recorder and group-organizer pickers. New helpers `UI.pn`, `UI.pnId`, `UI.pt`, `UI.teamName`, `UI.teamShort`, `UI.sideName`. Sorting, notifications and exports still use the plain name.
- New test `tests/v26bd.test.js`.

Deploy: upload the inner folder to Netlify. No SQL change. Redeploy the edge function (`supabase functions deploy api`) so the server uses the same engine.

## Update 26bc — New ladies league season opens itself

Fix: a player clicking **Ladies Beginner League Season 2** on the dashboard was taken to the closed **Ladies Beginner League Season** instead.
- Cause: a league made from the "New league" form has no preset code (`code: ''`), while the player's league page only accepted the `LADIES` preset code. Season 2 was dropped from that list, so the page fell back to the first ladies league it had: the old, closed one.
- Now a league counts for players when it is the Ladies preset **or** a ladies (`FEMALE`) league (`E.isPlayerLeague`). Used by the dashboard cards, League matches, My Games, the league page and the "league open for players" check. Mixed leagues are unchanged (still organizer only for players).
- Opening the league page without a league picked now shows the running season first (newest start date), not a closed one. The old season stays in the league picker and in History.
- Not changed: a league made from the form still has no preset code, so it pays the default ranking points (48 down) and uses "Div n" names, not the Ladies preset's 24 to 1. Tell us if Season 2 should pay the Ladies points.
- New test `tests/v26bc.test.js`.

Deploy: upload the inner folder to Netlify. No SQL change. Redeploy the edge function (`supabase functions deploy api`) so the server uses the same engine.

## Update 26bb — Statistics / Facts for old and closed events

The 26ba Statistics / Facts tab now also covers finished and closed tournaments and leagues, for the players who took part as well as organizers.
- **History, Closed events**: every closed tournament and league page has a **Summary / Statistics / Facts** switch (`#/history?e=tournament:<id>&tab=stats`). It works for every old event straight away, because the facts are worked out from the results already kept. Your own team (or you, in an Americano or a league) is outlined in gold.
- **History, My history**: each tournament and league you played has a **Statistics / Facts** button (closed events open in History, others on the event page).
- Same audience as the History page itself: anyone who can open the closed event there (hidden test tournaments stay limited to the players entered). No new data is shown: History already lists those results and rankings.
- New test `tests/v26bb.test.js`.

Deploy: upload the inner folder to Netlify. No SQL and no edge-function change.

## Update 26ba — Statistics / Facts tab

A new **Statistics / Facts** tab on every tournament page (players and organizers) and every league page (organizer league page, and a League / Statistics / Facts switch on the player's league page). On the player tournament page it replaces the old Statistics tab: your own statistics stay at the top, the event dashboard follows. Read only: no ranking, draw, schedule or stored data changes.
- **Live**: worked out in the browser from every finished result (`js/stats.js`, pure functions), so a new or corrected score changes it at once. Nothing is stored.
- **Sections**: Hall of Fame, Top 3 podiums, Fun facts, Performance Records, Winning Streaks, Match Records (drawn as a court with the score on the net), Event Milestones, Special Awards, Advanced Insights, Event Analytics with bar charts (game difference, margins of victory, games per match by group).
- **Filters**: Group (Division in leagues), Team (Player in Americano and leagues; shows a spotlight card with their record and the records they hold), Stage (Group Stage, Qualification, Main Draw, Plate Draw, Knockout; League day in leagues).
- **Export and share**: Export PDF (prints only this tab), Save image (a 1080x1350 black and gold card with the headline records and three fun facts; shared directly on phones that allow it), Share on every record and fact (phone share sheet, otherwise copied to the clipboard).
- **Gold styling** for record breakers, a soft shine on gold cards and entrance animations when the tab or a filter is opened (off with reduced motion, never on the live refresh). The viewer's own team / player is outlined in gold.
- **Honest empty states**: the data has no match start/finish times, no time a result was entered and no game-by-game order, so Longest / Fastest Match, Average Match Duration, First / Last Result Entered and Most Consecutive Games Won show a quiet "not recorded" card. Giant Killer, Expected vs Actual Champion, Best Performance Relative to Seed and Over/Underperforming need player rankings (seeds) and fall back when players have none. Comeback (won after losing the first set) needs knockout matches played in sets. The tab lists every card that fell back and why.
- Definitions worth knowing: "Highest Scoring Match" = most games (or points) reached by one side; "Most Total Games" = both sides together, sets added up; a match tiebreak counts as one game. "First / Last Match Played" and "First / Last Qualification" follow the schedule (date and time). "Most Improved" compares the table at halfway with the final table. Opponent strength = the opponent's win share in the view.
- New files `js/stats.js`, `js/facts.js`; new test `tests/v26ba.test.js` (the version checks in v26au-v26ay accept 26b*).

Deploy: upload the inner folder to Netlify. No SQL and no edge-function change (`supabase functions deploy api` not needed). If 26ay / 26az are not live yet, they go live with it.

## Update 26az — padel look

The 26ay layout and colours, made to feel like padel. Look only: rankings, draws, scheduling and every other rule are unchanged.
- **Padel icons** in the bottom bar and top tabs: a court for Home / Dashboard, a ball for Live, a podium for Rankings, a scoreboard for Results, a racket for Players.
- **Racket-and-ball mark** beside the JVT wordmark; crossed rackets over a court on empty pages.
- **A padel court drawn faintly behind every page** (Default and Light themes; the other themes keep their own backgrounds), and a thin "glass wall" highlight on cards.
- **Your next match** on Home is drawn as a court: your side, the net with the score, the opponents.
- **Scores look like a court-side scoreboard**; live markers, winners in brackets and section titles carry a padel ball; the line between two teams in a bracket is the net.
- New test `tests/v26az.test.js`.

Deploy: upload the inner folder to Netlify. No SQL or edge-function change since 26ay (if 26ay is not live yet, follow its steps first).

## Update 26ay — design D layout in black and gold

Design D's structure, dressed in Concept A's black and gold, with Concept C's match and bracket parts. Rankings, draws, scheduling and every other rule are unchanged.
- **Default theme is black and gold again** (Cormorant Garamond headings, Inter text, gold accents). The 26ax light look is now the **Light** theme (Settings › Themes); the UAE and other themes are unchanged. Anyone who picked Black & Gold in 26ax moves to Default automatically.
- **Phones, bottom bar**: Players: Home · Events · Live · Rankings · Me (non-JVT players: My games instead of Live / Rankings, as before). Organizers: Dashboard · Events · Results · Players · More.
- **Desktop**: the same sections as tabs in the top bar; pages are wider (1200px) so cards run in 2 to 3 columns.
- **Rankings page** (`#/rankings`): pick a tournament in play and see its Overall Ranking and group tables, live. JVT residents and organizers.
- **Results page** (`#/results`, organizers): live matches, matches waiting for a score and the next ones, each with the usual score editor. The "Results to enter" card on the dashboard and the badge on the Results tab count them.
- **Home**: an "Enter result" task card for group organizers and knockout recorders, next to the next-match and partner-request cards.
- **Matches and brackets**: bold score chips (gold when live), a red LIVE marker, and Main / Plate bracket columns with uppercase round headings.
- New test `tests/v26ay.test.js`.

Deploy: in Supabase run `supabase/40_theme_black_gold.sql` (if 26ax's was not run yet) and then `supabase/41_theme_default_dark_light.sql`; run `supabase functions deploy api` (the engine's theme list changed); upload the inner folder to Netlify.

## Update 26ax — design D "Mobile First"

New look for the whole app, chosen from four design concepts. Rankings, draws, scheduling and every other rule are unchanged.
- **New Default theme**: warm off-white pages, white cards, black buttons and gold accents, Manrope type, larger rounded cards. Everyone on the Default theme gets it at once.
- **Black & Gold** stays as a theme (Settings › Themes) for members who prefer the dark look. The other themes are unchanged.
- **Phones**: a floating bottom bar replaces the hamburger menu. Players: Home · Events · Live · My games · Me. Organizers: Dashboard · Events · Live · Players · More. Me / More opens the side panel with alerts, profile, history, settings and logout. Buttons and fields are larger for thumbs.
- **Desktop and tablet**: the same sections as tabs in the top bar; the menu button opens the side panel.
- **Live page** (`#/live`): every live match of the tournaments you can see, plus your own next matches. JVT residents and organizers.
- **Home**: a "next match" card at the top (the live one, else the next) with one Open match button.
- **Organizer dashboard**: "needs you" cards for live matches, new members to approve and unread organizer alerts.
- **Tournament page**: on phones the Enroll / Join waiting list button stays visible above the bar.
- New test `tests/v26ax.test.js`.

Deploy: run `supabase/40_theme_black_gold.sql` (adds the Black & Gold theme to the themes table), then upload the inner folder to Netlify. No edge-function logic change (the engine's theme list gained one key, so redeploy the function with `supabase functions deploy api` to accept it).

## Update 26bq — carousels publish every photo; Reel renders never wait forever

**Carousel publishing.** Investigation: the server already sent every carousel item, but (1) a **Photo post** (the default
type) holds exactly one photo, and the studio labelled that photo "Cover", so a 4-photo upload went out as one photo; and
(2) the carousel **Cover** choice was ignored, because Instagram always uses a carousel's first item as its cover. Now:
- Carousel: **Cover** moves the photo to the front; the rest keep their order; the studio and the Approval Centre say
  "All N are published as one carousel, in this order". Older drafts whose cover is not first must be fixed before approval.
- Photo post: says it publishes one photo and offers **Turn into a carousel** (`posts/update` with `kind`).
- Before sending, the server checks every chosen photo is still there and has a link; otherwise nothing is published.
- Audit trail per attempt in `smm_publish_log.detail` (payload: total chosen, cover, items sent in order; each container;
  status changes; media id or error), shown under **Steps** in Publishing History and logged as JSON in the function logs.

**Reel renders.** The page waited forever when no worker ran (GitHub secrets not set, start refused, run failed).
Now the start result is recorded; with no way to start a worker the render fails at once with the settings to add; a run that
failed on GitHub is reported with its link; a job nobody takes in 10 minutes, or whose worker goes silent for 35 minutes,
ends as Failed; **Stop** and **Render again** work; the worker reports progress (`worker/progress`); Settings has a
**Reel render worker** card. Setup steps (including a PowerShell line for the secret): `docs/SOCIAL_INSTAGRAM.md`.

Also fixed: publish attempts started in the same second could be listed in the wrong order.
Database: `supabase/50_social_publish_render_audit.sql` (new columns only). Deploy: run it, then
`supabase functions deploy smm --no-verify-jwt`. No Facebook Page publishing exists (Instagram only).


## Update 26dd: a colourful player dashboard

The player's Home page (`#/home`) has a new look. Looks only: no rule, number or right changed.
- **Court banner:** a blue padel court with the player's picture, level, group position, matches, wins and win rate.
- **Shortcuts:** Tournaments, Rankings and My games as coloured tiles; the Marketplace tile (JVT residents) shares the row.
- **Your padel numbers:** a win-rate ring, a wins / ties / losses bar, the last 10 results as padel balls with the current run,
  sets and games won against lost either side of a net, and where the matches were played. It replaces the Career statistics grid.
- **Your achievements:** a trophy, a plate and the road to the final. They light up when won.
- **This tournament** and **Match statistics** are small cards side by side. Match statistics counts only matches set up outside
  tournaments and leagues; when there are none it says so instead of showing seven zeros.
- **Less empty space:** matches two to a row, results next to the group ranking, tournament cards fill the row, and the grey
  hole in the seven-figure statistics grid is gone everywhere.
- Works in light, dark and the decorative themes, on phones and computers.

New files: `js/dash.js`, `css/dash.css`. Database: nothing. Deploy: upload the site.

## Update 26de: ready for the move to Azure

Prepares moving the database and the server functions to Azure (UAE North). Sign-in, pictures and timed jobs stay in Supabase.
**Nothing moves by installing this version**: without the new settings the app works exactly as before.
- **Same server code in both places:** `api` and `smm` run in Supabase or in Azure, decided by one setting.
- **Tools** in `azure/`: sets everything up, copies the data, compares every row on both sides, and can go back.
- **Rehearsal mode:** try the Azure copy without sending messages or changing anybody's login.
- **Maintenance message and forwarding** (`MAINTENANCE`, `FORWARD_TO`) for move day, so old phones keep working.
- `js/config.js` has a new line `apiUrl`, empty for now.

Guide: `docs/AZURE_MIGRATION.md`. Database: nothing. Deploy: `supabase functions deploy api`,
`supabase functions deploy smm --no-verify-jwt`, then upload the site.

## Update 26df: smaller answers from the Azure server

The Azure server now compresses its answers, as Supabase does. Found while trying it: without this a full refresh was sent at full
size (346 KB instead of 29 KB with the test data). Only the server in Azure changes: run `python3 azure/setup.py rehearse` again
(after the move: `deploy`). Nothing to deploy to Supabase, and no need to upload the site for this.

## Update 26dc — Private player profiles

Other players no longer see a player's mobile number, email, profile picture or statistics, and cannot open a WhatsApp chat with them, until that player switches each one on. This replaces the single "Show my phone number" switch of 26da (which was on by default).

- **Profile → What other players can see** (also in Privacy & my data → My choices): five switches: mobile number, email address, profile picture, statistics, WhatsApp contact. Off for players, on for organizers and admins, until the person changes them. Changes are in the privacy audit.
- **Server side**: the `api` function blanks what is not switched on in every answer to a player (snapshot, player card, partner and match search, matches), and a search by phone number no longer finds someone whose number is private. Organizers and admins still see everything.
- **Statistics** means the player card (career statistics, achievements, tournaments) and the match statistics of a player. Match results, standings, rankings, medals and the Statistics / Facts tab of a tournament stay visible: they are the competition record.
- A **marketplace** listing still opens WhatsApp with its owner: the owner chooses that number on each listing.
- Demo and Google Sheet mode are unchanged.

Database: `supabase/61_player_privacy_defaults.sql` (script 1: all players private; the reset happens on the first run only) and `supabase/62_organizer_privacy_defaults.sql` (script 2: everything on for organizers and admins; never undoes a "switched off"). Both are safe to run twice and delete no data. Deploy in this order: `supabase functions deploy api`, run 61, run 62, upload the site. Migration 60 must be in place first.

## Update 26db — Live-site polish (first impressions)

From a review of the live site padel-lovers.com. Visual and wording only: no rules, data or permissions changed.

- **Backend label**: the "Supabase · synced" line is no longer shown to visitors who are not signed in. Players see "Updated 14:32"; organizers still see the backend name.
- **Create account**: the username and password hints are grey instead of red ("At least 3 characters, no spaces", "At least 6 characters"), the "All fields are required" line is grey instead of green, the phone box shows an example (+971 50 123 4567), and the side choice reads "Both sides".
- **Link previews**: Open Graph and X tags plus a 1200×630 picture (`icons/og-image.jpg`), so a link shared on WhatsApp, Instagram or Facebook shows a title, text and picture. New `robots.txt` and `sitemap.xml`. The browser connects to Supabase early (`preconnect`).
- **Splash**: 2.5 seconds instead of 5, in the app's midnight, blue and lime colours (was black and gold).
- **Legal pages**: their canonical and Open Graph addresses and the "Website" line now point to padel-lovers.com (was jvtpadel.com; Ali's answer). The e-mail support@jvtpadel.com is unchanged. In the Meta app, use `https://padel-lovers.com/privacy-policy` and `https://padel-lovers.com/data-deletion`.
- **Upcoming tournaments** (Ali's choice): the sign-in page lists up to six tournaments that are open for entries (name, date, category, type, level, place, spots left). No player, team, phone or picture is sent. Route `public/upcoming` (no sign-in, one-minute cache), rule `E.publicUpcoming`. Test, draft, event and closed tournaments are never listed.
- **Sign-in welcome**: four lines under the heading say what the community offers (tournaments and leagues, live scores, rankings and stats, events and marketplace). On desktop they fill the dark half of the page.

Deploy: `supabase functions deploy api` (new public route), then upload the site to Netlify. No SQL.

## Update 26da — Data protection, privacy and security

Full write-up: `docs/DATA_PROTECTION_AUDIT.md` (what was found), `docs/DATA_PROTECTION_IMPLEMENTATION_PLAN.md` (P0/P1/P2), `docs/DATA_PROTECTION_FINAL_REPORT.md` (what changed, tests, open legal decisions, deployment).

- **Security (migration 60)**: players can no longer change their own name, phone, address, gender or level straight through the database (only email, theme and picture, as the app always did); blocked, pending and refused accounts no longer act as themselves in the database rules; internal database functions are no longer callable without signing in; the list of profile pictures can no longer be read anonymously (single pictures still load); a few lookup tables lost write access they never needed.
- **Legal pages**: `/privacy-policy` (v2.0), `/terms-and-conditions`, `/cookie-policy`, `/data-protection`, `/data-deletion` (v2.0), `/contact-privacy`: static pages, no sign-in, linked from sign-in, registration and Settings. Items only the owner or a lawyer can decide are marked **[To confirm: …]** on the pages: replace them before publishing.
- **Registration**: a required "I am 14 or older" box (club rule: minimum age 14, no parent's agreement needed from 14 to 17), a required "I have read the Privacy Policy and accept the Terms" box, and a separate, optional, unticked "club news on WhatsApp" box. The choice and the document versions are recorded.
- **Privacy & my data** (`#/privacy`, everyone): see your data, download it (JSON), ask for a correction, hide your phone number from other players, club news on/off, match messages on/off, privacy requests (access, copy, deletion, objection…), consent history, re-confirm updated policies.
- **Data protection** (`#/coach/privacy`, admins only): requests with status, answer and target date; one person's consents and requests, export, and account anonymisation (name, contacts, picture, login and message content removed, match results kept as "Former player"; refused while the person is in a running tournament, open league or live listing); consent overview; policy versions; retention settings (no period is pre-filled; nothing runs until an admin sets a period, switches it on and types RUN); security incident register; audit log.
- **WhatsApp**: a new "club news" message kind that only goes to players who opted in; match messages unchanged.
- Google Fonts are now served from the site (`css/fonts.css`, `fonts/google/`), so visitors' addresses are not sent to Google. Netlify sends HSTS and Permissions-Policy headers.

Database: `supabase/60_data_protection.sql` (new tables `privacy_*`, `data_retention_policies`, `security_incidents`; grants and policies tightened; no data removed). Deploy: run it in Supabase, `supabase functions deploy api`, upload the site.

## Update 26cz — Events: set-by-set result entry and time-slot buttons

Live Results: a set-score match is entered as pair | set boxes | pair. Set 1 and Set 2 have a box for each pair; the match tie-break row appears by itself when the sets are one each. Each round can have a "Race to (games)" in Group Standings, "How the groups score" (for example Round 1 = 5, Round 2 = 4): a set must end at that number (5-4 at most for a race to 5) and a match tie-break goes to 10 by 2. Live Results shows one button per time slot; the slot picked shows its matches (the first slot with unconfirmed matches opens first). Deploy: `supabase functions deploy api`, upload the site. No SQL.

## Update 26cy — Events: start the next round from Match Schedule

When adding a match in Match Schedule, the Round list now offers the next round ("Round 3 (new round)" after Round 1 and the Round 2 knockout matches). Picking it creates that round; later matches pick it like any round. The scoring card in Group Standings lists that round (so its points per set can be set before its matches exist) and shows "Matches with no round" only when a match has no round. Deploy: `supabase functions deploy api`, upload the site. No SQL.

## Update 26cx — Events: Player ranking inside each flight

The flight tables under Group Standings (and on My Events) are now "Player ranking": one button per flight instead of fold-out sections, and each squad's pairs as rows with their place, names, points, matches won and set and game difference. The order is unchanged (set points, matches won, set difference, game difference, fewest games conceded). Upload the site only.

## Update 26cw — Events: squad points per set won, per round

Group Standings can now count points per set won instead of 3 per match won. In the Standings tab, "How the groups score": pick "Per set won" and give the points per set for each round (for example Round 1 = 1, Round 2 = 2, matches with no round = 3). A match's round is its knockout round ("Round 2") or its round's name; matches added in Match Schedule without a round use "Matches with no round". In this mode group AND knockout matches count (not the Championship Final), every result is entered as set scores, and the order is points, matches won, set difference, game difference, fewest games conceded, then the organizer's order. Events without the setting do not change. Players are still not ranked.

Deploy: run `supabase/59_event_set_points.sql`, `supabase functions deploy api`, then upload the site.

## Update 26cv — Fix: knockout positions shown as players ("is in no group", "has no account yet")

When the AI left the flight out of the flight matches (the document says a flight is not a group), "Men's C Grinch 1" could not be read as a position and was treated as a player. The importer now reads the flights from the knockout positions themselves (the words before the squad name) and gives each flight match the flight its own line names. The AI is also told to copy the flight into the match's group. Knockout sides stay empty until the flight or the earlier match finishes, then the app fills them.

Deploy: `supabase functions deploy api`, then upload the site. No SQL.

## Update 26cu — Fix: "Analyze with AI" failed with "compiled grammar is too large"

26ct added a separate `knockouts` list to the AI answer schema, and the AI service refused the bigger schema (HTTP 400). The schema is back to its 26cs size: knockout matches (sides such as "Men's C Grinch 1" or "Winner Match 25") come back in `matches`, with the cup or plate in `group`, and the importer moves them to the knockout matches as before. Nothing else changes.

Deploy: `supabase functions deploy api`, then upload the site. No SQL.

## Update 26ct — Knockout brackets for events, filled by the app

New. An event document (MD) can now list its whole knockout draw (quarter-finals, semi-finals, finals, plate, 3rd place) with times and courts, even though the pairs are not known yet. Each side is written as a **position**, and the app puts the right pair in as soon as it is known.

- Positions the importer understands: a place of one squad in a flight (`Men's C Grinch 1`), a place among all pairs of a group, pool or flight (`Group A 1`, `Group B 2nd`, `Winner Group A`, `Runner-up Group B`), the winner of a match (`Winner Match 25`) and the loser of a match (`Loser Match 29`). A flight is the label of the group-stage matches (the third column of a match line, e.g. `Men's A`).
- Fill: when every group-stage match of a flight is confirmed, its places go into the knockout matches; when a knockout match is confirmed, its winner (and loser) move on. A corrected or cleared result moves the pairs again while the next match is unplayed; a played or live match is never changed. Two pairs of the same squad may meet in a knockout match. Organizers also have **Fill the knockout pairs again** under Group Standings.
- Order inside a flight (**Flight tables** under Group Standings, also on My Events): 1 point per set won (the match tie-break counts as a set), then matches won, set difference, game difference, fewest games conceded. Only confirmed results.
- Results: knockout matches and group matches with a flight are entered as **set scores** (`5-3 4-5 10-8`); a third set that reaches 10 is a match tie-break and counts as one game. A knockout match needs a winner. Other events keep the games-only score.
- Knockout matches never count in the group standings (W3/T1/L0 is unchanged) and are left out of revised-document comparisons. The importer shows them in step 5 (Knockout matches) and reports positions it cannot fill.
- `supabase/58_event_knockouts.sql` (event_matches: stage KNOCKOUT, flight, bracket, ko_round, slot_a/slot_b, sets_a/sets_b, set_scores; groups may be empty until filled; `events_result` takes set scores), `supabase/functions/api/events/knockout.js` (parseSets, parseSlot, flightTables, fillPlan, fillOps), importer/structure/play/changes/monitor, `js/eventplay.js`, `js/events.js`; tests `tests/v26ct.test.js` and "26ct knockouts" in `supabase/tests/api.test.mjs`.
- Deploy: run `supabase/58_event_knockouts.sql`, `supabase functions deploy api`, upload the site. An event imported before 26ct has no flights: import its document again to get the bracket.

## Update 26cs — Statistics & Facts for Events

New. Events (the independent, group-ranked events of 26ca) get the same Statistics & Facts page as tournaments and leagues: records, streaks, Hall of Fame, Top 3, fun facts, charts, filters and PDF / image export.

- Organizers and admins: a new **Statistics & Facts** tab right after Group Standings on the event dashboard (`#/coach/events/<id>?tab=stats`), on every event that has standings (not Social events, not events made before 26ca).
- Players: an **Event / Statistics & Facts** switch on My Events (`#/myevents/<id>?tab=stats`); their own group is highlighted.
- The sides are the event's **groups**, never players, so there is still no individual ranking. A match adds to the two groups whose pairs played. Only confirmed results count, like the Group Standings, and a round still hidden from players is left out of their view. The champion is the winner of the Championship Final. Filters: Group (spotlight), Round, and Pool when every group has one.
- Cards that need a knockout stage or a ranking before the event say why they are empty.
- `js/stats.js` `PadelStats.forEventPlay` (reads only the `play` the events API already sends, no tournament code or data), `js/facts.js` `UI.factsForEventPlay`, `js/events.js`; test `tests/v26cs.test.js`.
- Deploy: upload the site. No SQL and no function deploy.

## Update 26cr — League crown from the full table

Fix. A league closed without the Close League button has no stored top three, and each browser used to work it out from the league data it received. A player outside the division (for example on the waiting list) only receives her own ranking lines, so her own screen ranked her 1st and showed the League Champion crown and gold medal. The server now works out the top three of such a league from the full table before it sends the league to a player, so everyone sees the same champion. A stored top three is sent as it is. Organizers are unchanged.

- `js/engine.js` `leagueStateFor`; test `tests/v26cr.test.js`.
- `supabase/57_fix_ladies_beginners_podium.sql`: one-off data fix that stores the real Ladies Beginners League top three (Zahra Malik, Reine Daou, Natasha Smallwood). Run it once in the SQL editor; it is not a migration.
- Deploy: run the one-off SQL, `supabase functions deploy api`, upload the site.

## Update 26cq — Responsive pass and final check (phases 6 and 7 of the premium SaaS redesign)

Visual only. Every main page was checked at 1920, 1440, 1280, 768, 390 and 360 px wide in the Default (light) and Dark themes, as a guest, a player and the admin: no JavaScript errors, no sideways scrolling, and the desktop sidebar holds exactly the links of the old menus. On phones the statistics ℹ and +N buttons were too small to tap and are now 28 px. Decorative themes (Halloween and the others) render the same as before.

- `css/baseline.css`: the 26cq section. `tools/app-ui-check.js`: the repeatable check (`node tools/app-ui-check.js [shotsFolder]`, needs Playwright; not part of `npm run check`).
- Deploy: upload the site. No SQL, no function deploy.

## Update 26cp — Sign-in, profile and settings (phase 5d of the premium SaaS redesign)

Visual only, Default and Dark themes only. On wide screens the sign-in page is a split screen: the midnight brand panel on the left, the form on the right (phones keep the banner above the form). The demo-mode note keeps its text inside its box. Profile forms keep a comfortable field width on wide screens, and file pickers look like the other buttons. The Social Media Manager and WhatsApp pages need the Supabase server and could not be shown in demo mode, so they only get the shared Baseline components.

- `css/baseline.css`: the 26cp section. No markup, route or rule changes.
- Deploy: upload the site. No SQL, no function deploy.

## Update 26co — Marketplace, events and leagues (phase 5c of the premium SaaS redesign)

Visual only, Default and Dark themes only. Labels in fact rows never break inside a word any more (a league card showed "Division s"); long values wrap instead. Data tables, such as Marketplace management, get compact cells and quiet uppercase headers so every column fits on laptop screens. Marketplace cards lift slightly on hover. The Events pages need the Supabase server and could not be shown in demo mode, so they only get the shared Baseline components.

- `css/baseline.css`: the 26co section. No markup, route or rule changes.
- Deploy: upload the site. No SQL, no function deploy.

## Update 26cn — Players, registrations, organizers and alerts (phase 5b of the premium SaaS redesign)

Visual only, Default and Dark themes only. In the organizer player list every row now has the same shape: name and details on top, the account controls (block, JVT resident switch, new password, reset, email new password) on one line under them, or all on one line on very wide screens. Before, the controls wrapped differently from row to row. People and alert lists get a little more space and a soft hover.

- `css/baseline.css`: the 26cn section. No markup, route or rule changes.
- Deploy: upload the site. No SQL, no function deploy.

## Update 26cm — Dashboards and tournament pages (phase 5a of the premium SaaS redesign)

Visual only, Default and Dark themes only. The organizer dashboard shows its "needs you" cards in one row and the key numbers as separate tiles, four to a row, on wide screens (no more grey joined grid). Section titles and live matches use the brand colour on light pages; lime stays for dark fills. On wide screens, fact lists such as a tournament's details run in two columns.

- `css/baseline.css`: the 26cm section. No markup, route or rule changes.
- Deploy: upload the site. No SQL, no function deploy.

## Update 26cl — Baseline app shell (phase 4 of the premium SaaS redesign)

Visual only. On wide screens (1100px and up) the Default and Dark themes now show a fixed midnight sidebar instead of the top tabs and the menu button. The sidebar lists exactly the same entries as before (the top tabs plus the side panel, with the same visibility rules and badges), grouped as Competition, Members, Community and Outreach for organizers, and Play and Community for players, with Settings, Logout and your name at the bottom. Tablets and phones keep the top bar, the bottom bar and the side panel. Every other theme is unchanged.

- `js/menu.js`: `UI.sideNav(org)` builds the sidebar from `tabItems` and `items` (no new links); `js/app.js` adds it to the shell.
- `css/baseline.css`: sidebar styles, scoped to Default and Dark from 1100px.
- Deploy: upload the site. No SQL, no function deploy.

## Update 26ck — Baseline design system (phase 3 of the premium SaaS redesign)

The first step of the approved redesign (audit and concept in `design/saas-concept/`): the app gets the new "Baseline"
look by default, without any change to pages, routes, permissions or business rules.
- **Default theme is now Baseline light**: midnight top bar, light pages, white cards, blue buttons, a lime "live" signal,
  Geist and Geist Mono fonts (self-hosted in `fonts/`, OFL). The old black and gold values stay as the base for the
  decorative themes, which look exactly as before.
- **New Dark theme** (`dark`): the same design at night, chosen on the Themes page. Engine `THEME_KEYS` gains `dark`;
  SQL `56_theme_baseline.sql` adds its row to `public.themes` and updates the Default row (keys of players and
  tournaments are untouched).
- **css/baseline.css**: the component layer (buttons, inputs, switches, cards, badges, tabs, tables, scores, toasts,
  dialogs, top bar, bottom bar, side panel), scoped to the Default and Dark themes. Tokens (`--bl-*`) in `css/themes.css`;
  a club identity is `--bl-brand`, `--bl-brand-hover`, `--bl-brand-soft`, `--bl-signal`.
- The default tournament picture is shown in blue under these two themes; organizer photos are untouched.
- Deploy: run `supabase/56_theme_baseline.sql`, `supabase functions deploy api`, upload the site.

## Update 26cj — Marketplace listing page polish

The listing page (`#/market/l/<id>`) looked unfinished: the details list had no inner spacing, Lost & Found showed the same
place twice ("Where it was found" and "Area"), and "Availability: Available" read oddly for lost or found items.
- **Details as tiles** with icons (date and place first for Lost & Found, then location, condition, category) in a padded
  card; the area is left out when it says the same as the place; condition shows only where it means something.
- **Who posted it** as a strip with initials and the date: "Posted by" / "Asked by" / "Reported by" / "Found by".
- **Status chip** next to the price in the kind's colour: Available, Still available, Still looking, Still missing,
  Waiting for its owner, or the outcome (Sold, Returned to owner...). The owner sees their approval status in "Your listing".
  Lost & Found no longer repeats "Lost item" / "Found item" under the title.
- **About this item**: description and extra details in one card with a coloured edge; private details in a dashed card
  with a lock.
- Pictures that do not fill the frame get a blurred copy of themselves behind them instead of black bars.
- The organizer "Extend by" box no longer overlaps its arrow.
- No SQL, no server change. Deploy: upload the site.

## Update 26ci — Padel Community Marketplace, testing and release check (phase 7 of the Marketplace plan)

The last Marketplace phase: tests across the whole module and one layout fix found while testing.
- **Acceptance test** (`supabase/tests/api.test.mjs`, "26ci market acceptance"): one journey through all five kinds against the
  real routes and SQL: create, pending and invisible, approve / reject with reason / request changes, resubmit, ownership,
  WhatsApp contact link, private Found details, report and suspend, sold / fulfilled / recovered / returned / given away,
  expiry warning. It checks every notification in the spec reaches the right person, that every alert opens the right page,
  and that WhatsApp messages go only for approved, rejected, changes requested and expiring.
- **Layout and safety check** `node tools/market-ui-check.js [folder]` (needs Playwright; not part of `npm run check`): opens
  the 12 marketplace pages at phone, tablet and desktop width in two themes (72 pages) and fails on a script error, sideways
  scrolling, a listing title that runs as HTML, or a phone number on a card. With a folder it saves screenshots.
- **Fix (all organizer pages, not only the marketplace):** on tablets (761 to 1100 px wide) the five organizer tabs in the top
  bar did not fit and the whole page scrolled sideways. There the tabs now show their icon only, the open tab keeps its name,
  and every tab has its name as a tooltip. Phones and wide screens are unchanged.
- Deploy check list for the whole module: `docs/MARKETPLACE.md` ("Release check"). No SQL, no server change. Deploy: upload the site.

## Update 26ch — Padel Community Marketplace, moderation screens (phase 6 of the Marketplace plan)

New file `js/marketadmin.js`, reached from the organizer menu ("Marketplace management", with a badge for listings waiting
for review). Only organizers allowed to moderate and admins see it; the server checks every action again.
- **Dashboard (`#/coach/market`):** ten count tiles (pending, changes requested, revisions, published, reported, urgent,
  expiring soon, expired, rejected, removed), filters, search, and a listing table (cards on phones) with Load more.
- **Review page (`#/coach/market/l/<id>`):** the full listing with private details, a side-by-side table of the changes in
  a waiting revision, pictures (remove one with a reason), the moderation history and the reports. Actions come from the
  server: Approve, Reject (reason required), Request changes (reason required), Suspend, Reinstate, Remove, Feature,
  Mark urgent, Extend, Mark recovered / returned, Approve or Reject revision. Nobody can moderate their own listing.
- **Reports (`#/coach/market/reports`):** open and closed reports grouped by listing; Uphold (optionally suspending or
  removing the listing, with a note) or Dismiss.
- **Settings (`#/coach/market/settings`):** admins switch the marketplace on or off and change expiry, limits, the organizer number for returns and the guidelines;
  categories and locations (add, rename, hide, reorder), which organizers moderate, which players may not post, and run the
  setup check. Organizers see the lists read only.
- No SQL, no server change. Deploy: upload the site.

## Update 26cg — Padel Community Marketplace, Lost & Found (phase 5 of the Marketplace plan)

New file `js/marketlf.js`.
- **Lost & Found page (`#/market/lost-found`):** reached from the marketplace header and the Lost & Found section. Shows
  Recently lost, Recently found and Resolved (last 30 days), urgent items first, with **I lost something** / **I found
  something** and a short "how returning a found item works" note (private details, organizer returns, Recovered / Returned).
- **Lost or Found listing page:** back link to Lost & Found; a green "Recovered / Returned to owner on <date>" banner once
  resolved; the contact note says when the item is returned through an organizer; the finder who chose that is reminded to
  hand the item to an organizer; private details are marked "only the finder and the organizers see this".
- **Organizers** (never on their own listing; the server's `modActions` decide) get Mark urgent / Not urgent, Extend
  (7 / 14 / 30 / 60 days) and Mark recovered / returned to owner on Lost & Found listings. The full moderation screens come
  in 26ch.
- No SQL, no server change. Deploy: upload the site.

## Update 26cf — Padel Community Marketplace, posting and My Marketplace (phase 4 of the Marketplace plan)

Players can now post, edit and manage their own listings (new file `js/marketpost.js`).
- **Post an ad (`#/market/new`):** the community guidelines are accepted once, then the person chooses For Sale / Free /
  Looking For / Lost / Found and fills that kind's form (category and price required for sales; budget optional for
  requests; date, place, identifying details for Lost & Found; private details and "return through an organizer" for Found).
  WhatsApp contact: the registered number or another number for the listing. Up to **4 pictures**, made smaller in the browser
  (at most 1600 px, under 2 MB, JPEG) and checked again on the server. A **similar listings** warning appears after the title.
  Every ad is sent for approval; a double tap cannot post it twice (once-only key).
- **Edit (`#/market/edit/<id>`):** on a published listing the text waits for an organizer while price, location and contact
  number change at once; pictures can be added, removed or made the main one. "Save and resubmit" after changes requested.
- **My Marketplace (`#/market/mine`):** tabs by status with counts (All, Pending, Published, Changes requested, Rejected, Paused,
  Expired, Sold, Given away, Fulfilled, Lost & Found resolved, ...), the organizer's note, views and contacts, and the actions:
  Edit, Resubmit, Pause, Reactivate, Mark as sold / given away / fulfilled / recovered / returned, Renew, Withdraw my edit,
  Delete. The same actions appear on the owner's own listing page.
- No SQL, no server change. Deploy: upload the site.

## Update 26ce — Padel Community Marketplace, the pages (phase 3 of the Marketplace plan)

The marketplace now has its pages for JVT residents, organizers and admins (non-JVT players do not see it). Posting and the
full My Marketplace come in 26cf, so for now listings are created through the server only.
- **Where:** a **Marketplace** entry in the side menu and a Marketplace tile on the players' Home. Not in the bottom bar.
- **`#/market`:** "PADEL COMMUNITY MARKETPLACE" header with **+ POST AN AD** (opens a "coming next" page until 26cf), section
  cards All / For Sale / Free / Looking For / Lost & Found with live counts, search, a Filters panel (bottom sheet on phones:
  category, location, price range, condition, available / completed, posted within, sort) with **Clear all**, chips that
  remove one filter, a Featured strip, a grid of 4 / 3 / 2 columns (desktop / tablet / phone), **Load more**, friendly empty
  states. Every filter is kept in the address, so a filtered page can be shared or bookmarked.
- **Kind colours:** For Sale gold, Free green, Looking For blue, Lost red, Found teal (`--mk-*` in `css/themes.css`).
- **`#/market/l/<id>`:** picture gallery (arrows, thumbnails, full size), kind / featured / urgent badges, price or FREE,
  condition, category, location, date, the person who posted it, availability, Lost & Found date and place, description and
  **CONTACT VIA WHATSAPP**: the server returns the `wa.me` link with the prepared message only on tap and counts the contact;
  the phone number is never on the page. **Report** sends a reason to the organizers. The owner sees the status, the
  organizer's note, views and contacts.
- **`#/market/mine`:** a simple list of your own listings and their status (actions come in 26cf).
- No SQL, no server change. Deploy: upload the site.

## Update 26cd — Padel Community Marketplace, backend (phase 2 of the Marketplace plan)

The server side of the marketplace for registered players: For Sale, Free, Looking For, Lost and Found. There are no screens
yet (they come in 26ce to 26ch), so nothing changes for players in this update.
- **Who:** JVT-resident players, organizers and admins. Non-JVT players have no marketplace. Test players see and make test
  listings only. Every organizer moderates unless an admin switches them off; nobody moderates their own listing.
- **Listings:** every new listing starts **Pending approval** and is invisible to other players until an organizer approves it.
  Organizers approve, reject (reason required), request changes, suspend, reinstate, remove, feature, mark Lost & Found
  urgent, extend and resolve. An edit to a published listing keeps the approved version live; price, location and contact
  number change at once, everything players read (and new pictures) waits for approval.
- **Lost & Found:** date and place, optional private details (only the finder and organizers ever get them), optional return
  through an organizer (the contact button then goes to the organizer number an admin sets). Owners mark Recovered / Returned.
- **Pictures:** at most 4 per listing (server and database), JPG / PNG / WebP checked from the file's bytes, under 2 MB, in the
  new **private** bucket `marketplace`; players get links that expire after one hour.
- **WhatsApp contact:** `market/contact` returns the `wa.me` link with the prepared message for the kind. Phone numbers are never
  in lists or details. Contacts and views are counted for the owner.
- **Search:** text, kind, category, location, condition, price range, availability, Lost / Found / Resolved, date posted, four
  sort orders and pages of 24, all on the server and combined.
- **Reports, expiry, limits:** players report listings (one open report per listing each); listings expire after 30 days (Lost &
  Found 60), with a warning 3 days before; renew goes back to approval. 5 new listings a day, 15 open, 10 reports a day,
  30 contacts an hour (admin settings). Community guidelines must be accepted before the first post (and again when changed).
- **Notifications:** in-app alerts of the new kind `MARKET` for owners and organizers; WhatsApp (new event `market_update`,
  under the existing switches) for approved, rejected, changes requested and expiring soon.
- **Audit:** every status change and moderation action is in `market_moderation` (append-only).
- Routes, setup and the schedule: `docs/MARKETPLACE.md`. Database: `supabase/55_marketplace.sql` (new tables only).
- Deploy: run `supabase/55_marketplace.sql`, then `supabase functions deploy api`, then upload the site. If WhatsApp's
  `whatsapp-tick` schedule exists it also runs the marketplace check; otherwise add the `market-tick` schedule in
  `docs/MARKETPLACE.md`.

## Update 26cc — Hide rounds from a revised document; why a match takes no result

- A document applied to an **existing** event (revised document) that says rounds are hidden from players now lists
  "Hide rounds from players until each round ends: Off → On" as a change; accepting it switches the setting on. It never
  switches it off.
- **Live Results** says at the top how many matches cannot take a result yet because a pair is not set (usually a name
  from the document that is not linked to a player account) and where to fix it.
- Deploy: `supabase functions deploy api`, then upload the site. No SQL.

## Update 26cb — Hide rounds from players until each round ends

An event can keep each round's matches and results from its players until the round is over.
- **Switch:** Match Schedule tab, card **Player visibility** (managers of the event). Saved in `events.settings.hideRounds`,
  so there is **no new SQL**. A document can turn it on: the AI importer reads a new flag `hideRounds` (YES only with a quote
  from the document, for example "A round's matches and results become visible to players only when that round is finished").
- **What players see:** a group-stage round is shown once every match of it that is not cancelled is **Confirmed**. Until then
  its matches are blurred cards with only their time and court (no groups, pairs or scores, also not their own matches). The
  group standings, the medal and the position on My Events count finished rounds only. The final is never hidden.
- **What managers see:** everything, as before. The rule is applied on the server (`events/view`, `events/mine`,
  `events/final/pick`), not only on screen.
- **WhatsApp:** while rounds are hidden, the "event published" message leaves out the partner and first match, and match
  changes of a hidden round are not sent.
- Deploy: `supabase functions deploy api`, then upload the site.

## Update 26ca — Events on their own, ranked by group

Events no longer use tournaments, the tournament ranking or the players' ranking. An event has its own groups, matches,
results, standings and final, in its own tables.
- **Groups:** each event has its own groups (Six on Fire, Smash Queens, …) with a captain and optional colour. A player is
  in **one group per event** (checked by the database). Players come from existing accounts only; no account is created.
- **Matches:** always one group against another; each side is a **pair from that side's group**. A pair from two groups,
  or a player outside the group, is refused. A match keeps its round, court, date, start and end time and status
  (Scheduled, Live, Result entered, Confirmed, Cancelled). **Match Schedule** makes a round robin of the groups with the
  number of matches per meeting you choose, on the event's courts, and can fill in pairs from the members.
- **Ranking = group standings only:** win 3, tie 1, loss 0, for the group whose pair played; then games won, then game
  difference; groups still level are flagged and the organizer sets their order. Only **confirmed** results count. Every
  pair's games add up under its group. There is **no individual ranking** in an event, and players' tournament rankings
  are never touched. Gold, silver and bronze mark the top three; clicking a group opens its members and matches.
- **Championship Final:** once every group match is confirmed, 1st plays 2nd. Each captain picks one pair from their group
  (on their My Events page; managers can pick too). The winning pair makes its whole group champion.
- **Results are safe:** only managers enter results; a played match cannot be changed or deleted; changing or clearing a
  confirmed result needs a reason; every result action is kept in **Event History** (append-only).
- **Dashboard:** Overview, Groups, Players, Match Schedule, Live Results, Group Standings, Championship Final, Event
  History (plus Settings, AI Assistant, Activity Log). Players see published events under **My Events**: their group,
  their matches, all results, the standings and the final; other published events are listed too.
- **AI importer:** a document's squads or groups become event groups with their captains; matches become group-against-
  group matches. When the document's groups are pools of pairs, each pair becomes its own group (the pool kept as a
  label). A document where partners change (an Americano) is refused with a clear message, because a player belongs to
  one group. Individual rankings in a document are ignored. Monitoring, the AI Assistant, revised documents and WhatsApp
  messages all work on the new tables.
- **Events made before 26ca** (backed by a tournament) are marked as the earlier model: read only, can be cancelled or
  deleted, hidden from My Events. Their tournaments are untouched.

Database: `supabase/53_event_groups.sql` (new tables `event_groups`, `event_group_members`, `event_rounds`,
`event_courts`, `event_fixtures`, `event_matches`, `event_match_players`, `event_match_results` (append-only),
`event_group_standings`, `event_finals`; SQL functions `events_write` and `events_result`; columns `model`,
`champion_group_id`, `champion_at` on `events`). Browsers cannot read or write these tables directly.

Deploy: 1) Supabase SQL editor: run `supabase/53_event_groups.sql` (after 51 and 52). 2) `supabase functions deploy api`.
3) Upload the site. 4) Events > Organizer access > Run the setup check: every line should say OK.

## Update 26bz — Events: notifications and final checks (phase 10 of the AI Events plan)

The last phase of the AI Events plan. Messages go through the app's existing WhatsApp NotificationService (Update 26bf),
with its admin switches, each player's own on/off choice, the test-player rule and its once-only keys.
- **Publish and notify** (step 8 of the importer, and "Approve and publish" on the event): every enrolled player gets one
  message: the event, date and place, their group, partner and first match, and where to find it (My Events).
- **Changes:** applying a revised document to a published or active event sends each affected player one message with
  only their own changes: match time, court, players or group, a new or removed match, their group, partner or ranking,
  being added or removed; a new date, time or place reaches everyone. A rejected or locked change is never announced.
- **Announcements:** the Overview tab has an **Announcements** card. An announcement is for everyone or the ticked
  groups; players see it under My Events, and on a published event its players also get it on WhatsApp.
- **No duplicates:** each message has a key (`ev:pub:<event>:<player>`, `ev:chg:<import>:<player>`,
  `ev:ann:<announcement>:<player>`) that the queue accepts once. A test, draft or pending event never sends anything.
- **Admins** can switch Events messages off under More > WhatsApp ("Events: published, changes and announcements").
- **Permissions, checked again:** a test now calls every Events route as a player and as an organizer whose access is
  switched off, and expects a refusal from each (only My Events is open to players). The change report and Apply now
  re-check that the person still manages the event.
- **Setup check** (Events > Organizer access, admins): checks the Events tables, the `eventId`/`isDraft` columns, the
  SQL functions `events_commit` and `events_apply`, the AI key and WhatsApp, and says what is still to do.

### Events: deployment check list
1. Supabase SQL editor: run `supabase/51_events.sql` (if not yet run), then `supabase/52_events_apply.sql`.
2. Secrets: `ANTHROPIC_API_KEY` (optional `EVENTS_AI_MODEL`, default `claude-opus-5-5`); WhatsApp secrets as in
   `docs/WHATSAPP.md` if you want messages.
3. `supabase functions deploy api`.
4. Upload the site to Netlify.
5. Sign in as an admin, open **Events > Organizer access > Run the setup check**: every line should say OK (WhatsApp may
   stay "To do" if you do not use it).
6. Acceptance run: Create Event > upload a .md file > check the information > match the players > groups, teams and
   matches > validate and approve > create > publish and notify; then sign in as one of the players and open My Events.

Deploy for this update: `supabase functions deploy api`, then upload the site. No new SQL.

## Update 26by — Events: monitoring, AI Assistant and revised documents (phase 9 of the AI Events plan)

The event dashboard has a new **AI Assistant** tab (admins and the event's managers).
- **Monitoring:** the app's own checks on the event as it stands, grouped by kind: missing player assignments (names
  with no account, players in no group or team), group problems (empty groups, someone in two groups, a listed group the
  tournament lacks), court clashes and player clashes (overlapping matches), missing results (a match past its end with
  no score), incomplete matches (no date, time, court or players), ranking gaps and duplicates, matches **running late**
  (not started 15 minutes after their time, with the later matches on that court), and a published event whose
  tournament is still hidden. Nothing is changed. Times are Dubai time; a match without a length counts as 60 minutes.
- **Ask the AI Assistant:** a question about the event ("Which matches are on Court 2 after 8 PM?") is answered from a
  fact sheet built from the event's own records (players, groups, partners, matches, times, courts, results, standings
  and the monitoring checks; names only, no contact details). The AI is told to answer only from those facts, to say so
  when they do not hold the answer, and that it cannot change anything. Every question and answer is kept in the
  event's history. 60 questions per person per hour.
- **Update from a revised document:** upload or paste the revised instructions. The AI reads them like a new document
  (an import of kind UPDATE), then players are matched (step 4) and courts picked (step 5) as before. **Step 6, Accept
  or reject each change**, lists every difference against the event as it is now: event information (only fields the
  revised document states), new or removed players, accounts found for unresolved names, new or removed groups, group
  and ranking changes, partnerships (pairs) added or removed, new or removed matches, and changed match times, courts,
  players and groups. Every change must be accepted or rejected; **Apply** writes only the accepted ones, all in one
  database transaction (`events_apply`), after checking that the result holds together (for example, a new match whose
  new pair was rejected is refused, with the reason). Nothing is overwritten silently.
- **Safety:** a match that has been played or is being played is never changed or removed (its changes are shown as
  locked, and the database refuses them too); a removed player is marked Removed, never deleted; a document that turns
  fixed pairs into changing partners (or adds matches to a social event) is refused, create a new event for it. The
  event's version must be the one the report was made from. On a published or active event only an admin applies
  changes. The history keeps the accepted and the rejected changes with their old and new values.

Deploy: run `supabase/52_events_apply.sql` in Supabase (after `51_events.sql`), then `supabase functions deploy api`,
then upload the site. The AI Assistant uses the same `ANTHROPIC_API_KEY` secret as the importer (Update 26bs).

## Update 26bx — My Events for players (phase 8 of the AI Events plan)

Players now see the events they are enrolled in, once an admin has published them (decision 2: "My Events" on Home).
- **Home** has a **My Events** section with a card per upcoming or active event: name, date, time, location,
  category, their group and ranking. **All my events** (`#/myevents`) also lists completed and cancelled ones.
- **The event page** (`#/myevents/<id>`) shows the player's own view: date, time and location; their group, ranking,
  partner, level and squad; announcements (an announcement for some players only is shown to them only); **their
  matches** with the match number, date, time, court, partner, opponents and result; the **standings** of their group
  (teams, or players in an Americano) with their row marked; the event's description, match format, scoring, ranking
  system, rules and special instructions; and a link to the tournament page.
- Server: `events/mine/get` answers only an enrolled player, only for a published, active, completed (or published
  then cancelled) event, never a test event. It returns names only, never contact details. Matches and standings are
  computed by the engine from the live tournament, so results show as soon as they are entered.
- Draft and pending events stay invisible to players, as before. Non-JVT players can open My Events too (an admin may
  enrol them); nothing else changes for them.

Deploy: `supabase functions deploy api`, then upload the site. No new SQL.

## Update 26bw — Events: create and enrol (phase 7 of the AI Events plan)

Step 7 of the importer, **Create and enrol** (`#/coach/events/import/<id>?step=create`), turns the approved preview into
the real event with `events/import/create`, in one database transaction (`events_commit`, once per import: a second
click opens the same event).
- It creates a **Draft** event with the document's information, the courts it uses and the person creating it as the
  organizer; for an event with groups or matches, its **hidden draft tournament** (Group Stage or Americano) with the
  groups, teams, matches, dates, times and courts; the squads; and one `event_players` row per name in the document.
- **Enrolment:** every matched player is enrolled in the event with their group, team and ranking, and in its
  tournament the engine's way (fixed pairs as their team; an Americano as one-player entries), so nobody has to register
  again. Names without an account stay on the event's **unresolved** list and are not enrolled. The same account is
  enrolled once (the database also refuses a second row).
- It is refused unless the preview's approval is current, nothing blocks it, no new warning appeared, and every matched
  account is still approved and active. The import becomes Applied; the audit log records `EVENT_CREATED` and
  `PLAYERS_ENROLLED`.
- Players see nothing yet: the event stays a Draft (an organizer sends it for approval) and only an admin publishes it.
  Their "My Events" view arrives in 26bx.

Deploy: `supabase functions deploy api`, then upload the site. No new SQL.

## Update 26bv — Events validation and approval (phase 6 of the AI Events plan)

Step 6 of the importer, **Validate and approve** (`#/coach/events/import/<id>?step=validate`), shows the complete preview
and a validation report (`supabase/functions/api/events/validate.js`). Nothing is created yet: that is step 7 (26bw).
- **Event overview:** name, date and location, category and format, players (enrolled / unresolved), groups, teams,
  matches and courts. Then the **match schedule** (Match, Group, Team 1, Team 2, Court, Date, Time) and the groups with
  their rankings.
- **Checks**, grouped as Players, Groups, Rankings, Matches, Courts, Player clashes / dates and times, Totals and Event
  information: names still to decide (Possible Match), names not found, repeats, a man's account in a Ladies event; a
  player in two groups or playing in another group's match; missing or repeated rankings; the same match listed twice, a
  player twice in one match, a repeated match number; two matches on one court at once; a player in two matches at once;
  an end before the start, dates outside the event, a past date; totals the document states that differ from what was
  found; missing name, date, location, start time, format or category.
- Clashes use the event's **match length** (set it in the corrections); when it is not known, 60 minutes is assumed and
  the clash is a warning, not an error (an identical start time is always an error).
- **Levels:** "To fix" blocks approval; "Check" must be ticked as checked by the person approving; "Note" is shown only.
- **Corrections by hand:** the event information (same rules as the event form) and each match (number, group, date,
  start, end, court; remove or put back). The document text is never changed; every correction is audited with its
  before and after (`IMPORT_EDITED`).
- **Approve this preview** (the import's author or an admin): allowed only with nothing to fix and every warning ticked.
  The approval is tied to the draft's fingerprint, so any later change makes it out of date and it must be approved again
  (`IMPORT_APPROVED`, kept in `event_imports.report.approval`). An organizer's event still needs an admin to publish it.

Deploy: `supabase functions deploy api`, then upload the site. No new SQL.

## Update 26bu — Events structure (phase 5 of the AI Events plan)

Step 5 of the importer, **Groups, teams and matches** (`#/coach/events/import/<id>?step=structure`), shows how the app will
store the event (`supabase/functions/api/events/structure.js`). It only arranges what the document states and never adds
a group, team, match, time or court.
- **Kind:** fixed pairs become a **Group Stage** tournament with teams; partners that change from match to match (or an
  Americano / Mexicano document) become an **Americano** with players in groups; no groups or matches = a social event
  with no tournament. Matches on several dates stay one multi-date group stage (decision 6).
- **Teams** named in the document, plus the pairs that play together in its matches (the same pair is one team).
  **Groups** keep the document's order and list their teams or players in **seed order** when the document ranks them.
  **Squads** keep their captain and members. **Matches** keep number, round, group, sides, date (the event date when the
  match has none), start and end time, court, format and notes.
- **Courts:** a court name is linked to an active app court by its name or court number ("C1" = "Court 1"). Anything
  else must be picked by the admin (or left without a court); the choice is fingerprint-checked and audited.
- **Problems** are listed as "To fix" (an unknown court, a team member without an account, no event name or date) or
  "Check these" (a match without a time or court, a group with nobody in it, an Americano without scoring).
- The plan converts to rows of the real tables (tournaments, teams, groups, matches, `event_match_meta`, `event_squads`,
  `event_players`); a test writes them through `events_commit` and reads them back with the engine. Creating the event
  from the screen comes in 26bw, after approval (26bv).

Deploy: `supabase functions deploy api`, then upload the site. No new SQL.

## Update 26bt — Events player matching (phase 4 of the AI Events plan)

After the AI analysis, every name the document uses (the player list, team and squad members, captains, match sides)
is matched with an existing player account **by code** (`supabase/functions/api/events/matching.js`); the AI never sees
the player list. Open an import and press **Next: match players** (`#/coach/events/import/<id>?step=players`).
- **Order of checks:** exact full name, then username, then the same name in another order or without accents, then a
  small spelling difference (one or two letters, swapped letters), then a first or last name alone or an initial.
- **Four statuses:** **Matched** (one account by exact name or username, preselected), **Possible Match** (close hits only,
  or several equal hits: confirm one, pick another account, or leave the name unassigned), **Not Found** (kept with the
  document's name on the unresolved list, never enrolled), **Duplicate Reference** (the same account as an earlier name,
  for example two spellings or a name listed twice: enrolled once).
- Only approved, unblocked accounts are offered. A **test event** switch matches test players only. **No account is
  ever created.** Pick an account by searching name or username; the search shows name, username and level only.
- Every decision is saved on the import with a fingerprint check (two tabs cannot overwrite each other) and logged in
  the event audit (who, which name, from what to what). **Undo** returns a name to the automatic result.
- Imports made with 26bs are matched the first time they are opened.

Deploy: `supabase functions deploy api`, then upload the site. No new SQL.

## Update 26bs — Events AI importer (phase 3 of the AI Events plan)

**Create Event** now has **Create with AI**: upload a Markdown file (.md, .markdown or .txt) or paste the event instructions,
then **Analyze with AI**. Nothing is created yet: this update covers steps 1 to 3 (upload, AI analysis, review). Matching the
players with their accounts comes in 26bt.
- **What the AI does:** it reads the document only (never the player list) and copies what it states into a fixed JSON
  schema (structured outputs): event details, courts, groups, players with their group, team, ranking and level, teams,
  squads and matches. Every item carries the words of the document it was copied from. It is told never to add anything
  the document does not say and to list what is missing or unclear.
- **What the server checks afterwards** (`supabase/functions/api/events/importer.js`): the answer is checked against the
  schema again; every player, group, team, squad and court name must appear in the document (accents, case and spacing
  may differ); every date, time and number must be stated in the document; copied text must be the document's own words;
  a ranking or level must stand next to the player's name. Anything else is **dropped** and listed as "not in the document".
  A date without a year is flagged. What every event needs (name, format, date, start time, venue) and the document does
  not state is listed as **missing**. Counts the document states are compared with what was found.
- **Review screen** (`#/coach/events/import/<id>`): the eight import steps, counts, the event information with the quote
  each value came from and an OK / Missing / Error status, missing and unclear items, dropped items, the players, groups,
  teams, squads and matches as written, and the original document (shown as plain text). An import can be discarded.
  **Recent AI imports** on Create Event reopens earlier ones.
- **Limits and safety:** the file type, 200 KB, 60,000 characters and UTF-8 are checked in the browser and again on the
  server. 40 analyses per person per hour; the same document again within the hour reuses its analysis instead of a new AI
  call. Every analysis is kept in `event_imports` (the AI answer untouched, the checked draft, the report), failures too,
  and logged in the event audit. Only admins and organizers with Events access can analyse; an import can be opened only
  by its author or an admin. The API key stays on the server.

Setup: the importer uses the same `ANTHROPIC_API_KEY` secret as the AI planner. Optional secrets: `EVENTS_AI_MODEL`
(default `claude-opus-5-5`) and `EVENTS_AI_EFFORT` (`low`, `medium` or `high`, default `medium`). If the model declines a
document, Anthropic's server-side fallback model answers instead.
Deploy: `supabase functions deploy api`, then upload the site. No new SQL (the `event_imports` table came with 51).

## Update 26br — Events module, core (phase 2 of the AI Events plan)

A new **Events** section for admins and organizers (bottom bar and More menu, `#/coach/events`). The bottom-bar tab that
used to say "Events" and open Tournaments is called **Tournaments** again. Phase 1 (the design) was approved on 2026-12-11.
- **Lists:** All Events, Upcoming, Active, Completed, History, search by name, Event ID or venue.
- **Create Event:** a form with every standard field (all optional except the name). A new event is a **Draft** with a
  generated Event ID (`EV-0001`). A double click creates one event. The AI importer (upload .md or paste) comes in 26bs.
- **Event page:** Overview, Players, Settings (edit, managers, delete) and Activity Log. The other tabs (Groups, Teams,
  Rankings, Schedule, Courts, Results, Standings, AI Assistant) arrive with their phases.
- **Status flow:** an organizer sends a draft **for approval**; only an **admin publishes**, sends it back, or cancels
  (with a reason). Managers mark it active or completed. Completed and cancelled events are read-only. Admins can delete
  a draft or cancelled event; its activity log is kept.
- **Access:** admins see every event; an organizer sees the events they organize, created or were added to as a manager.
  **Organizer access** (admins) switches Events off for one organizer. Players have no access to the module.
- **Drafts stay hidden:** an event with matches is backed by a normal tournament that starts with `isDraft = true`. A draft
  tournament is hidden from players (engine and database read policies), is in no tournament list, history or enrolment,
  and creates no alert or WhatsApp message. Publishing the event shows it. Existing tournaments are not affected.
- **Safety:** `events_commit` writes a whole event in one transaction and refuses a second submission or a changed
  preview; `event_audit` is append-only; every change is logged with the fields that changed; edits use a version check.

Database: `supabase/51_events.sql` (new tables `events`, `event_players`, `event_squads`, `event_match_meta`,
`event_imports`, `event_staff`, `event_access`, `event_updates`, `event_audit`; tournaments gain `eventId` and `isDraft`;
the read policies of tournaments, teams, groups, matches, draws and waiting lists hide drafts). If you ever run
`04_rls.sql` again, run 51 again afterwards. Apps Script `SCHEMA_VERSION` is now '31'.
Deploy: run 51, then `supabase functions deploy api`, then upload the site.

## Update 26dh: league divisions, guest players and reviewed promotion / relegation
- **1 to 12 divisions per league** (default 1, "Division 1", "Division 2", ...), each with its own name, places, scoring system
  (Games or Points) and target. Divisions can be added or removed later; a division with players, results or history cannot be
  removed. A division without a scoring system of its own follows the league's Total games, exactly as before.
- **Scoring:** the two scores of a match add up to the target (16 points: 9 - 7), the rule leagues already had. A league day keeps the format it was
  played with, so a later change never touches a finished match. Statistics never mix points into the games numbers.
- **Guest players:** a permanent player of another division or league fills a free place for one league day. The guest
  keeps the home division, is listed under the permanent players, earns no ranking points and is never promoted or relegated.
- **Relegation:** permanent relegations = the division's relegation places minus its guests of that day, never below 0. The next league day opens only after the
  organizer has seen and confirmed the review (promoted, relegated, guests leaving, free places, waiting list). If anything
  changed since the review, it must be confirmed again.
- **New tabs** for organizers: Overview (numbers and health of every division) and Admin log (append-only history). Players see official results
  and guest appearances apart.
- Deleting a league that has results: admins only, and the league's name must be typed.
- Fixed: on phones the page stayed dimmed after picking a player from a league list.
- Unchanged: ranking calculation, points and tie-breaks. 150 random seasons gave the same result in the old and the new engine.
- 26di-1: adding a division to an existing league failed on the live database server (a new league day was saved together with changed ones and got an
  empty Div Organizer). Rows are now saved in groups with the same columns, and the API tests treat a missing column as the real server does.

Database: `supabase/63_league_divisions_guests.sql` (only adds). Apps Script `SCHEMA_VERSION` is now '32'.
**Deploy in this order:** SQL 63, then the `api` function (Azure: `python3 azure/setup.py sql supabase/63_league_divisions_guests.sql`, then
`python3 azure/setup.py deploy`; Supabase: `supabase functions deploy api`), then the website. The new server does not work without the new tables.

## Update 26dj: guests count in the division total
- A guest now counts in the division's total: 7 permanent players + 1 guest shows 8/8 on the division buttons, in the Divisions tab and in the Overview
  (free places and "players missing" follow). A line shows how many are permanent and for which week the guest plays. When that league day is over, the place is free again.
- The league card shows guests next to the permanent players, for example "23 of 24 (+1 guest)".
- Display only: rules, rankings, relegations and the database are unchanged. Deploy: the website only (the server may follow with the next deploy).
