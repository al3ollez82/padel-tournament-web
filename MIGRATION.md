# Migrating JVT Padel Community from Google Sheets to Supabase

Everything referenced here is in this folder:

| File | What it is |
|---|---|
| `supabase/01_schema.sql` | Full schema for an **empty** database |
| `supabase/02_upgrade_existing.sql` | Upgrades the tables **you already created by hand** (run this first if you did) |
| `supabase/03_functions.sql` | Helper functions, `save_match_result`, role / search RPCs, enrolment trigger |
| `supabase/04_rls.sql` | Column privileges + Row Level Security policies |
| `supabase/05_indexes.sql` | Indexes |
| `supabase/06_storage_realtime.sql` | Picture bucket + realtime |
| `supabase/functions/api/` | Edge Function "api": the server. Login (migrates old passwords), register, and every engine action (`act`), live board, search, pictures. `core.js` is the logic, `index.ts` the Supabase wrapper, `engine.generated.js` is `js/engine.js` bundled by `node tools/build-edge.js` |
| `js/store.js` (changed) | New **Supabase mode**: the website uses the `api` function when `supabaseUrl` + `supabaseAnonKey` are set in `js/config.js` |
| `services/supabase-core.js`, `services/supabase.js` | Reusable functions (`getPlayers()`, `getTeams(id)`, `updateMatchScore(...)`, …) |
| `supabase/tests/run.mjs`, `supabase/tests/api.test.mjs`, `services/test.mjs` | Tests (107 database checks, 20 server + store tests, 20 service checks) |

---

## 0. Read this first — what is and is not done

**Done and tested** (against a real PostgreSQL 18 engine, not just written): schema, upgrade of hand-made text tables, functions, RLS/privileges, indexes, storage policies, the service functions (against a fake client).

**Not tested — I had no Supabase project to run against:** the real Supabase Auth, Storage, the Deno runtime and the `esm.sh` import. The server code (`core.js`) and the website's `store.js` are tested end to end against a real Postgres with Auth and Storage replaced by in-memory stand-ins. Follow the checklist in section 9 in order and test each step; it is built so a mistake shows up early.

**Phase 2 is built.** The tournament rules (group and draw generation, Americano rotation, brackets, alerts, deleting a player with cleanup) keep running from the same `js/engine.js`, now inside the `api` Edge Function (section 8). The website switches to it automatically once Supabase is configured; no screen was rewritten. The `services/` functions remain available for direct reads and for new screens.

**Your table list was outdated.** The app also uses `draws`, `drawTeams` (Main/Plate draws), and 9 extra columns: `players.photoUrl`, `tournaments.drawOption / imageUrl / status / closedAt`, `matches.draw / nextMatchId / nextSide`, plus `players.authId` (login link). `02_upgrade_existing.sql` adds them.

---

## 1. Migration plan (step by step)

**Why Sheets calls disappear.** Today the browser calls one Apps Script URL; the script reads/writes sheet rows and checks the password. With Supabase the browser talks to Postgres directly (through an auto-generated REST API) and **the database enforces security**, so there is no script in the middle for ordinary reads and writes.

| Sheets / Apps Script | Supabase |
|---|---|
| `fetch(sheetsUrl + '?action=state')` returns everything | one query per screen: `from('matches').select(...).eq('groupId', id)` |
| Sheet row ↔ JS object, lists as `"p1,p2"` | table row, lists are real arrays `text[]` → JS arrays |
| Apps Script checks the token and role on every call | Row Level Security checks the signed-in user's role on every query |
| SHA-256 + salt in the sheet, HMAC token | Supabase Auth (bcrypt, JWT, refresh tokens) |
| `LockService` for concurrent writes | Postgres transactions and `save_match_result` row lock |
| Google Drive for pictures | Storage bucket `images` |
| polling | Realtime subscription on `matches` |

**Order of work**

1. Create the project, run the SQL (sections 2–3).
2. Move your data (section 3.3).
3. Deploy the `api` Edge Function (section 4).
4. Put the URL and anon key in `js/config.js`, load `services/supabase.js` (section 5).
5. Replace each Sheets call with the service function (section 6).
6. Rules: already inside the `api` function (section 8).
7. Cut over, keep the Sheet read-only as a backup for 2 weeks.

