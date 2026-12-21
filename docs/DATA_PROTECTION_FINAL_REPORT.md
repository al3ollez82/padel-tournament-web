# Data Protection Final Report (release 26da-1, 21 December 2026)

Companion documents: `docs/DATA_PROTECTION_AUDIT.md` (findings and evidence) and
`docs/DATA_PROTECTION_IMPLEMENTATION_PLAN.md` (P0/P1/P2 plan, legal references). Nothing in this report is legal advice,
and it does **not** claim that the app complies with any law. It lists the controls that now exist, what was tested, and
what still needs the owner or a lawyer.

## 1. Audit summary

- The app is a vanilla JS PWA on Netlify with one Supabase edge function (`api`) holding the business rules; the browser
  also talks to Supabase directly with the public key and a real sign-in token, so database grants and row policies are a
  real security boundary.
- Personal data held: name, username, gender, level, preferred side, phone, address, email, profile picture, password hash
  (legacy), approval and blocked status, residency, results, attendance, alerts, WhatsApp message content, marketplace
  listings and contacts, event membership, Instagram account token (encrypted). No date of birth, payment data, location or
  analytics.
- Third parties: Supabase (database, auth, storage, functions), Netlify (hosting), UltraMsg / Meta (WhatsApp), Resend
  (password e-mails), Anthropic (AI planning and import), Meta Instagram Graph API, the Reel render worker. Google Fonts
  was a fourth-party request on every page load (now removed).
- Main findings (D1–D8 in the audit): players could rewrite their own organizer-controlled profile fields directly
  (D1); blocked / pending / refused accounts acted as themselves in database rules (D2); one internal function callable by
  anyone (D3) and many SECURITY DEFINER functions callable without sign-in (D4); profile picture list readable anonymously
  (a read-only live probe listed 77 files) (D5); older tables kept broad default grants (D6). Newer modules (events,
  marketplace, social, WhatsApp) were already locked to the service role (D7). No secrets in the repository (D8).
- Privacy gaps: no consent or notice at registration, no record of what anyone agreed to, no way to see, download, correct
  or delete one's own data, deletion by organizers destroyed other players' match history and left the login, phone
  number visible to every member with no choice, no separation of marketing and operational messages, no retention rules,
  no incident register.

## 2. Findings fixed

| Id | Finding | Fix | Where |
|---|---|---|---|
| P0-1 / D1 | Players could change their own name, phone, address, gender, level, side | Column grant narrowed to `email`, `preferredTheme`, `photoUrl`; direct insert revoked | `supabase/60_data_protection.sql` (A2) |
| P0-2 / D2 | Blocked / pending / refused accounts acted as themselves | `current_player_id()` / `current_player_role()` return nothing for them (organizers and admins never locked out) | migration 60 (A1) |
| P0-3 / D3 | `league_sync_week_status` callable by anyone | EXECUTE only for the service role | migration 60 (A3) |
| P1-1 / D4 | 21 SECURITY DEFINER functions callable without sign-in | EXECUTE revoked from `public` and `anon` (signed-in users keep what they had) | migration 60 (A4) |
| P0-4 / D5 | Anonymous listing of the `images` bucket | Policy `images_read` dropped; single public picture URLs still work | migration 60 (A5) |
| P2-5 / D6 | Broad grants on `themes`, `group_rankings`, `approvalLog`, `settings` | Writes revoked from `anon` / `authenticated` | migration 60 (A6) |
| P0-5 / P1-2 | No consent record | Required privacy acknowledgement, optional unticked marketing box, versioned consent records | `js/ui.js`, `js/player.js`, `js/store.js`, `core.js`, `privacy/service.js` |
| P1-3 | Legal pages incomplete (policy mentioned analytics that do not exist; omitted phone, WhatsApp, AI, address) | Six pages rewritten / added | root `*.html` |
| P1-4 | No self-service rights | Privacy Center | `js/privacy.js` |
| P1-5 | Deletion destroyed shared history and kept the login | Anonymisation (keeps results as "Former player", removes contact data, picture, login, message content) | `privacy_anonymize_player`, admin page |
| P1-6 | Phone visible to all members | "Show my phone number to other players" switch (default on = previous behaviour) | `core.js` profile, `privacy_preferences.show_phone` |
| P1-7 | No marketing / operational split | `promotion` WhatsApp event only for opted-in players | `notifications/service.js`, `templates.js` |
| P2-1..P2-4 | No admin tools, retention, incidents, headers; Google Fonts request | Admin page, retention framework, incident register, HSTS + Permissions-Policy, self-hosted fonts | `js/privacyadmin.js`, `netlify.toml`, `css/fonts.css` |

## 3. Features implemented

