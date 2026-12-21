# Data Protection Implementation Plan (release 26da-1)

Based on `docs/DATA_PROTECTION_AUDIT.md`. Every task lists the finding, files, tables, approach, tests and rollback.
Rule for this work: **no tournament, ranking, draw, scheduling or league rule changes**; new data lives in new tables written
only by the server; every change has a test. Items marked **[OWNER]** / **[LEGAL]** are built so the owner can decide later
without code changes (switches, settings, document versions), and are listed again in the final report.

## P0: Critical

| ID | Finding (evidence) | Change | Files / tables | Tests | Rollback |
|---|---|---|---|---|---|
| P0-1 | D1: players edit their own name, phone, address, gender, level and side directly through PostgREST | keep the direct column grant only for what the app lets players change themselves (`email`, `preferredTheme`, `photoUrl`); revoke direct `insert` (accounts are created by the api) | `supabase/60_data_protection.sql`; `players` | `run.mjs`: direct UPDATE of each organizer-only column refused; e-mail still allowed; `user/edit` api route still works | `grant update (...) on players to authenticated` (line in `04_rls.sql`) |
| P0-2 | D2: blocked / pending / rejected accounts act as themselves in every row policy | `current_player_id()` and `current_player_role()` return nothing for them (same rule as `E.accessMessage`: organizers and admins are never blocked out). The designed direct `teams` path with its triggers is kept | same; functions | `run.mjs`: blocked and pending are nobody; approved again = themselves | re-run the two functions from `03_functions.sql` |
| P0-3 | D3: `league_sync_week_status` callable by anyone | `revoke execute ... from public, anon, authenticated` (it is only called inside other SECURITY DEFINER functions, which run as the owner) | same | `run.mjs`: anon and players refused; `league_save_round` (which calls it) still passes the existing tests | `grant execute ... to authenticated` |
| P0-4 | D5: anonymous listing of profile pictures | drop policy `images_read` (public URLs keep working: public buckets serve files without RLS; organizers still list through `images_organizer`) | same; `storage.objects` | `run.mjs`: anon list returns nothing | recreate `images_read` from `06_storage_realtime.sql` |
| P0-5 | No record of consent at registration | consent records (see P1-2) | | | |

## P1: High