---

## 2. Supabase client setup

`js/config.js`:

```js
window.PADEL_CONFIG = {
  supabaseUrl: 'https://YOUR-PROJECT.supabase.co',   // Project Settings > API > Project URL
  supabaseAnonKey: 'eyJ...',                          // Project Settings > API > anon public key
  sheetsUrl: ''
};
```

The anon key is **meant to be public**. It only grants what the RLS policies allow. The `service_role` key bypasses everything: never put it in the website, never commit it.

`services/supabase.js` (already written) initialises the client:

```js
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cfg = window.PADEL_CONFIG;
export const supabase = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'padel.supabase.auth' },
});
```

Use it from a page (the site has no build step, so use a module script):

```html
<script src="js/config.js"></script>
<script type="module">
  import { getPlayers, getTournament, getTeams, getMatches, createPlayer, updateMatchScore } from './services/supabase.js';
  console.log(await getPlayers());
</script>
```

Your Netlify site needs no build change. (If you later add a bundler, `npm i @supabase/supabase-js` and import from the package instead of esm.sh.)

---

## 3. Database

### 3.1 Which SQL file to run

Open **Supabase → SQL Editor → New query**, paste, **Run**. Each file can be re-run safely.

- Tables you created by hand and want to keep: `02_upgrade_existing.sql` → `01_schema.sql` → `03` → `04` → `05` → `06`.
- Empty project: `01` → `03` → `04` → `05` → `06`.

What `02` does to your hand-made tables: renames `"Players"` → `players` (PostgREST needs lower case), adds the missing columns, converts any column type (text, varchar, bigint, date…) → the right one: `boolean` / `integer` / `numeric`, converts `"p1,p2"` → `text[]`, turns NULL text into `''`, adds primary keys, check constraints and foreign keys (as `NOT VALID`, so old orphan rows do not block the upgrade; run `ALTER TABLE ... VALIDATE CONSTRAINT` once your data is clean), and marks already-FINISHED tournaments as `closed`.

### 3.2 Design decisions (so nothing surprises you)

- camelCase columns are kept (`"tournamentId"`), so the app's objects need no renaming. In SQL they must be double-quoted.
- Text columns are `NOT NULL DEFAULT ''` because the app treats empty as `''`. Scores are the exception: `NULL` = "no score yet".
- Dates/times stay text, exactly as your sheet stores them.
- `pairs` is a **view** over `teams` (it was a mirror in the sheet).
- Child tables use `ON DELETE CASCADE` to tournaments: deleting a tournament removes its teams, groups, matches, media and draws.
- IDs stay your text ids (`p1`, `t3`, …). Players keep their id; `players."authId"` links the player to a Supabase Auth user.

### 3.3 Moving the data

1. In Google Sheets: each tab → **File → Download → CSV**.
2. In Supabase → **Table Editor → (table) → Insert → Import data from CSV**. Order matters because of foreign keys: `players`, `courts`, `tournaments`, then `teams`, `groups`, `draws`, `drawTeams`, `matches`, `media`, `alerts`.
3. List columns must be Postgres arrays. If the import tool puts `p1,p2` into a `text` column, import into the hand-made all-text tables first and let `02_upgrade_existing.sql` convert them (this is the tested path). If the columns are already `text[]`, write the cell as `{p1,p2}`.
4. Check counts: `select count(*) from players;` per table, compared to the sheet row counts.

Passwords: **do not copy `passwordHash`/`salt` anywhere else.** Import them as they are. At each player's first login the Edge Function verifies the old hash, creates their Supabase Auth account with the same password, and **erases** `passwordHash` and `salt`. Players keep their password; they notice nothing.

---

## 4. The server: Edge Function `api`

Install the Supabase CLI, then in the project folder (the one that contains `supabase/`):

```bash
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase functions deploy api --no-verify-jwt     # login/register run before anyone is signed in; every other call is checked inside
# optional: fake e-mail domain used for usernames (never receives mail)
supabase secrets set AUTH_EMAIL_DOMAIN=players.jvtpadel.app
```

