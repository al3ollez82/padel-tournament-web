# Data Protection Audit: JVT Padel Community (padel-tournament-web)

Audit date: 21 December 2026. Code base: `main` at 26cz-1 (commit b856dbf). Auditor: Claude (AI), for the owner Ali Kasem.
Scope: the whole repository (browser app, Supabase SQL migrations 01-59, edge functions `api` and `smm`, the Reel render
worker, Netlify configuration, legal pages) plus read-only, anonymous probes of the live Supabase project (HTTP status and
row counts only; no personal data was downloaded or printed).

This document describes what the application **actually does**. It is not legal advice and does not state that the
application is compliant with any law. Items that need a lawyer or the owner are marked **[LEGAL]** or **[OWNER]**.

---

## 1. Architecture in one paragraph

A static PWA (vanilla JS, Netlify) talks to **one** Supabase Edge Function, `api` (`supabase/functions/api/core.js`), with a
JSON body `{ action, token, ... }`. The function verifies the caller's Supabase Auth token, reads the caller's role from
`players` on every call, runs the business rules (`js/engine.js`, the same code the browser runs in demo mode), and writes
with the **service role** key. The browser never writes tables directly (`js/store.js` has no Supabase client), but the
token it holds is a real Supabase Auth access token, so anything the SQL grants allow to `authenticated` can also be called
straight against PostgREST with the public anon key. A second function, `smm`, runs the Social Media Manager (admins and
organizers only). A Node worker renders Instagram Reels and talks only to `smm`.

## 2. Personal data inventory (database)

Classification used: **C** = contact data (private), **I** = identity / profile (community-visible), **S** = sporting record
(public inside the community), **A** = account / security, **T** = technical / audit, **M** = media (pictures),
**F** = free text written by people. No payment card data, no dates of birth, no IP addresses, no device identifiers,
no precise location and no health data are stored anywhere in the code base (verified by search).

| Table | Personal columns | Class | Purpose | Who can read it (verified) | Retention today |
|---|---|---|---|---|---|
| `players` | `firstName`, `lastName`, `gender`, `level`, `preferredSide`, `photoUrl`, `ranking`, `role`, `joinedOn`, `is_jvt_resident` | I/S | account, team building, rankings | signed-in users through the API (`publicState`); `authenticated` can also SELECT these columns directly (column grant in `04_rls.sql`, row filter `players_read` / `player_listable`) | kept until an organizer deletes the user (hard delete) |
| `players` | `phone`, `address`, `email` | C | contact by organizers and partners, WhatsApp messages, password e-mails | the player, organizers and admins; **`phone` is also shown to every signed-in user in the profile pop-up** (`E.playerProfile`, by design: "Contact on WhatsApp") | same |
| `players` | `username`, `authId`, `passwordHash`, `salt`, `blocked`, `is_approved`, `approval_status`, `approved_by`, `approved_at`, `is_test_player` | A | sign-in, approval | server only (no column grant for the secrets) | `passwordHash`/`salt` emptied after the first Supabase login |
| `auth.users` (Supabase) | internal e-mail `username@players.jvtpadel.app`, password hash | A | sign-in | Supabase only | **not removed** when an organizer deletes a player (orphan login) |
| `teams`, `waitingList`, `pairs` (view), `groups.playerIds`, `drawTeams` | player ids | S | entries, pairs | **anonymous** (anon role) can read ids (live probe: HTTP 206). Ids alone do not name a person, because `players` is not readable by anon | kept with the tournament |
| `matches`, `draws`, `group_rankings` | player ids, scores | S | results | anonymous read | kept with the tournament |
| `leagues*` (7 tables) | player ids, attendance, positions, points | S | leagues | organizers (direct), members through the API | kept |
| `playerMatches` | player ids, results, `createdBy` | S | player-created matches | signed-in users | kept |
| `alerts` | `userId`, `title`, `body` (registration alerts contain name, e-mail and phone) | C/T | in-app notifications | the player (own) and organizers (ADMIN alerts) | **deleted after 24 hours** (`E.liveAlerts` + `readState`) |
| `approvalLog` | organizer and player names | T | who approved whom | organizers | kept forever |
| `media` + bucket `tournament-gallery` | pictures of people at tournaments | M | gallery | **public** (anon) | kept until deleted by an organizer |
| bucket `images` | profile pictures `players/player-<uuid>.jpg` | M | avatars | **public URLs**; before this release anon could also **list** the folder (live probe: 77 entries listed) | kept |
| `notification_queue` | `recipient` (full international number), `body` (message text with the first name), `player_id` | C | WhatsApp queue and history | service role only | **kept forever** |
| `notification_audit` | masked number, player id | T | WhatsApp audit | service role only | kept forever (append-only) |
| `notification_prefs` | WhatsApp on/off | T | operational opt-out | service role only | kept |
| `events*` (`51`, `53`, `58`) | player ids, group membership, `event_players.source_name` (name as written in an imported document), `event_imports` (the uploaded document text), audit | S/F | Events module | service role only; players see their events through the API | kept |
| `market_*` (`55`) | listings (free text, optional `contact_phone`), Lost & Found private details, reports, views and contacts (who opened a listing), moderation history | C/F/T | Marketplace | service role only; phone only through `market/contact` | listings expire (settings `expiry_days`); views/contacts kept |
| `smm_*` (`43-50`) | photos/videos of players, AI texts, Instagram account id and **encrypted** token (`SMM_TOKEN_KEY`) | M/A | Instagram publishing | service role only | kept |