- **Legal pages** (static, no sign-in, responsive, theme-consistent, versioned, each linking to all others):
  `/privacy-policy` v2.0, `/terms-and-conditions` v1.0, `/cookie-policy` v1.0, `/data-protection` v1.0,
  `/data-deletion` v2.0, `/contact-privacy`. The Meta App Review sections of the old policy and deletion page are kept.
  Linked from sign-in, registration, Settings, Profile and the Privacy Center.
- **Registration**: notice text, required acknowledgement (server refuses without it), optional unticked "club news on
  WhatsApp"; declining marketing never blocks registration. Consents stored with document version, time and source.
- **Privacy & my data** (`#/privacy`, every signed-in person including non-JVT players): account data, JSON download of
  everything held (tournaments, leagues, matches, alerts, WhatsApp messages, marketplace, events, consents, requests),
  correction request, phone visibility, club-news switch, match-message switch, requests (access, copy, correction,
  deletion, objection, restriction, question, other) with cancel, delete-account request, consent history, current policy
  versions, "please read our updated policies" banner when a new version is published, links to the privacy contact page.
- **Data protection** (`#/coach/privacy`, role admin only, checked on the server): request dashboard with status, answer
  and own target date (the person gets an alert when it closes); person view with consents, requests, export and
  anonymisation (typed username, refused while in a running tournament, open league or live listing; admins cannot be
  anonymised); consent overview; document versions (draft / current / retired); retention settings; incident register;
  append-only audit log (who viewed, exported, anonymised, changed settings).
- **Retention framework**: categories `whatsapp_content` (redact), `rejected_registrations` (anonymise) automated;
  `closed_privacy_requests`, `marketplace_closed`, `security_incidents` reviewed by hand; `tournament_records` kept.
  **No period is filled in**; nothing runs until an admin sets a period, switches the category on, previews and types RUN.
- **Cookies**: the app sets no cookies and has no analytics or advertising, so no consent banner is shown; the Cookie
  Policy lists the browser storage used (sign-in, theme, cached data). If optional tracking is ever added, a banner with
  prior consent is needed first.
- **Juniors**: the app holds no age data, so no junior flow was built. The Terms and Policy carry a marked clause for the
  owner's decision (see section 8).

## 4. Database changes (`supabase/60_data_protection.sql`)

Backward compatible; no table dropped, no row deleted, no column removed.

- Grants / policies: A1–A6 above.
- New tables (RLS on, no grants to `anon` / `authenticated`): `privacy_documents` (seeded privacy-2.0, terms-1.0,
  cookies-1.0, marketing-1.0 as current), `privacy_consents` (append-only by trigger), `privacy_preferences` (FK to
  players), `privacy_requests`, `privacy_audit` (append-only), `data_retention_policies` (seeded, periods null, all off),
  `security_incidents`. Indexes on player and time columns.
- Functions (service role only): `privacy_anonymize_player(jsonb)`, `privacy_retention(jsonb)`.
- Rollback: each grant change has its previous line named in the plan; the new tables can be left in place (the app
  answers "Data protection is not set up" without them).

## 5. Application changes

- Server: `supabase/functions/api/privacy/rules.js`, `privacy/service.js` (new); `core.js` (register acknowledgement,
  consent hook, phone hiding, `privacy/` routing); `notifications/templates.js` + `service.js` (marketing event and opt-in
  gate).
- Engine: `APP_VERSION` 26da-1, `isAnonymized` (anonymised accounts are not listed), `privacy` route for non-JVT players.
  Generated files rebuilt (`engine.generated.js`, `Code.gs`, service-worker hash). No tournament, ranking, draw,
  scheduling or league rule changed.
- Browser: `js/privacy.js`, `js/privacyadmin.js` (new); `js/store.js` (`store.privacy`, registration check),
  `js/ui.js` (consent fields, legal links), `js/player.js` (register, Profile card), `js/menu.js` (menu entries, Settings
  card), `js/app.js` (organizers may open `#/privacy`), `js/whatsapp.js` (switch reused on the Privacy Center),
  `css/styles.css`, `css/legal.css`, `css/fonts.css`, `fonts/google/`, `index.html`, `service-worker.js`, `netlify.toml`.
- Tests: `tests/v26da.test.js` (new), version checks in older tests widened to 26d*, `tests/v26bn.test.js` and
  `tests/v26ce.test.js` updated for the new pages / route, `supabase/tests/run.mjs` and `api.test.mjs` extended,
  `tools/app-ui-check.js` now opens the two new pages.

## 6. Test results (21 December 2026, this branch)