In the dashboard, **Authentication**:
- **Email provider → turn off "Confirm email"** (the function creates confirmed users itself).
- **Turn off "Allow new users to sign up"**, so only the function can create accounts.
- **Minimum password length: set it to 4.** The app allows 4-character passwords, Supabase's default minimum is 6; a player with a short old password could not be migrated otherwise. (Raising it to 6+ later is better; then ask players to choose longer passwords.)

What the function does (it is the new Apps Script):
- `login`: checks the Supabase account; for a player still on the old Sheets password it checks the old hash once, creates the Supabase account with the same password, links it (`players."authId"`) and **erases the old hash**.
- `register`, `refresh`, `resetPassword`, `snapshot`, `act` (runs every engine action: create tournament, enrol, groups, matches, scores, draws, close, edit/delete user …), `live`, `dashboard`, `players/search`, `players/profile`, `uploadImage`, `seed`, `tournament/close`.
- The caller's role is read from the `players` table on every call, so a promotion works immediately. Only rows that changed are written back.
- Pictures are saved in the Storage bucket `images`; the database stores the URL.

Usernames map to `username@<domain>`, so they must be letters, digits, `.`, `-`, `_` (3+ characters; the app already requires 3).

After you change `js/engine.js` (new rules), run `node tools/build-edge.js` and `supabase functions deploy api --no-verify-jwt` again.

Make yourself the first admin. In SQL Editor (this runs as the database owner, which is allowed):

```sql
update players set role = 'admin' where username = 'YOUR_USERNAME';
```

After that, roles change inside the app (Add organizer) or with `setPlayerRole()`.

Known limits:
- There is no rate limiting on `login`. Add one at the Netlify/Cloudflare level before you go public.
- The Apps Script used a global lock so two saves never overlapped. Edge Functions have none. The function writes only the rows that changed, which makes a clash unlikely; two organizers saving the *same match* in the same second would end with the last save.

### 4.1 Switching the website on

1. Fill in `js/config.js` (`supabaseUrl`, `supabaseAnonKey`). That is all: `js/store.js` starts in Supabase mode, and the sign-in screen, dashboards, organizer screens, live board, search and pictures all work through the function.
2. Leave `sheetsUrl` empty (when both are set, Supabase wins).
3. With a blank `supabaseUrl`, the site behaves exactly as before (demo mode or Google Sheets).
4. Sign in as the admin you created above. The Connection page shows "Your Supabase project". Organizers can use **Load sample data** there to fill an empty database with the demo tournaments (demo players sign in with `padel123`; the Supabase minimum is 6 characters).

---

## 5. The service layer (`/services/supabase.js`)

All functions return plain data and throw `Error` with a readable message.

| Function | Who | Purpose |
|---|---|---|
| `signIn(username, password)` / `signOut()` / `getSession()` | all | login (migrates legacy passwords) |
| `createPlayer(data)` | anyone | **register** (login + `players` row) |
| `getMyProfile()` | signed in | own profile incl. phone/address |
| `getPlayers()` / `getPlayer(id)` | signed in | names, level, side, photo |
| `getPlayersWithContact()` | organizer | incl. phone/address |
| `searchPlayers(q, tournamentId)` | signed in | partner search, phones masked |
| `updatePlayer(id, patch)` | owner / admin | profile columns only |
| `setPlayerRole(id, role)` / `deletePlayer(id)` | admin | |
| `getTournaments({activeOnly})` / `getTournament(id)` | public | |
| `createTournament` / `updateTournament` / `deleteTournament` | organizer | blocked when closed |
| `getTeams(tournamentId)` / `getTeamsOfPlayer(pid)` | public | |
| `createTeam({tournamentId, playerIds})` / `joinTeam(teamId, pid)` / `deleteTeam(id)` | player (own team) / organizer | |
| `getGroups(tournamentId)` | public | |
| `getMatches(groupId)` / `getTournamentMatches(tid)` / `getMatch(id)` | public | |
| `updateMatchScore(id, home, away, finish=true)` | organizer | validates, advances winner, closes tournament |
| `updateMatchDetails(id, {courtId,date,time,...})` / `deleteMatch(id)` | organizer | |
| `getCourts()` / `getMedia(tid)` / `getAlerts()` / `markAlertRead(id)` | | |
| `uploadImage(path, file)` | player (own photo) / organizer | returns the public URL |
| `subscribeToMatches(tid, cb)` | public | live scores |