Browser storage (no cookies are set by the app; verified, `document.cookie` is never used):
`localStorage`: `padel.session` (sign-in token), the cached state of the last signed-in user (for organizers this contains
everyone's phone, e-mail and address), theme, demo data, seen-alert ids, notification "asked" flag. `sessionStorage`:
splash flag, return address after an invite link.

## 3. API and backend audit

All routes are in `core.js` `handle()` plus `events/service.js`, `market/service.js`, `whatsapp/*` and the `smm` function.

| Route group | Personal data | Who | Finding |
|---|---|---|---|
| `login`, `refresh`, `register`, `forgotPassword` | username, password, registration fields | anyone | OK. `login` answers "No account with that username" vs "Incorrect password" (username enumeration, low). `forgotPassword` **immediately replaces** the password of any account that has an e-mail and mails a temporary one: anybody who knows a username can lock that person out until they read the mail (availability risk, P1 recommendation, not changed: business behaviour). |
| `snapshot`, `act` | whole state | signed-in | `publicState` blanks other players' `phone`, `email`, `address`, `joinedOn` for non-organizers and filters league data. OK. |
| `players/profile` | phone + WhatsApp link of any player | signed-in | **By design every member sees every member's phone number.** No way for a player to hide it. Addressed by the new "Profile visibility" switch (default keeps today's behaviour). |
| `players/search`, `pmatches/players`, `partners/*` | names; phone used for matching, returned masked or not at all | signed-in | OK. Searching by 3+ digits confirms that a number belongs to someone (low). |
| `players/export` | name, phone, ranking, picture link | organizers | OK (role checked twice). |
| `user/edit`, `user/delete` | profile | organizers | `deleteUser` **hard-deletes** the player and removes every match they played in, in every tournament, including closed ones: other players' history and statistics change. The Supabase Auth login is left behind. A player cannot delete their own account. |
| `seed` | replaces all competition data | organizers | Any organizer can overwrite every tournament (integrity risk, P1 recommendation: admin only / empty database only). Not changed (business decision). |
| `pmatches/invite` | match basics + creator's name | **anyone** | Intentional (invite link). Low. |
| `whatsapp/*` | numbers, message bodies | admins; `tick` also with the cron secret | OK. |
| `events/*`, `market/*` | see their docs | checked per route | OK in this audit; market phone numbers only through `market/contact`. |
| `smm` | photos, AI texts | admins / organizers with access, real 401/403 | OK. |

## 4. Supabase (direct database access)

Verified by loading every migration into Postgres (PGlite) with Supabase's default privileges, and by anonymous live probes.

