# Social Media Manager: publishing to Instagram (26bm)

The app publishes approved posts to @JVT.PAdel.Lovers through Meta's official **Instagram API with Instagram Login**
(`graph.instagram.com`). No unofficial automation, no passwords. Nothing is ever published without an approval that
matches the exact content (see `publishGate` in `supabase/functions/smm/core.js`), and a person always presses Publish.

## 1. Instagram account
The account must be a **Professional** account (Business or Creator). In the Instagram app: Settings > Account type and tools > Switch to professional account.

## 2. Meta app (one time, by an admin)
1. Go to https://developers.facebook.com/apps and create an app of type **Business**.
2. Add the product **Instagram** and open **API setup with Instagram login**.
3. Under *Set up Instagram business login*, add the **OAuth redirect URI**:
   `https://<project-ref>.supabase.co/functions/v1/smm` (exactly this, the `smm` function's address).
4. Copy the **Instagram app ID** and **Instagram app secret** from that page.
5. In App settings > Basic, set the **Privacy Policy URL** to `https://jvtpadel.com/privacy-policy` and the
   **User data deletion** option to *Data deletion instructions URL* with `https://jvtpadel.com/data-deletion`
   (both are public static pages, 26bn; use your Netlify address instead if the domain is not connected yet).
6. Permissions used: `instagram_business_basic` and `instagram_business_content_publish`. While the app is in
   development mode, add @JVT.PAdel.Lovers under App roles > Roles as an Instagram tester and accept the invite in the
   Instagram app (Settings > Apps and websites). For long-term use, submit the app for review with these two permissions.

## 3. Supabase function secrets
```
supabase secrets set SMM_IG_APP_ID=<instagram app id> SMM_IG_APP_SECRET=<instagram app secret>
supabase secrets set SMM_TOKEN_KEY=$(openssl rand -base64 32)
supabase secrets set SMM_CRON_SECRET=$(openssl rand -hex 24)
supabase secrets set APP_URL=https://<your-site>.netlify.app      # already set if WhatsApp is configured
```
Optional: `SMM_IG_REDIRECT_URI` (only if the redirect URI is not the default function address), `SMM_IG_API_VERSION` (default `v27.0`).
`SMM_TOKEN_KEY` encrypts the stored Instagram token (AES-GCM). Do not change it later, or the account has to be connected again.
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
Without it, publishing still finishes while the post page is open (it checks every 15 seconds), but the 60-day token
is not renewed automatically: an admin can press **Renew sign-in** in Social > Settings.

## 6. Connect
Admin: Social > Settings > **Connect Instagram**. Instagram asks to log in and allow the app, then sends you back to
Settings with "Instagram connected". Organizers see the connection status but cannot connect, renew or disconnect.

## How publishing works
1. Approved (or failed) post > **Publish to Instagram** (admins and organizers, after a confirm).
2. The server checks the approval still matches the content, the account is connected, and the 24-hour quota
   (`content_publishing_limit`) is not used up.
3. It sends Instagram short-lived signed links to the files in the private bucket (6 hours) and creates the media
   containers (photo, carousel items + carousel, Reel with cover, story).
4. Videos take time to process, so the post shows **Publishing**; `publish/status` (the open page) and `cron/tick` move it on.
   After 30 minutes without success it is marked **Failed** with Instagram's reason and can be published again.
5. Once published: the post is locked, shows the Instagram link, and appears in **Publishing history** (`#/coach/social/history`).

Instagram rules the app checks first: photos JPEG with an aspect ratio between 4:5 and 1.91:1; carousels 2 to 10 items;
Reels from the render worker. Highlights cannot be set through the API, so they stay a download pack.
If the token expires or is revoked, the account shows **Expired** and an admin connects again.
