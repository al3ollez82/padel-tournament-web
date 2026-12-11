# WhatsApp notifications (26bf)

Automatic WhatsApp messages for tournament and league events, sent by the Supabase edge function through UltraMsg.
The provider sits behind one small interface, so it can be replaced by the Meta WhatsApp Cloud API later without
touching business logic.

## Setup (once)

1. **Database.** In the Supabase SQL editor run `supabase/42_whatsapp_notifications.sql` (safe to run twice).
2. **Secrets.** These stay on the server only. They are never in `js/config.js` or the browser.
   ```
   supabase secrets set ULTRAMSG_INSTANCE_ID=instance12345 ULTRAMSG_TOKEN=your-ultramsg-token
   supabase secrets set WHATSAPP_CRON_SECRET=<a long random text, e.g. from: openssl rand -hex 24>
   supabase secrets set APP_URL=https://<your-site>.netlify.app        # optional: link at the end of every message
   ```
   You find the Instance ID and Token on the UltraMsg dashboard (Instance > API). Dashboard alternative:
   Supabase > Edge Functions > Secrets > Add new secret.
3. **Deploy the function:** `supabase functions deploy api --no-verify-jwt`
4. **Switch it on.** Sign in as an **admin**, open More > **WhatsApp**. Check that the status shows *Connected*,
   send yourself a test message, then turn on **Send WhatsApp notifications automatically**. It starts switched off.
5. **Reminders and retries on a schedule (recommended).** Match reminders and retries of failed sends need a regular
   "tick". In the SQL editor (enable the `pg_cron` and `pg_net` extensions first under Database > Extensions):
   ```sql
   select cron.schedule('whatsapp-tick', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/api',
       headers := '{"Content-Type":"application/json"}'::jsonb,
       body := '{"action":"whatsapp/tick","secret":"<WHATSAPP_CRON_SECRET>"}'::jsonb)
   $$);
   ```
   Without the schedule, messages are still sent right after each action, and an admin can press
   *Send waiting messages now* / *Check reminders now* on the WhatsApp page.

Optional secrets: `WHATSAPP_PROVIDER` (`ultramsg`, `meta`, `mock`), `WHATSAPP_TZ_OFFSET` (default `+04:00`, used for
reminder times), `WHATSAPP_DEFAULT_COUNTRY` (default `971`, for local numbers like `050...`), `WHATSAPP_SEND_GAP_MS`
(default 1200 ms between messages, keeps the number healthy).

**Dry run:** `supabase secrets set WHATSAPP_PROVIDER=mock` makes everything work (queue, logs, audit) but nothing is sent.

## What is sent, and when

| Function | Sent when | To |
|---|---|---|
| `sendRegistrationConfirmation` | a player gets a place in a tournament team, the waiting list or a league; an account is approved | that player |
| `sendPartnerInvitation` | a partner request is made | the invited player |
| `sendPartnerAccepted` | a partner request is approved | the player who asked |
| `sendDrawReleased` | groups are published (Registration > Group), the knockout draw is made, a league day's matches are generated | every player in it (with group, court, first match time) |
| `sendMatchReminder` | a match (tournament or league) starts within the reminder window (default 2 hours) | the four players |
| `sendAttendanceConfirmation` | a league day opens (asks to confirm), and when a player's Yes / No is saved | that player |
| `sendResultsNotification` | a match is finished with a score, or its score is corrected | the players of both sides |
| `sendWinnerNotification` | a draw gets its champion (Main or Plate); a league closes with its podium | the winners / medallists |
| `sendEventUpdate` (26bz, switch "Events") | an Events event is published; a revised document is applied to a published or active event; an announcement is posted on one | each enrolled player once at publishing; each affected player once per applied document (their own changes only); the players an announcement is for. A test, draft or pending event never sends. |

Never messaged: test tournaments, test players, guest names, players who switched WhatsApp off in their Profile, and
numbers that are not valid international numbers (those are logged as **Skipped** with the reason). The same event is
never sent twice (each message has a dedupe key).

## Architecture

```
engine action (any route) ──► core.js act() ──► persist ──► notifyChanges(before, after)
                                                              │
                         notifications/events.js  detectEvents(before, after)  (pure diff of the data)
                                                              │
                         notifications/service.js NotificationService.send*()  ──► notification_queue (QUEUED / SKIPPED)
                                                              │                    notification_audit (one row per change)
                                       processQueue() ◄───────┘ (after the reply: EdgeRuntime.waitUntil; and on every tick)
                                                              │
                         notifications/providers.js  provider.send({to, body})   UltraMsg | Meta Cloud API | mock
```

- **No business rule was changed.** Events are found by comparing the data before and after each engine action, so
  every route (organizer, player, league, partner, approval) is covered without editing `js/engine.js`.
- **Queue + retry.** A message is claimed (`SENDING`) before it is sent, so two workers never send it twice. A
  retryable failure (network, rate limit, server error, instance not ready) is tried again after 1, 5, 15, 60 and 180
  minutes; after 5 attempts, or at once for a final error (wrong token, invalid number), it is `FAILED`. Admins can
  retry failed messages from the WhatsApp page.
- **History and audit.** `notification_queue` keeps every message with its text, status, attempts, error and the
  provider's message id. `notification_audit` is append-only (a trigger refuses updates) and records QUEUED, SKIPPED,
  SENT, RETRY, FAILED, REQUEUED, settings changes and opt in / out, with the phone number masked.
- **Security.** All four tables have RLS on with no policies and no grants for browser roles: only the edge function
  (service role) reads or writes them. The admin routes check `role = 'admin'` on the server. Provider tokens are
  scrubbed from every stored error message.

## Switching to the Meta WhatsApp Cloud API later

```
supabase secrets set WHATSAPP_PROVIDER=meta META_WA_PHONE_NUMBER_ID=... META_WA_ACCESS_TOKEN=... [META_WA_API_VERSION=v21.0]
supabase functions deploy api --no-verify-jwt
```
Nothing else changes. Note: Meta only delivers free-form text inside a 24-hour customer-service window. Outside it,
messages must use pre-approved templates, so the Meta provider will need a template mapping per event before it is
switched on for automatic notifications. That is a change inside `providers.js` only.

## API routes (all through the `api` function)

Admin only: `whatsapp/status`, `whatsapp/settings {enabled, events:{...}, reminderMinutes}`, `whatsapp/test {to, message}`,
`whatsapp/logs {status, event, limit, offset}`, `whatsapp/failed`, `whatsapp/audit {queueId}`, `whatsapp/retry {id | ids | all}`,
`whatsapp/process`. Admin or `secret`: `whatsapp/tick`. Any signed-in user: `whatsapp/prefs`, `whatsapp/prefs/set {enabled}`.

## Tests

`tests/v26bf.test.js` (providers with a fake fetch, templates, event detection, reminders, UI) and the v26bf part of
`supabase/tests/api.test.mjs` (the real server and database with the mock provider: switches, opt-out, retries and
back-off, final errors, dedupe, reminders, test message, logs, audit). No test ever sends a real message.