- `npm run check`: generated files up to date; 100/100 `tests/*.test.js` files pass; PGlite database tests **329 passed,
  0 failed** (incl. the new "26da data protection" section: grants, blocked/pending accounts, anonymous access,
  append-only tables, anonymisation rules); API tests **165 passed** (incl. 10 new: registration acknowledgement and
  consents, overview, export only of one's own data, phone hiding, requests, admin-only routes, anonymisation with
  blockers, retention preview/run, incidents/documents/audit, WhatsApp marketing gate); services 20 passed; worker 2.
- `node tools/app-ui-check.js`: 408 pages at 6 widths in light and dark: no errors, no sideways scrolling, tap targets
  fine, sidebar matches the menus.
- An extra Playwright pass with a stubbed server rendered every tab of both new pages and the registration form at 360 and
  1440 px in three themes: no errors, no sideways scrolling.
- No real WhatsApp message, e-mail or production write was made. The only live calls were read-only anonymous probes
  during the audit (status codes and counts only; no personal data stored or printed).

## 7. Deployment instructions

1. Supabase SQL editor: run `supabase/60_data_protection.sql` (safe to run twice). This closes the anonymous picture
   listing and the direct profile writes; until it runs, those gaps stay open on the live site.
2. `supabase functions deploy api`.
3. **Before uploading the site**, replace every `[To confirm: …]` marker on the legal pages (section 8), or decide to
   publish them visibly marked as drafts.
4. Netlify: upload the inner folder (includes the new `fonts/google/` folder and six legal pages).
5. In the Meta app settings the Privacy Policy and Data Deletion URLs stay the same.
6. Optional: on the Data Protection page, set retention periods once decided; record any later policy change there as a
   new version so everyone is asked to read it.

## 8. Remaining legal and business decisions

Answered by Ali on 21 December 2026 and now in the pages: controller JVT PADEL COMMUNITY, Jumeirah Village Triangle (JVT), Dubai; privacy e-mail jvtpadelcommunity@gmail.com; remaining personal data removed within 30 days after an account is deleted; minimum age 14; Supabase region South Asia (Mumbai, India). Items 1, 2 and 4 (region part) below are therefore closed, item 5 is closed for deleted accounts only, and item 6 is narrowed to guardian consent for ages 14 to 17. Ali also decided (21 December 2026) that registration asks for a required "I am 14 or older" box (refused by the browser and the server without it; recorded as AGE_CONFIRMED in the privacy audit) and that players aged 14 to 17 need no parent's or guardian's agreement. That is the club's decision; a lawyer should still check it against Federal Decree-Law No. 26 of 2025 on Child Digital Safety, which treats everyone under 18 as a child.

Originally marked on the pages as `[To confirm: …]`:

1. Legal name and address of the controller (the club, a company or a person) and who offers the app (Terms).
2. Name / contact of the person responsible for data protection, and a postal address, if appointed.
3. Legal basis for each purpose (table in the Privacy Policy), and that sending names to the AI provider fits it.
4. Supabase project region and the safeguard for each international transfer (PDPL arts. 22–23).
5. Retention periods for each category (none chosen by the app).
6. Minimum age and the rule for under-18s (Child Digital Safety law): 18+ confirmation or a guardian flow.
7. Rule for tournament photos and the club's Instagram: how a player says no and how a photo is taken down.
8. Response time the club commits to for requests (the old page said "typically within 30 days"; kept on the deletion
   page because Meta reviewed it, but the owner should confirm).
9. Liability wording and governing law / courts in the Terms.

Not marked on pages, owner decisions:

- Keep or retire the organizer "Delete user" action (hard delete) now that anonymisation exists.
- `forgotPassword` replaces the password immediately (lock-out risk): move to a reset link.
- `seed` is open to every organizer: restrict.
- Default for "show my phone number" (kept **on**, today's behaviour).
- Whether existing members must re-confirm the new policy (the app asks them in the Privacy Center, it does not block).
- Whether the PDPL executive regulations, once issued, add registration, DPO or breach-notice duties.

## 9. Compliance status

- **Implemented controls**: everything in sections 2–5.
- **Verified operationally**: by automated tests and the UI checks only (section 6). Nothing has been verified on the
  live Supabase project yet, because migration 60 and the new function are not deployed.
- **Pending configuration**: run migration 60, deploy `api`, upload the site, set retention periods, fill the legal
  markers.
- **Pending legal review**: section 8 items 1–9, the full text of all six pages, and whether GDPR applies (only if the
  club targets or monitors people in the EU, GDPR art. 3).
- **Unresolved risks**: until deployment, the live database still allows the D1–D6 gaps; organizer browsers cache all
  contact data locally; WhatsApp and AI providers receive personal data under their own terms (no transfer safeguard
  recorded yet); no junior safeguards because the age policy is undecided.