Two details that differ from a naive port:

- **`select('*')` on `players` is refused** (some columns are private). Use the provided functions or list the columns.
- **Scores cannot be written with `.update()`**: the column privilege is withheld on purpose. `updateMatchScore` calls the `save_match_result` function, which is the only way, so the bracket and the auto-close cannot be skipped.

---

## 6. Each operation: Supabase call and the SQL it runs

PostgREST turns the call into SQL; this is what Postgres executes (with RLS conditions added automatically).

### Fetch all players
```js
const { data } = await supabase.from('players')
  .select('id,username,firstName,lastName,gender,level,joinedOn,role,preferredSide,photoUrl').order('firstName');   // = getPlayers()
```
```sql
SELECT id, username, "firstName", "lastName", gender, level, "joinedOn", role, "preferredSide", "photoUrl"
FROM players ORDER BY "firstName";
```

### Fetch tournaments / one tournament
```js
await supabase.from('tournaments').select('*').order('date');                  // getTournaments()
await supabase.from('tournaments').select('*').eq('id', id).maybeSingle();     // getTournament(id)
```
```sql
SELECT * FROM tournaments ORDER BY date;
SELECT * FROM tournaments WHERE id = $1;
```

### Fetch teams by tournamentId
```js
await supabase.from('teams').select('*').eq('tournamentId', tid).order('enrolledOn');
```
```sql
SELECT * FROM teams WHERE "tournamentId" = $1 ORDER BY "enrolledOn";     -- teams_tournament_idx
```

### Fetch groups by tournamentId
```js
await supabase.from('groups').select('*').eq('tournamentId', tid).order('name');
```
```sql
SELECT * FROM groups WHERE "tournamentId" = $1 ORDER BY name;            -- groups_tournament_idx
```

### Fetch matches by groupId
```js
await supabase.from('matches').select('*').eq('groupId', gid).order('round').order('slot');
```
```sql
SELECT * FROM matches WHERE "groupId" = $1 ORDER BY round, slot;         -- matches_group_idx
```

### Insert a new player
Self-registration goes through the Edge Function (it must create the login too):
```js
await createPlayer({ username, password, firstName, lastName, gender, level, phone, address, preferredSide });
```
What the function runs as the service role:
```sql
-- 1. auth.users row created through the Auth admin API (password hashed by Supabase)
INSERT INTO players (id, username, "firstName", "lastName", gender, level, phone, address, "preferredSide", "joinedOn", role, "authId")
VALUES ('p3f9a2c1d4e', 'sam', 'Sam', 'Smith', 'M', 'B', '+9715…', 'Marina', 'right', '2026-10-10', 'player', '<auth user id>');
```
An admin may also insert a player directly (policy `players_insert`): `supabase.from('players').insert({...})`.

### Insert a new team
```js
await createTeam({ tournamentId: 't1', playerIds: ['p3'] });
// partner joins later:
await joinTeam('tm1', 'p4');
```
```sql
INSERT INTO teams (id, "tournamentId", "playerIds") VALUES ('tm…', 't1', ARRAY['p3']);
UPDATE teams SET "playerIds" = ARRAY['p3','p4'] WHERE id = 'tm1';
```
A `BEFORE INSERT OR UPDATE` trigger (`teams_guard`) enforces: tournament exists and is open for registration, 1 player (Americano) or up to 2, no duplicate player in the tournament, the player can only enter themselves, capacity not exceeded, `enrolledOn` filled in.

### Update match score
```js
await updateMatchScore('m1', 6, 2);          // final result
await updateMatchScore('m1', 3, 1, false);   // live score
```
```sql
SELECT * FROM save_match_result('m1', 6, 2, true);
-- inside: validate (Americano sum = scoringTarget, knockout needs a winner, next round not started)
--   UPDATE matches SET "homeScore"=6, "awayScore"=2, status='FINISHED' WHERE id='m1';
--   UPDATE matches SET "homeTeamId" = <winner> WHERE id = <nextMatchId>;      -- winner advances
--   UPDATE draws SET "championId" = <winner>, status='FINISHED' ...            -- after a final
--   UPDATE tournaments SET stage='FINISHED', status='closed', "isActive"=false, "closedAt"=now() ...  -- all draws done
```

