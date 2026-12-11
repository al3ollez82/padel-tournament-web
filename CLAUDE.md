# CLAUDE.md: JVT Padel Community (read this first)

Padel tournament + league web app (design D layout in black/gold with padel motifs by default; light and other themes selectable; PWA). Vanilla JS, no framework, no bundler, no top-level package.json.
Current version: `APP_VERSION` in `js/engine.js` (26bw-1 at time of writing; next is 26bx-1).

## Golden rules
1. **Do not change existing behaviour without explicit approval.** Rankings, qualification, draws, scheduling, courts, recorders and tournament settings are production business rules (see `docs/BUSINESS_RULES.md`).
2. **Read before you edit.** The same rule set runs in 3 places (browser demo, Supabase edge function, Apps Script). Understand `docs/TOURNAMENT_ENGINE.md` first.
3. **Never edit generated files by hand**: `supabase/functions/api/engine.generated.js`, `apps-script/Code.gs`, and the hash in `service-worker.js`. Edit the source and rebuild.
4. Never put a `service_role` key or API secrets in `js/config.js` (it is public). Secrets live in Supabase function secrets.

## Where things live
- `js/engine.js` (~8,100 lines): ALL business logic. Pure functions on a `state` object. `ACTIONS` registry + `runAction(s, ctx, name, args)` is the single write entry point. Roles `O` (organizer) / `P` (player) / `ADMIN`.
- `js/stats.js` Statistics / Facts numbers (pure, read only), `js/facts.js` its tab.
- `js/coach.js` organizer UI, `js/player.js` player UI, `js/league.js` leagues, `js/match.js` live scoring, `js/store.js` data layer (demo / sheets / supabase), `js/ui.js` helpers.
- `supabase/functions/smm/` Social Media Manager edge function (26bg+, admins and organizers only, own permission table, real HTTP 401/403; UI in `js/social.js`, routes `#/coach/social/...`; plan in the project's Claude Doc). 26bi: `facts.js` builds the AI fact sheet from app records and fact-checks every AI text; uploads go to the private bucket `social-media`; AI via the Anthropic SDK in `smm/index.ts`. 26bj: drafts in `smm_posts`; Reels rendered by `worker/smm-render/` (Node + FFmpeg, outside Supabase, talks only to `smm` with `SMM_WORKER_SECRET`). 26bk: stories are `smm_posts` of kind STORY drawn on a browser canvas (`UI.smmDrawStory`), the server checks the 1080x1920 JPEG; highlights in `smm_highlights`, handed over as a download pack. 26bl: approvals in `smm_approvals` (append-only), tied to `content_hash`; any change to what would be published cancels them; phase 8 must publish only through `publishGate` (a DB trigger also guards PUBLISHING). 26bm/26bo: `smm/instagram.js` talks to the official Instagram API through Facebook Login for Business (26bo; graph.facebook.com, secrets SMM_META_APP_ID / SMM_META_APP_SECRET / SMM_META_CONFIG_ID); token encrypted with `SMM_TOKEN_KEY`, OAuth callback is a GET on the `smm` function, publishing is asynchronous (`publish/status` + `cron/tick`); setup in `docs/SOCIAL_INSTAGRAM.md`. 26bq: a carousel's cover is its first item (Instagram's rule); publish attempts keep an audit trail (`smm_publish_log.detail`); render jobs record events, time out (10 min queued, 35 min silent), can be stopped, and `worker/health` reports the worker setup (migration 50).
- Events module (26br+, AI Events plan in the project's Claude Doc): `js/events.js` (routes `#/coach/events/...`), server routes in `supabase/functions/api/events/` (`service.js` ROUTES with roles, `model.js` pure rules), tables in `supabase/51_events.sql`. An event with matches is backed by a normal tournament with `eventId` + `isDraft`; a draft tournament is hidden from players, unlisted and silent (engine `tournamentVisible` / `pushAlert`, notifications `isTestT`, read policies). Whole events are written by the SQL function `events_commit` (one transaction, idempotent per commit key / import). Only admins publish or cancel. 26bs: the AI importer (`events/importer.js`, pure): document checks, the extraction JSON schema and prompt, and the faithfulness check that drops anything the document does not state; the AI call is `eventsAi` in `index.ts` (Anthropic SDK, structured outputs, `EVENTS_AI_MODEL`); imports live in `event_imports`, screen `#/coach/events/import/<id>`. 26bt: `events/matching.js` (pure) matches the draft's names with accounts (MATCHED / POSSIBLE / NOT_FOUND / DUPLICATE, stored in `draft.people`, never creates accounts); routes `events/import/resolve|rematch|search`, step `?step=players`. 26bu: `events/structure.js` (pure) `buildPlan` arranges the draft into FIXED (Group Stage teams) / ROTATING (Americano) / NONE, maps courts (`draft.courtMap`), reports issues; `toCommit` turns it into rows for `events_commit`; routes `events/import/structure|court`, step `?step=structure`. 26bv: `events/validate.js` (pure) `validate` (issues error/warning/info with stable keys: names, groups, rankings, duplicate matches, court and player clashes, dates and times, totals, event information), `editEvent` / `editMatch` (corrections by hand; a removed match keeps `removed: true` and its index), `approvalError`; routes `events/import/validate|edit|approve`, step `?step=validate`; the approval lives in `event_imports.report.approval` and is valid only while its `draftHash` equals the import's. 26bw: `events/import/create` (step `?step=create`) writes the approved preview with `toCommit` + `events_commit` (commit key `import:<id>`): Draft event, hidden draft tournament, enrolments (fixed pairs = teams; Americano = one-player teams, as the engine enrols); it re-validates and re-checks that matched accounts are still eligible.
- `privacy-policy.html`, `data-deletion.html` (26bn): static public pages for Meta App Review, served at `/privacy-policy` and `/data-deletion` by `netlify.toml` rewrites, skipped by the service worker; styles in `css/legal.css` on top of the app's theme CSS. Keep them plain HTML (Meta's crawler needs no sign-in and no JS).
- `supabase/functions/api/core.js` API (`makeApi`), `index.ts` Deno wiring (Resend mail, Anthropic AI, WhatsApp), `notifications/` WhatsApp NotificationService (providers, templates, event detection; see `docs/WHATSAPP.md`), `supabase/NN_*.sql` migrations.
- `apps-script/Code.template.gs` legacy Google Sheets backend. `azure-sql/` is on hold.
- `tests/*.test.js` engine/UI tests, `supabase/tests/` PGlite SQL + API tests, `services/test.mjs`.

## Build and test (run all before delivering)
Shortcut: `npm run check` does everything below (generated-file check, all test files, DB/API and service tests); `npm test` runs just `tests/*.test.js`; `npm run build` rebuilds the generated files. CI runs `.github/workflows/ci.yml` on every push.
```
node tools/build-pwa.js          # stamps service-worker.js
node tools/build-appsscript.js   # Code.template.gs + engine -> apps-script/Code.gs
node tools/build-edge.js         # engine.js -> supabase/functions/api/engine.generated.js
for t in tests/*.test.js; do node $t | tail -1; done
(cd supabase/tests && node run.mjs && node api.test.mjs)   # 233 and 126 expected
node services/test.mjs                                      # 20 expected
node worker/smm-render/test.mjs                             # Reel worker (renders a sample Reel if FFmpeg is installed)
```
## Release convention (per update)
Bump `APP_VERSION`; add README "Update <version>" section; new SQL migration goes in the file lists in `supabase/tests/run.mjs` and `api.test.mjs` (one-off/seed scripts 32, 33, 36, 38 are not in the lists); new tournament/player columns need: Apps Script `TABLES`, `core.js` `COLS`, SQL migration, `SCHEMA_VERSION` bump (Apps Script currently '30'); rebuild generated files; zip the inner `padel-tournament-web` folder (`zip -qr padel-tournament-web.zip padel-tournament-web -x "*/node_modules/*"`).
Deploy: Netlify static upload of the inner folder; Supabase: run new SQL, `supabase functions deploy api` (and `supabase functions deploy smm --no-verify-jwt` when `supabase/functions/smm/` changed).

## Gotchas
- Teams are ids + playerIds; standings/overall ranking are computed live from match results, never stored.
- `generateDraw` needs every group match played. Brackets are `{MAIN:{size,slots},PLATE:{...}}` with tokens `'#n'`, `'@<groupId>:<pos>'`, `'BYE'`, `''`.
- Hidden test tournaments/players and unapproved players are stripped for non-organizers in `publicState`.
- `act()` in core.js is async, `runAction` is sync.
- Full docs: `docs/` (ARCHITECTURE, DATABASE, API, BUSINESS_RULES, TOURNAMENT_ENGINE, TECHNICAL_DEBT, MIGRATION_SUMMARY, CLAUDE_CODE_ONBOARDING, STRUCTURE_IMPROVEMENTS, ROADMAP, WHATSAPP, SOCIAL_INSTAGRAM).
