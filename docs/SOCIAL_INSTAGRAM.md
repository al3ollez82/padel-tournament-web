# Social Media Manager: publishing to Instagram (26bm, sign-in changed in 26bo)

The app publishes approved posts to @JVT.PAdel.Lovers through Meta's official **Instagram API with Facebook Login**,
signing in with **Facebook Login for Business** (`graph.facebook.com`). No unofficial automation, no passwords. Nothing is
ever published without an approval that matches the exact content (see `publishGate` in `supabase/functions/smm/core.js`),
and a person always presses Publish.

Why Facebook Login: JVT's Meta app (Business type, use case *Manage messaging & content on Instagram*) offers only
"API setup with Facebook login" / "Unified login", with no separate Instagram app ID or secret. 26bm used Instagram Login;
26bo switched the sign-in. Publishing, approvals, token encryption and the schedule did not change.

## 1. Instagram account
The account must be a **Professional** account (Business or Creator) **linked to a Facebook Page**, and the Facebook
account that signs in must manage that Page (directly or through Meta Business Suite).
In the Instagram app: Settings > Account type and tools > Switch to professional account; link the Page in Meta Business Suite
or in the Page's settings (Linked accounts > Instagram).

## 2. Meta app (one time, by an admin)
1. https://developers.facebook.com/apps > the app (JVT PADEL), use case **Manage messaging & content on Instagram**.
2. **Facebook Login for Business > Settings**: under *Valid OAuth Redirect URIs* add exactly
   `https://<project-ref>.supabase.co/functions/v1/smm` (the `smm` function's address).
3. **Facebook Login for Business > Configurations**: use (or create) a configuration of token type **User access token**
   with these permissions: `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`,
   `business_management`. Assets: the Instagram account and its Facebook Page. Copy its **Configuration ID**.
   (`pages_show_list` and `pages_read_engagement` let the app find the Instagram account through the Page and are
   required by Meta for publishing; the messaging/comments/ads permissions are not used by the app and may stay or go.)
4. **App settings > Basic**: copy the **App ID** and the **App secret** (press Show). Set the **Privacy Policy URL** to
   `https://padel-lovers.com/privacy-policy` and *User data deletion* to the instructions URL `https://padel-lovers.com/data-deletion`
   (public static pages, 26bn; use your Netlify address instead if the domain is not connected yet).
5. While the app is unpublished (development mode), only people with a role on the app can sign in: the admin who
   connects must be listed under **App roles > Roles**. For long-term use, publish the app and request Advanced Access
   for the permissions above in App Review.

## 3. Supabase function secrets
Which value goes where:

| Secret | Value |
| --- | --- |
| `SMM_META_APP_ID` | App ID from App settings > Basic |
| `SMM_META_APP_SECRET` | App secret from App settings > Basic |
| `SMM_META_CONFIG_ID` | Configuration ID from Facebook Login for Business > Configurations |
| `SMM_IG_USER_ID` (optional) | the Instagram account id to publish to, only needed when the sign-in reaches more than one account |
| `SMM_TOKEN_KEY` | any random secret of at least 32 characters; `openssl rand -base64 32` is a good one (keep it; changing it means connecting again) |
| `SMM_CRON_SECRET` | any long random string, also used in the schedule below |
| `APP_URL` | the site address (already set if WhatsApp is configured) |

```
supabase secrets set SMM_META_APP_ID=<app id> SMM_META_APP_SECRET=<app secret> SMM_META_CONFIG_ID=<configuration id>
supabase secrets set SMM_IG_USER_ID=<instagram account id>          # optional
supabase secrets set SMM_TOKEN_KEY=$(openssl rand -base64 32)
supabase secrets set SMM_CRON_SECRET=$(openssl rand -hex 24)
supabase secrets set APP_URL=https://<your-site>.netlify.app
```
Without OpenSSL, any password generator works for `SMM_TOKEN_KEY` (32 or more characters, no quotes). Secrets are read when
the function starts, so after changing one run `supabase functions deploy smm --no-verify-jwt` again (or wait a few minutes).
If Settings says a secret is missing, check its exact name and that it was saved in the same Supabase project.

Optional: `SMM_IG_REDIRECT_URI` (only if the redirect URI is not the default function address), `SMM_IG_API_VERSION`
(Graph API version, default `v27.0`). 26bm's `SMM_IG_APP_ID` / `SMM_IG_APP_SECRET` are still read when the new names are
not set, but they must then hold the App ID and App secret from App settings > Basic. Without `SMM_META_CONFIG_ID` the
sign-in asks for the five permissions by name instead of using the configuration.
These secrets never reach the browser. Organizers never see them or the token.

## 4. Database and functions
Run `supabase/49_social_instagram.sql` (after 48), then `supabase functions deploy smm --no-verify-jwt`.

## 5. Schedule (finishes publishing, renews the sign-in)
Enable `pg_cron` and `pg_net` (Database > Extensions), then in the SQL editor:
```sql
select cron.schedule('smm-tick', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/smm',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"action":"cron/tick","cronSecret":"<SMM_CRON_SECRET>"}'::jsonb)
$$);
```
Without it, publishing still finishes while the post page is open (it checks every 15 seconds), but the token
is not renewed automatically: an admin can press **Renew sign-in** in Social > Settings.

## 6. Connect
Admin: Social > Settings > **Connect Instagram**. Facebook asks you to log in, choose the Instagram account (and its
Page) and allow the permissions, then sends you back to Settings with "Instagram is connected". The app exchanges the
sign-in for a long-lived token, finds the Instagram account in what you granted (or through your Pages), and stores the
token encrypted. Organizers see the connection status but cannot connect, renew or disconnect.

**How long a connection lasts.** A Facebook long-lived token lasts about 60 days, and Meta also stops data access
90 days after the last sign-in. The schedule renews the token in its last 10 days, and the expiry shown in Settings is
the earlier of the two dates Meta reports. When it says Expired, or a few days before, an admin presses
**Connect Instagram** again (about every two months).

## How publishing works
1. Approved (or failed) post > **Publish to Instagram** (admins and organizers, after a confirm).
2. The server checks the approval still matches the content, the account is connected, and the 24-hour quota
   (`content_publishing_limit`) is not used up.
3. It sends Instagram short-lived signed links to the files in the private bucket (6 hours) and creates the media
   containers (photo, carousel items + carousel, Reel with cover, story).
4. Videos take time to process, so the post shows **Publishing**; `publish/status` (the open page) and `cron/tick` move it on.
   After 30 minutes without success it is marked **Failed** with Instagram's reason and can be published again.
5. Once published: the post is locked, shows the Instagram link, and appears in **Publishing history** (`#/coach/social/history`).

Carousels (26bq): **every** chosen photo or video is sent, in the order shown in the Post Studio. Instagram has no separate
carousel cover: it always shows the first item, so **Cover** moves a photo to the front and the rest keep their order.
Before anything reaches Instagram the server checks that each chosen item still exists and has a link; if one is missing
nothing is published and the attempt fails with the reason. A **photo post** holds exactly one photo; **Turn into a
carousel** in the Post Studio switches it. Every attempt keeps its steps (what was sent, in which order, each Instagram
container, status changes, the media id or the error) in `smm_publish_log.detail`, shown under **Steps** in Publishing
History, and as JSON lines in Supabase > Edge Functions > smm > Logs.

Only Instagram publishing exists. There is no Facebook Page publishing in the app (it would need the Pages API, a
`pages_manage_posts` permission and its own App Review).

Instagram rules the app checks first: photos JPEG with an aspect ratio between 4:5 and 1.91:1; carousels 2 to 10 items;
Reels from the render worker. Highlights cannot be set through the API, so they stay a download pack.
If the token expires or is revoked, the account shows **Expired** and an admin connects again.

## Reel render worker (26bq: setup and troubleshooting)
Reels are made by `worker/smm-render` on **GitHub Actions** (workflow *SMM Reel render*). Without the settings below no
worker ever runs; since 26bq the Reel Studio says so at once instead of waiting forever, and **Settings > Reel render
worker** shows what is missing and when a worker was last seen.

1. **Make one random secret** (Windows PowerShell has no `openssl`; this works in PowerShell 5 and 7):
   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
   ```
   Copy the 64 characters it prints. The same value goes in two places (steps 2 and 3).
2. **Supabase > Edge Functions > Secrets** (or `supabase secrets set ...`):
   - `SMM_WORKER_SECRET` = the value from step 1
   - `SMM_GITHUB_REPO` = `al3ollez82/padel-tournament-web`
   - `SMM_GITHUB_TOKEN` = a GitHub fine-grained token: GitHub > Settings > Developer settings > Fine-grained tokens >
     Generate new token; Repository access: *Only select repositories* > this repository; Permissions > Repository >
     **Actions: Read and write**. (Optional `SMM_GITHUB_REF` if the workflow should run from a branch other than `main`.)
3. **GitHub > the repository > Settings > Secrets and variables > Actions > New repository secret**:
   - `SMM_URL` = `https://<project>.supabase.co/functions/v1/smm`
   - `SMM_WORKER_SECRET` = the same value as in step 2
4. Run the new SQL (`supabase/50_social_publish_render_audit.sql`) and redeploy: `supabase functions deploy smm --no-verify-jwt`.
5. Check: Settings > Reel render worker says **Ready**. Optional test: GitHub > Actions > *SMM Reel render* > Run workflow;
   it should end green with "No Reel waiting." and the card then shows when the worker was last seen.

What happens to a render (`smm_render_jobs`): **Queued** (the function starts the workflow and records how, or why it could
not) > **Running** (a worker claimed it; it reports Downloading, Rendering, Uploading) > **Done** or **Failed** with the
reason. A job ends as Failed, so the page stops checking and **Render again** works, when:
- no worker could be started (missing or wrong secrets, GitHub refused the start: the HTTP reason is shown);
- the GitHub run failed or finished without taking the Reel (the run link is shown; usually `SMM_URL` or the worker secret);
- no worker took it within 10 minutes, or a running worker stopped reporting for 35 minutes;
- someone pressed **Stop**.
Each job keeps its steps in `smm_render_jobs.events` (shown as **Render log** under the Render button) and in the function
logs. `cron/tick` also ends stuck jobs.