### Update player info
```js
await updatePlayer('p3', { firstName: 'Samuel', phone: '+9715…' });
```
```sql
UPDATE players SET "firstName" = 'Samuel', phone = '+9715…' WHERE id = 'p3' RETURNING id, …;
-- RLS adds:  AND (id = current_player_id() OR is_admin())
```
Only these columns are writable: `firstName, lastName, gender, level, phone, address, preferredSide, photoUrl`.

### Delete a team or a match
```js
await deleteTeam('tm1');
await deleteMatch('m1');
```
```sql
DELETE FROM teams   WHERE id = 'tm1';   -- a member during registration, or an organizer
DELETE FROM matches WHERE id = 'm1';    -- organizer, tournament not closed
```
If a policy filters the row out, Postgres reports "0 rows deleted" (no error). The service functions that must succeed (`updatePlayer`, `updateTournament`, `joinTeam`, `updateMatchDetails`) check that and throw a clear message.

---

## 7. RLS policies (exact text is in `supabase/04_rls.sql`)

**Roles:** `anon` (not signed in), `authenticated` (signed in; `players.role` = `player` / `organizer` / `admin`).
**Helpers** (security definer, so policies can read `players` without recursion): `current_player_id()`, `is_organizer()` (organizer or admin), `is_admin()`, `tournament_is_closed(tid)`.

Two layers:

1. **Column privileges (`GRANT`)** — RLS cannot hide columns.
   - Readable by everyone signed in: `players` except `phone, address, passwordHash, salt, authId`.
   - Writable on `players`: only the 8 profile columns. `role`, `username`, `passwordHash`, `salt`, `authId` can never be written from a browser.
   - `matches`: scores and status are not writable (only through `save_match_result`).
   - `alerts`: only `isRead` is updatable.
2. **Policies (rows)**

| Table | anon | player | organizer | admin |
|---|---|---|---|---|
| tournaments | read | read | insert / update / delete while not closed | + may edit closed ones |
| matches, groups, courts, draws, drawTeams, media | read | read | write (courts: always; others: while not closed) | same |
| teams | read | insert/update/delete **own** team during registration | all, while not closed | all |
| players | – | read public columns; update **own** row | read via `players_with_contact()` | update/insert/delete any row; role via `set_player_role` |
| alerts | – | own + broadcast; mark read | + `ADMIN` alerts; insert/delete | same |

The core policies:

```sql
-- Players can only update their own profile; admins can update anyone
create policy players_update on public.players for update to authenticated
  using      (id = public.current_player_id() or public.is_admin())
  with check (id = public.current_player_id() or public.is_admin());

-- Public can read tournaments, matches, groups, courts
create policy tournaments_read on public.tournaments for select to anon, authenticated using (true);
create policy matches_read     on public.matches     for select to anon, authenticated using (true);
create policy groups_read      on public.groups      for select to anon, authenticated using (true);
create policy courts_read      on public.courts      for select to anon, authenticated using (true);

-- Organizer/admin write, and a closed tournament is read-only
create policy matches_write on public.matches for all to authenticated
  using      (public.is_organizer() and public.tournament_is_editable("tournamentId"))
  with check (public.is_organizer() and public.tournament_is_editable("tournamentId"));
```

**"Admin can update everything"** is true for rows, with three deliberate exceptions an admin cannot do straight from the browser: change `role` (use `setPlayerRole`), write `passwordHash`/`authId`, and write match scores (use `updateMatchScore`). This protects against a stolen admin session silently promoting accounts or rewriting results. Admins can also edit closed tournaments; remove `public.is_admin() or` from `tournament_is_editable` in `03_functions.sql` if you want closed tournaments frozen for everyone.

Caveat: broadcast alerts (`userId = ''`) share **one** `isRead` flag, so the first player who reads one marks it read for everybody. To make it per-player you need an `alert_reads(alertId, playerId)` table; I did not add it because it changes how the app counts unread.

---

## 8. Where the tournament rules run now

Everything the old script did runs in the `api` function with the same `js/engine.js`: building groups, round robin and Americano rotation, Main/Plate brackets, byes, alerts, delete-player cleanup. The browser is not trusted for any of it.