| # | Finding | Evidence | Severity |
|---|---|---|---|
| D1 | A signed-in player can **UPDATE their own `players` row directly** through PostgREST (column grant on `firstName`, `lastName`, `gender`, `level`, `phone`, `email`, `address`, `preferredSide`, `preferredTheme`, `photoUrl`; policy `players_update`). This skips every engine validation and the organizer-only rule for profile edits (the app only lets organizers edit names and phones). Already noted in the 2 Dec 2026 escaping audit, not fixed then. | `04_rls.sql` lines 31-34 | **P0** (broken authorization) |
| D2 | A signed-in player can INSERT / UPDATE / DELETE their own `teams` rows directly while a tournament takes entries (`teams_*` policies). Database triggers enforce capacity, one team per player, gender and the closed state, so this is a designed direct-access path (`services/supabase.js`). The gap: **blocked, pending and rejected accounts** were still "themselves" to these policies, because `current_player_id()` ignored `blocked` and `approval_status`; a pending registrant can obtain a token straight from Supabase Auth (internal e-mail `username@players.jvtpadel.app` + their password) and enter tournaments before approval. | `03_functions.sql` `current_player_id`; `04_rls.sql` teams policies | **P0** |
| D3 | `league_sync_week_status(text)` is `SECURITY DEFINER`, has **no permission check** and is executable by **anon**: anyone can mark a league day finished and close or reopen a whole league. | `12_league_round_save.sql`; probe of `has_function_privilege` | **P0** (integrity) |
| D4 | 15 other `SECURITY DEFINER` write functions created after `03_functions.sql` are executable by **anon** (Supabase grants EXECUTE by default). Each checks the role inside, so no exploit was found; defence in depth is missing. `find_group_id` and `_group_player` (lookups without a check) are callable anonymously. | probe output | P1 |
| D5 | Anonymous users can **list** every profile picture in the public `images` bucket (`images_read` policy; live probe listed 77 files). Pictures of people's faces can be bulk-downloaded without signing in. | `06_storage_realtime.sql`; live probe | **P0** (exposure) |
| D6 | Tables created after `04_rls.sql` (`settings`, `themes`, `group_rankings`, `approvalLog`) inherit `ALL` privileges for anon/authenticated through default privileges. RLS has no write policy on them, so writes are refused today, but one permissive policy would open them. | probe | P2 |
| D7 | All newer modules (WhatsApp, Events, Marketplace, SMM) follow the safe pattern: RLS on, no policies, `revoke all` from anon/authenticated, service role only. | migrations 42-59 | OK |
| D8 | The anon key in `js/config.js` is the publishable key (public by design). No service-role key, API key or token is in the repository (searched). | `js/config.js` | OK |

## 5. Third-party services (verified in code)

| Provider | Purpose | Personal data sent | Necessary? | Location / transfer | Controls today | Notes |
|---|---|---|---|---|---|---|
| Supabase (database, Auth, Storage, Edge Functions) | everything | all data | yes | the project's region is set in the Supabase dashboard **[OWNER: confirm region]** | RLS, service-role key server-side | cross-border transfer if the region is outside the UAE **[LEGAL]** |
| Netlify | hosting the static site | IP address and request logs of every visitor (Netlify's own logs) | yes | Netlify's infrastructure **[OWNER]** | security headers in `netlify.toml` | |
| Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) | web fonts | **every visitor's IP address and browser details on every page load**, including the legal pages | no (fonts can be self-hosted) | Google, outside the UAE | none | Removed in this release: fonts are self-hosted |
| UltraMsg (WhatsApp; Meta Cloud API ready as an alternative) | operational notifications | international phone number, first name, message text (tournament, partner, court, time) | yes, for the feature; players can opt out | provider's servers **[OWNER]** | secrets `ULTRAMSG_*`; test players never messaged; master switch | no marketing messages exist today |
| Resend | "forgot password" e-mails | e-mail address, first name, temporary password | yes, for the feature | Resend **[OWNER]** | secret `RESEND_API_KEY` | |
| Anthropic (Claude API) | AI planner (`ai/plan`), Events importer (`events/analyze`, `events/ask`), Social Media Manager texts | player and team **names**, court and schedule data, the text of uploaded event documents, event records; no phone/e-mail/address found in the prompts | optional features | Anthropic **[OWNER/LEGAL: transfer]** | organizer/admin only, rate limits | |
| Meta Instagram Graph API / Facebook Login | publishing posts, stories, Reels | photos and videos that may show players, captions that may name players | optional | Meta | encrypted token, approvals tied to content hash, admins only publish | needs a media/photo consent policy **[LEGAL]** |
| WhatsApp deep links (`wa.me`, `chat.whatsapp.com`) | contact buttons, group links | nothing is sent by the app; the user's own WhatsApp opens | n/a | n/a | n/a | |
| Render worker (`worker/smm-render`) | Reel rendering | photos/videos of players | optional | wherever the owner runs it **[OWNER]** | `SMM_WORKER_SECRET` | |

No analytics, advertising, tracking pixels, error monitoring or payment providers were found.

## 6. Registration and consent (before this release)

- One registration form (`V.register` in `js/player.js`): first and last name, gender, skill level, phone, address,
  preferred side, username, password, optional picture. All fields except the picture are required.
