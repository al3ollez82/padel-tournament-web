# Padel Community Marketplace

A private marketplace and Lost & Found noticeboard for registered players (26cd+). Plan: the project's Claude Doc
"Padel Community Marketplace: Phase 1 plan". Backend in 26cd-1; the browsing pages (`js/market.js`: `#/market`, `#/market/l/<id>`, `#/market/mine`) in 26ce-1; posting, editing and My Marketplace (`js/marketpost.js`) in 26cf-1; the Lost & Found page (`js/marketlf.js`, `#/market/lost-found`) in 26cg-1; the moderation screens (`js/marketadmin.js`: `#/coach/market`, `/l/<id>`, `/reports`, `/settings`) in 26ch-1; tests and this release check in 26ci-1.

## Where things are
| Part | File |
| --- | --- |
| Tables, bucket, guards, `market_write`, `market_search`, `market_bump` | `supabase/55_marketplace.sql` |
| Rules (validation, phones, messages, statuses, duplicates, picture types) | `supabase/functions/api/market/rules.js` |
| Routes (who may call each one) | `supabase/functions/api/market/service.js` |
| Wiring | `core.js` (`market/` actions, and `whatsapp/tick` also runs `market.tick()`), `index.ts` (`storage.signedUrls`) |
| WhatsApp text | `notifications/templates.js` event `market_update` |
| Alert links | `js/engine.js` `alertLink`, kind `MARKET` (listing id inside the alert id `mka_<listingId>_<random>`) |
| Tests | `tests/v26cd.test.js`, `supabase/tests/run.mjs` (26cd block), `supabase/tests/api.test.mjs` (26cd block) |

## Who
- **Member**: a JVT-resident player, an organizer or an admin. Non-JVT players get "The marketplace is for JVT community members."
- **Moderator**: an admin, or an organizer whose switch (`market_access.can_moderate`) is on (the default). Nobody moderates their own listing.
- **Admin**: categories, locations, settings, who moderates.
- Test players see and make test listings only (`is_test`). A player stopped from posting (`market_access.can_post = false`) can still browse.

## Statuses
`PENDING` → `PUBLISHED` | `REJECTED` | `CHANGES`; `PUBLISHED` ↔ `PAUSED`; `PUBLISHED`/`PAUSED` → `SUSPENDED` | `EXPIRED` | `COMPLETED`;
`EXPIRED` → `PENDING` (renew) or `PUBLISHED` (organizer extends); anything → `REMOVED`. The trigger `market_guard_listing` refuses any
other jump, publishing without approval, and approving your own listing. Outcomes: Sold, Given away, Fulfilled, Recovered, Returned.
A published listing past `expires_at` is treated as expired everywhere at once; the tick writes the status and warns 3 days before.

Edits: on `PENDING`, `CHANGES`, `REJECTED`, `EXPIRED` the edit applies (an organizer reads it before it goes live). On `PUBLISHED` and
`PAUSED`, price, location and contact number apply at once; title, description, category, condition, Lost & Found details, private
details and pictures go into one waiting `market_revisions` row and new pictures are `PENDING`, removed ones `REMOVING`, until an
organizer approves (swap in) or rejects (drop) the edit.

## Routes (`api` edge function, action `market/...`)
| Route | Who |
| --- | --- |
| `market/meta`, `market/list`, `market/get`, `market/contact`, `market/duplicates`, `market/mine`, `market/report`, `market/guidelines/accept` | member |
| `market/create`, `market/update`, `market/image/add`, `market/image/remove`, `market/image/primary`, `market/image/order`, `market/status` (`op`: resubmit, pause, reactivate, complete, renew, delete, withdrawEdit) | owner |
| `market/admin/dashboard`, `market/admin/get`, `market/admin/moderate` (`op`: approve, reject, changes, suspend, reinstate, remove, feature, unfeature, urgent, normal, extend, resolve, revisionApprove, revisionReject), `market/admin/reports`, `market/admin/report`, `market/admin/access` | moderator |
| `market/admin/categories`, `market/admin/locations` (`op`: list for moderators; create, update, reorder for admins), `market/admin/settings`, `market/health` | admin |
| `market/tick` | the cron secret (`WHATSAPP_CRON_SECRET`) or an admin |

Every route checks the caller with `whoIs` (blocked and unapproved accounts refused). Another player's listing answers "Listing not
found". Phone numbers come only from `market/contact`, one listing at a time (30 an hour). Private details of a found item are only
returned to the finder and moderators.

## Deploy
1. Supabase SQL editor: run `supabase/55_marketplace.sql` (safe to run twice). It creates the private bucket `marketplace` (2 MB, JPEG/PNG/WebP).
2. `supabase functions deploy api`
3. Upload the site.
4. Schedule. If the WhatsApp schedule `whatsapp-tick` exists (docs/WHATSAPP.md) it already runs the marketplace check. Otherwise
   (pg_cron and pg_net on):
   ```sql
   select cron.schedule('market-tick', '17 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/api',
       headers := '{"Content-Type":"application/json"}'::jsonb,
       body := '{"action":"market/tick","secret":"<WHATSAPP_CRON_SECRET>"}'::jsonb)
   $$);
   ```
   Without any schedule, expired listings are still hidden at once; only the "expires soon" warnings and the tidy-up of old pictures wait.
5. As an admin, call `market/health` (or use "Run setup check" on `#/coach/market/settings`) and set the organizer number for
   assisted returns in `market/admin/settings` (`assistedPhone`), if you want that option.

## Release check (26ci)
Before and after deploying the module (26cd-1 to 26ci-1):
1. `npm run check` passes (SQL 263, API 154 including "26ci market acceptance").
2. `node tools/market-ui-check.js` passes (72 pages, needs Playwright).
3. After the steps above, as an admin: "Run setup check" on `#/coach/market/settings` is all green (WhatsApp may say
   "in-app alerts only" if UltraMsg is not set up).
4. With two test accounts (test players only see test listings): post a For Sale listing with a picture, approve it from
   `#/coach/market` with the other account, open it, press Contact via WhatsApp, report it, then mark it sold.
5. Players who are not JVT residents do not see Marketplace in the menu or on Home.

## Known limits
- No chat inside the app: contact is WhatsApp only, by design.
- Pictures are made smaller in the browser; the server checks type, size and pixel size, but does not re-encode pictures.
- The duplicate warning compares titles (similar words), not pictures.
- Alerts in the app are kept 24 hours like every other alert; WhatsApp goes only for approved, rejected, changes requested
  and expiring (plan decision 5).
- The marketplace runs on the Supabase backend only (not in the demo or Google Sheets modes).