Two layers protect the data, and they agree with each other:
- The **function** (service role, bypasses RLS) enforces the engine's rules for the website.
- The **database** (RLS, privileges, `save_match_result`, the enrolment trigger) enforces the same essentials for anyone who talks to the database directly with the public key, for example someone using the console with your anon key.

---

## 9. Final checklist

**Supabase project**
- [ ] Create project (region closest to Dubai users); save the DB password.
- [ ] Settings → API: copy Project URL and **anon** key. Keep the service_role key out of Git and out of the site.
- [ ] Authentication → Email: confirm-email **off**; public sign-ups **off**.

**Database**
- [ ] Back up the Google Sheet (File → Make a copy).
- [ ] Run `02_upgrade_existing.sql` (only if you created tables by hand), then `01`, `03`, `04`, `05`, `06`, each with *Success*.
- [ ] Import the CSVs in order; compare row counts with the sheet.
- [ ] `select * from players where "authId" is null;` — everyone is expected to be listed (they link at first login).
- [ ] Table Editor → each table shows the **RLS enabled** badge.

**Auth**
- [ ] Authentication settings from section 4 (confirm email off, sign-ups off, minimum password length 4).
- [ ] `supabase functions deploy api --no-verify-jwt`.
- [ ] Log in as yourself from the site. Check: `players.authId` is now filled and `passwordHash` is empty.
- [ ] `update players set role='admin' where username='…'` for the first admin.

**App**
- [ ] `js/config.js` has `supabaseUrl` and `supabaseAnonKey`.
- [ ] Import `services/supabase.js`; replace each Sheets call using section 6.
- [ ] Replace picture uploads with `uploadImage()`; save the returned URL in `photoUrl` / `imageUrl`.
- [ ] Replace polling with `subscribeToMatches()`.

**Security tests (do these in a private window)**
- [ ] Not signed in: tournaments/matches/groups/courts load; players, alerts return "permission denied".
- [ ] As a player: edit own profile works; editing someone else changes nothing; `update players set role='admin'` is rejected.
- [ ] As a player: cannot call `updateMatchScore` ("Only organizers…").
- [ ] As an organizer: save a result, check the winner appears in the next round; finish the final and check the tournament became `closed`.
- [ ] Closed tournament: organizer edits are rejected.
- [ ] Run the automated checks once: `cd supabase/tests && npm i @electric-sql/pglite && node run.mjs` → `107 passed, 0 failed`; then `node api.test.mjs` (server + store) and `node ../../services/test.mjs`.

**Go-live**
- [ ] `js/config.js` has the Supabase values and `sheetsUrl` is empty (section 4.1).
- [ ] Announce the cut-over; set the Sheet to view-only.
- [ ] Keep the Sheet for two weeks, then archive it.
- [ ] Rotate any Apps Script secrets (`SECRET`, the old web-app URL) and delete the web-app deployment.

## 10. Update 10 (ranking draws, Excel export, WhatsApp) — what changes in Supabase
1. SQL Editor: run `01_schema.sql` again (it now ends with `add column if not exists` for `players.ranking`, `players.email`, `tournaments."whatsappGroupLink"`), or `02_upgrade_existing.sql` if your tables came from the first list. Then run `03_functions.sql` (`get_my_profile()` / `players_with_contact()` now also return `ranking` and `email`) and `04_rls.sql`.
2. Privacy: `ranking` is readable by every signed-in user, `email` is private like `phone`. A player can edit their own `email` but **not** `ranking`; organizers set rankings through the `api` function (action `user/edit`).
3. Redeploy: `node tools/build-edge.js` then `supabase functions deploy api --no-verify-jwt`. The function gains the action `exportPlayersExcel` (organizers only, returns the file as base64).

## 11. Update 11 (Both Side, new skill levels) — what changes in Supabase
1. SQL Editor: run `01_schema.sql` again. Its last block converts old values once: `INTERMEDIATE` -> `C`, `ADVANCED` -> `C_PLUS` in `players.level` and `tournaments.level`. `preferredSide = 'BOTH'` needs no change (plain text column).
2. Rebuild and redeploy the function: `node tools/build-edge.js` then `supabase functions deploy api --no-verify-jwt`. The function converts old level values sent by an old browser tab.