| ID | Finding | Change | Files / tables | Tests |
|---|---|---|---|---|
| P1-1 | D4: SECURITY DEFINER write/lookup functions executable by anon | revoke EXECUTE from `public, anon` on 17 functions (players keep EXECUTE where the old grant gave it) | `60_data_protection.sql` | `run.mjs` loops over the list |
| P1-2 | No privacy notice, Terms, consent record or version (audit §6) | Registration: required "I have read the Privacy Policy and accept the Terms" checkbox, optional unticked WhatsApp news checkbox, links; server refuses registration without the acknowledgement; consent rows with document version + timestamp + source | `js/player.js`, `js/store.js`, `core.js` `register`, new `privacy_consents`, `privacy_documents`, `privacy_preferences` | api test: refused without ack; ack stored with version; marketing stored only when ticked; UI test: optional box not pre-ticked |
| P1-3 | Legal pages incomplete / inaccurate (policy listed "analytics", omitted phone, WhatsApp, AI, address) | New drafts of `/privacy-policy`, `/terms-and-conditions`, `/cookie-policy`, `/data-deletion`, `/data-protection`, `/contact-privacy`, static HTML in the legal theme, versioned, footer on every page, links in the app | root `*.html`, `css/legal.css`, `netlify.toml`, `service-worker.js` bypass, `UI.legalLinks` | `tests/v26da.test.js` |
| P1-4 | No data subject requests, export, self-service deletion (audit §8) | Privacy Center `#/privacy`: view data, correction request, JSON download, deletion request, marketing preferences, profile visibility, consent history, contact form | `js/privacy.js`, `supabase/functions/api/privacy/{rules,service}.js`, `privacy_requests`, `privacy_audit` | api tests: a player gets only their own data; cannot read others' requests |
| P1-5 | Deletion destroys other players' history and leaves the login | Admin "Anonymise account": personal fields blanked, username `deleted-<id>`, login deleted, profile picture removed, WhatsApp history redacted, consents kept as evidence, matches and rankings kept with the name "Former player"; refused while the person is in an open tournament/league or has a live listing (the admin uses the existing tools first). The old organizer `deleteUser` is unchanged **[OWNER: keep or retire it]** | SQL `privacy_anonymize_player`, `privacy/service.js`, engine `isAnonymized` (hides the row from lists and searches only) | api test: anonymise keeps matches, removes contact data and login; blockers |
| P1-6 | Phone visible to every member with no choice | "Show my phone number to other players" switch (default **on** = today's behaviour) applied in `players/profile` | `privacy_preferences.show_phone`, `core.js` profile | api test |
| P1-7 | Marketing messages: none exist; no separation | Notification service: `promotion` event is marketing and is sent **only** to players with an opt-in; operational messages keep the existing switch | `notifications/service.js` | api test |

## P2: Medium

| ID | Change | Files / tables |
|---|---|---|
| P2-1 | Admin **Data Protection** page `#/coach/privacy` (admins only): requests, export for a person, anonymise, consent history, documents and versions, retention settings with preview and confirmed run, security incident register, privacy audit log | `js/privacyadmin.js`, `privacy/service.js`, `privacy_documents`, `data_retention_policies`, `security_incidents`, `privacy_audit` |
| P2-2 | Retention framework: one row per data category, **no periods pre-filled** (owner decides), off by default, preview count before a run, typed confirmation, audit entry. Automated actions only for categories where it is safe: redact old WhatsApp message content, anonymise rejected registrations | `data_retention_policies`, `privacy/service.js` |
| P2-3 | Cookies: the app sets no cookies and has no tracking, so **no consent banner is required for tracking**; the Cookie Policy lists the browser storage the app uses. Google Fonts replaced by self-hosted copies (no third-party request on page load) | `fonts/`, `css/fonts.css`, `index.html`, legal pages, `service-worker.js` |
| P2-4 | Security headers: HSTS and Permissions-Policy | `netlify.toml` |
| P2-5 | Defence in depth for tables created after 04 (`settings`, `themes`, `group_rankings`, `approvalLog`): revoke write privileges from anon/authenticated | `60_data_protection.sql` |

## Not changed (recommendations, need an owner decision)

- `forgotPassword` replaces the password at once (lock-out risk): switch to a reset link (Supabase recovery e-mail).
- `seed` is open to every organizer: restrict to admins and empty databases.
- `deleteUser` hard delete: replace with anonymisation (P1-5) once the owner agrees.
- Organizer laptops cache all contact data in `localStorage`: add a "shared computer" sign-in option.
- Junior players: the app has no age data. Options **[OWNER/LEGAL]**: (a) state "18 or over" in the Terms and ask for a
  confirmation at registration; (b) build guardian accounts and consent for under-18s (needs Child Digital Safety advice).
  This release only adds a Terms clause draft and a privacy-request type; it does not block anyone.

## Stage order and dependencies

1. Migration `60_data_protection.sql` (P0 + new tables). Everything else needs it; the API keeps working without it for
   existing routes, and new privacy routes answer "not set up" until it is run.
2. Server module `privacy/` + `core.js` wiring + engine `isAnonymized` (rebuild generated files).
3. Legal pages and links. 4. Registration controls. 5. Privacy Center. 6. Admin page. 7. Fonts/headers. 8. Notifications gate.
9. Tests, README, version bump 26da-1.

## Testing

`npm run check` (generated files, all `tests/*.test.js`, PGlite SQL tests, API tests, services, worker) plus
`node tools/app-ui-check.js` for the new pages. Never send real WhatsApp messages or e-mails in tests (mock provider only).

## Legal references

- UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data (official text):
  https://uaelegislation.gov.ae/en/legislations/1972/download ; UAE government overview: https://u.ae/en/about-the-uae/digital-uae/data/data-protection-laws
- Status of the PDPL Executive Regulations (secondary source, 2026): https://www.businessdubai.ae/blogs/uae-pdpl-data-protection
- UAE Federal Decree-Law No. 26 of 2025 on Child Digital Safety: https://uaelegislation.gov.ae/en/legislations/3912 ;
  summary (Clyde & Co, Jan 2026): https://www.clydeco.com/en/insights/2026/01/uae-issues-landmark-child-digital-safety-law ;
  UAE government page: https://u.ae/en/information-and-services/social-affairs/Priority-groups/children/Childrens-digital-safety
- UAE telemarketing rules (Cabinet Resolution No. 56 of 2024), summary: https://www.clydeco.com/en/insights/2024/07/uae-tightens-telemarketing-regulations-what-you-ne
- GDPR (Regulation (EU) 2016/679), Art. 3 territorial scope: https://www.legislation.gov.uk/eur/2016/679/article/3/adopted
  (EU text: https://eur-lex.europa.eu/eli/reg/2016/679/oj)

No deadline, penalty or certification is stated in this plan unless it is in the cited text. Nothing here is legal advice.