- **No privacy notice, no Terms, no consent checkbox, no consent record, no policy version, no marketing opt-in** existed.
  The Privacy Policy and Data Deletion links sat under the sign-in form only.
- Organizer and admin accounts are made by role changes (`addOrganizer`, `set_player_role`), not by a separate sign-up.
- Tournament and league enrolment have no privacy step (they use the existing account).
- WhatsApp: players are **opted in by default** to operational messages and can switch them off in Profile
  (`notification_prefs`, audited OPT_IN/OPT_OUT). There is no marketing channel and no marketing consent.

## 7. Public vs private data

| Surface | Shown | Who | Recommendation |
|---|---|---|---|
| Profile pop-up | name, picture, **phone + WhatsApp button**, gender, level, side, statistics | every signed-in member | let each player hide the phone (implemented, default unchanged) **[OWNER: should the default be hidden?]** |
| Rankings, results, draws, live scores | names, scores | signed-in members (API); ids only to anon | keep (legitimate tournament information) |
| Profile pictures | picture | anyone with the link | keep links public (needed by `<img>`), stop anonymous listing (done) |
| Tournament gallery | pictures | anyone | needs a photo policy **[LEGAL/OWNER]** |
| Organizer screens, Excel export | contact data | organizers | keep; organizer laptops cache it in `localStorage` (warn organizers to sign out on shared devices) |

## 8. Deletion, export, correction (before this release)

- Deletion: only `deleteUser` by an organizer (hard delete, removes matches in closed tournaments too, leaves the Supabase
  login, cascades Marketplace rows through the foreign key, keeps WhatsApp history with the full number).
- Export: none for players (organizers can export a player list to Excel).
- Correction: players can change e-mail, picture and password; name, phone, address, gender, level only by an organizer.
- Consent withdrawal: WhatsApp switch only. No other consent existed.
- Retention: alerts 24 h; Marketplace listings expire; everything else is kept forever. Backups are Supabase's
  (plan-dependent) **[OWNER: check the plan's backup retention]**.
- `/data-deletion` page described an e-mail process ("typically processed within 30 days"): this is a promise the owner
  must keep or change **[OWNER]**.

## 9. Junior players

No date of birth, age, age category, guardian or junior field exists anywhere (searched code and SQL). Categories are
Men / Ladies / Mix. The app cannot tell whether a player is under 18, and registration does not ask. **[LEGAL/OWNER]**:
see section 10.

## 10. Legal assessment (summary; full references in the implementation plan)

**Confirmed requirements (text of the law):**
- UAE Federal Decree-Law No. 45 of 2021 (PDPL), in force since 2 January 2022: consent must be provable, clear and
  withdrawable (Art. 6); data protection by design and a processing record (Art. 7); breach notification to the Data Office
  and to affected people (Art. 9, timelines set by Executive Regulations); rights to information/access (Art. 13),
  portability (Art. 14), correction and erasure (Art. 15), restriction (Art. 16), objection to direct marketing (Art. 17);
  appropriate security (Art. 20); cross-border transfer rules (Arts. 22-23).
- UAE Federal Decree-Law No. 26 of 2025 on Child Digital Safety (in force 1 January 2026, one-year adjustment period per
  published summaries): applies to platforms directed at UAE users; "child" = under 18; stricter rules under 13.

**Depends on jurisdiction / activity:**
- Whether the PDPL applies or the club is covered by an exclusion, and the status of the PDPL **Executive Regulations**
  (reported as not yet issued in 2026; breach deadlines and transfer lists depend on them).
- GDPR (Regulation (EU) 2016/679) only if the club is established in the EU or targets/monitors people in the EU (Art. 3).
- Whether this app is a "digital platform" under the Child Digital Safety law, and its risk classification.
- UAE rules on commercial messages (TDRA policy on unsolicited electronic communications; Cabinet Resolution No. 56 of 2024
  on telemarketing) if promotional WhatsApp messages are ever sent.

**Best practice (not a legal claim):** no third-party fonts, least-privilege SQL grants, append-only consent and privacy
audit records, export in JSON, anonymisation instead of deleting sporting history.

**Open legal questions:** lawful basis for showing phone numbers to all members; retention periods; whether minors may
join and with what consent; photo/Instagram publication consent; transfer safeguards for Supabase/Anthropic/UltraMsg/Resend/
Netlify/Meta; who is the controller (club, community, Ali personally); whether a DPO is needed (Art. 10).

Sources: see `docs/DATA_PROTECTION_IMPLEMENTATION_PLAN.md`, "Legal references".