## 12. Update 12 (Tournament Type, gender rule, Finish, History, League) — what changes in Supabase
- `01_schema.sql`: `tournaments.category` (`MEN`/`LADIES`/`MIX`, default `MIX`, check constraint), `tournaments."leagueId"` (default `''`), new table `leagues`. Existing tournaments are set to `MIX`.
- `02_upgrade_existing.sql`: lists the two new tournament columns for hand-made tables.
- `03_functions.sql`: `_gender_fits(category, gender)`; `teams_guard` refuses a browser user (not an organizer) who enters a tournament that does not fit their gender, and refuses a partner who does not fit; `search_players` hides players who do not fit the tournament.
- `04_rls.sql`: RLS on `leagues` (everyone reads, organizers write); organizers may update `category` and `leagueId`.
- `05_indexes.sql`: index on `tournaments."leagueId"`.
- Edge Function `api`: new routes `tournament/finish`, `tournament/withdrawPlayer`, `history` (`players/history`); `category`, `leagueId` and the `leagues` table are read and written. Rebuild with `node tools/build-edge.js` and redeploy.


## 13. Update 13 (League module) — what changes in Supabase
- `01_schema.sql`: `leagues` gets `code, gender, startDate, weeks, totalGames, weekday, startTime, endTime, courtIds`; new tables `leagueDivisions`, `leagueMembers`, `leagueWeeks`, `leagueEntries`, `leagueMatches`, `leagueRankings` (all idempotent; deleting a league cascades).
- `04_rls.sql`: league tables are readable by **organizers only** and writable only by the api (service role). The old public read of `leagues` is removed: players read their own league through the api, which applies the visibility rules.
- `05_indexes.sql`: indexes on the new tables.
- Edge Function `api`: new routes `league/*` (see README Update 13) and league filtering in `snapshot` / `act` responses. Rebuild with `node tools/build-edge.js` and redeploy (`supabase functions deploy api --no-verify-jwt`).
- Order: run `01`, `03`, `04`, `05` (safe to re-run), then redeploy the function. Execute rights: no new SQL functions, so nothing else to grant.


## 14. Update 14 (League v2, waiting list) — what changes
- **Supabase:** re-run `01_schema.sql` (adds `tournaments."waitingList"`, `"leagueEntries"."outAt"`, new `"leagueRankings"` columns and the `"waitingList"` table), then `03`, `04` (RLS: waiting list readable by everyone, written only by the api; organizers may update `waitingList` on tournaments) and `05`. Rebuild the function with `node tools/build-edge.js` and redeploy (`supabase functions deploy api --no-verify-jwt`). No new SQL functions, nothing extra to grant.
- **Apps Script:** paste the new `Code.gs` (`node tools/build-appsscript.js`), run `setup` once (SCHEMA_VERSION 10 adds the `WaitingList` sheet and the new columns), then Deploy → Manage deployments → new version.
- Existing league rankings are rebuilt with the new fields the next time a league day changes.


## 15. Update 15 (sub rules, per-division points) — what changes
No schema change. Rebuild the engine copies (`node tools/build-edge.js`, `node tools/build-appsscript.js`), redeploy the `api` function (`supabase functions deploy api --no-verify-jwt`) and paste the new `Code.gs` into Apps Script (new deployment version). Ranking rows are recalculated with the new points the next time a league day changes; days already played keep their stored points until then.


## 16. Update 18 — email removed from registration
No schema change: `players.email` (Supabase) and the `email` column (Sheets) are kept as optional, unused columns. Redeploy the `api` function (`supabase functions deploy api --no-verify-jwt`) so registration stops reading `email`. Players log in with their username exactly as before.


## 17. Update 19 — league waiting list and promotion / demotion
Re-run `supabase/01_schema.sql` (safe to re-run: adds `leagueMembers.seed`, allows kind `WAITING`, adds `leagueDivisions.promote/demote` and `leagues.movedWeek`, all empty so the engine fills the defaults). Then `node tools/build-edge.js` and `supabase functions deploy api --no-verify-jwt`. Apps Script users paste the new `Code.gs` and run `setup` once.

Update 19c: re-run `supabase/01_schema.sql` again (adds `leagues.movementWeek`), rebuild and redeploy the `api` function. Duplicate `leagueEntries` / `leagueMembers` rows are deleted automatically on the first read.


## 18. Update 22 — Div Organizer
Re-run `supabase/01_schema.sql` (adds `"leagueWeeks"."divOrganizerId"`, default empty), then rebuild and redeploy the `api` function. Apps Script: paste the new `Code.gs`, run `setup` once (adds the `divOrganizerId` column to the `LeagueWeeks` sheet). Direct SQL: `alter table public."leagueWeeks" add column if not exists "divOrganizerId" text not null default '';`

## 19. Update 23 — themes
- **Supabase:** run `supabase/01_schema.sql` again, or just `alter table public.players add column if not exists "preferredTheme" text not null default 'default';`, then re-run `supabase/04_rls.sql` (grants for the new column) and redeploy the `api` function (`node tools/build-edge.js` first).
- **Apps Script:** paste the new `Code.gs` (`node tools/build-appsscript.js`), run `setup` once (SCHEMA_VERSION 13 adds the `preferredTheme` column to Players), then Deploy → Manage deployments → new version.
- Demo mode needs nothing.

## 20. Update 24 — installable app (PWA)
No database or backend change. Upload the whole folder (new: `manifest.json`, `service-worker.js`, `offline.html`, `icons/`, `splash/`, `js/pwa.js`, `docs/`). The site needs HTTPS. `netlify.toml` already sends the right headers; on another host make sure `service-worker.js` and `manifest.json` are not cached for long.

## 21. Update 25 — gallery bucket
- **Supabase:** re-run `supabase/01_schema.sql` (adds `media.path`) and `supabase/06_storage_realtime.sql` (creates the public bucket `tournament-gallery` and its policies), then redeploy the `api` function (`node tools/build-edge.js` first). SQL only: `alter table public.media add column if not exists path text not null default '';` and create the bucket in Storage → New bucket → name `tournament-gallery`, Public.
- Existing gallery links keep working (they have no storage path, so deleting them removes only the row).
- **Apps Script:** paste the new `Code.gs`, run `setup` once (SCHEMA_VERSION 14 adds `path` to Media). Google-Sheet mode still takes image links.

## 22. Update 26 — league picture, tournament status tabs, grouped My Games
- **Supabase:** run `alter table public.leagues add column if not exists "imageUrl" text not null default '';` (or re-run `01_schema.sql`), then redeploy the `api` function (`supabase functions deploy api`).
- **Apps Script:** paste the new `Code.gs`, run `setup` once (SCHEMA_VERSION 15 adds the `imageUrl` column on `Leagues`) and redeploy the web app.
- No other changes; league pictures live in the existing `images` bucket under `leagues/`.

## 23. Update 26b — test tournaments
- **Supabase:** run `alter table public.tournaments add column if not exists "isTestTournament" boolean not null default false;` (or re-run `01_schema.sql`) and redeploy `api`.
- **Apps Script:** paste the new `Code.gs`, run `setup` once (SCHEMA_VERSION 16 adds `isTestTournament`), redeploy the web app.

## 24. Update 26c — Create Match
- **Supabase:** re-run `01_schema.sql` (creates `public."playerMatches"`), `04_rls.sql` and `05_indexes.sql`, then redeploy `api`.
- **Apps Script:** paste the new `Code.gs` and run `setup` once (SCHEMA_VERSION 17 adds the `PlayerMatches` sheet), then redeploy the web app.

## 25. Update 26d — player pop-up, singles, result blocks
- **Supabase:** re-run `01_schema.sql` (adds `type`, `resultBlocks`, `winnerId`, `loserId` to `"playerMatches"`, idempotent), then redeploy `api`.
- **Apps Script:** paste the new `Code.gs`, run `setup` once (SCHEMA_VERSION 18), redeploy the web app.

## 26. Update 26e — career match statistics, one-game dashboard, filters
- No schema change. **Supabase:** redeploy the `api` function. **Apps Script:** paste the new `Code.gs` and redeploy the web app (running `setup` is not needed).

## 27. Update 26f — gender rules, tie, Show Matches, menu
- No schema change (a tie is a locked match with no winner). **Supabase:** redeploy the `api` function. **Apps Script:** paste the new `Code.gs` and redeploy the web app. The PWA updates itself; users may need to reopen the app once.
