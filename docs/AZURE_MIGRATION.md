# Moving the database and the server to Azure (26de)

What moves to Azure (UAE North): the app's database (Azure Database for PostgreSQL) and the server functions `api` and `smm`.
What stays in Supabase: sign-in and passwords, pictures and files, and the timed jobs. Netlify stays as it is.

Status: every step was rehearsed on test servers with made-up data (`azure/test/run.mjs`). `azure/setup.py` has **not run in a real
Azure subscription yet**; its first run is step 3 below, where nothing depends on it.

```
phone or computer ──> Netlify (the website)
        │
        └──> Azure, UAE North ─ server (api, smm) ──> PostgREST helper ──> PostgreSQL        private network, no public address
                    └──> Supabase: sign-in, pictures and files
old addresses in Supabase ──> passed on to Azure (phones with an older copy, Instagram sign-in, Reel worker, timed jobs)
```

## Before the move: any day, nobody notices anything

**1. Backup and app update.** The Supabase Free plan makes no backups, so save one first. You need `pg_dump` 17 or newer:
`pg_dump "<Session pooler address with your password>" --schema=public --schema=auth --format=custom --file=jvt-backup.dump`.
Keep the file private: it holds personal data. Pictures are not in it; they are not touched by the move.
Then publish 26de as usual (Netlify upload, `supabase functions deploy api`, `supabase functions deploy smm --no-verify-jwt`). It changes nothing yet.

**2. Settings.** In the Azure portal open **Cloud Shell**, choose **Bash**, and pick a storage account when asked, so that your files stay.
Upload the app's zip with the upload button, then:

```
unzip -q padel-tournament-web-26de-1.zip && cd padel-tournament-web
python3 azure/setup.py start
code ~/jvt-azure/settings.env
python3 azure/setup.py check
```

`check` makes nothing and costs nothing. The file `settings.env` stays in your Cloud Shell. Do not send it to anybody.

**3. Make everything in Azure.** From here it costs money (see the plan). Safe to run again if it stops.

```
python3 azure/setup.py create
python3 azure/setup.py inventory
python3 azure/setup.py copy
```

`copy` reads Supabase and writes only to Azure. It must end with **SAME**. If people are using the app at that moment, a few tables can
differ; that is fine for a rehearsal.

**4. Rehearsal.** `python3 azure/setup.py rehearse` starts the server and prints its address. In this mode it sends no e-mail, WhatsApp or
Instagram post, and refuses to change logins, passwords or files, because those are the real ones. Everything else you change is only in the copy.
Try it with a second Netlify site: take a copy of the app's folder, put the address in `js/config.js` (`apiUrl: 'https://...'`), run
`node tools/build-pwa.js`, and drag the folder to https://app.netlify.com/drop. Check from Dubai: sign in, Home, Rankings, a tournament, enter a score.
This is also the moment to compare the speed with the live site. If it is not faster, stop here: nothing was moved.

## Move day: about 30 minutes, choose a quiet hour without matches

| | Do | Check |
|---|---|---|
| 1 | Supabase > Edge Functions > Secrets: add `MAINTENANCE` = `1` | after 7 minutes the app shows "being updated" (functions that were already running need that long) |
| 2 | `python3 azure/setup.py copy` | ends with **SAME** |
| 3 | `python3 azure/setup.py live`, type `LIVE` | it compares once more, marks the Azure database as the real one, and prints the address |
| 4 | Supabase secrets: add `FORWARD_TO` = that address, then remove `MAINTENANCE` | the app works again for everybody, through Azure |
| 5 | Sign in, enter a test score, send yourself a WhatsApp or e-mail, open Social Media > Instagram | |
| 6 | Publish the website with the address in `apiUrl` | phones now go straight to Azure, which is when it gets fast |

Step 4 already moves everybody. Step 6 can wait a day. Keep `FORWARD_TO` for good: Instagram, the Reel worker and the timed jobs use the old addresses.

## Going back

- **Before step 3 of move day:** remove `MAINTENANCE`. Nothing has changed.
- **After it:** set `MAINTENANCE` = `1` in Supabase and remove `FORWARD_TO`, publish the website with `apiUrl` empty, wait until nobody
  enters anything, run `python3 azure/setup.py back` (type `BACK`; it puts the Azure data back into Supabase and compares), then remove `MAINTENANCE`.
- Keep the old tables in Supabase for two to three weeks as the way back, then delete them. They still hold people who delete their account
  after the move, and the privacy policy promises removal within 30 days. Ask for the clean-up SQL when you are ready; deleting cannot be undone.

## Afterwards

- **App update:** upload the new zip to Cloud Shell, unzip it over the old folder, `python3 azure/setup.py deploy`, then Netlify as usual. Until the move, functions still go to Supabase.
- **New SQL file:** `python3 azure/setup.py sql supabase/NN_name.sql`, no longer the Supabase SQL editor. A file that touches `storage` or `auth` still belongs in Supabase.
- **Backups:** Azure keeps 14 days and can go back to any minute. Restoring makes a new server (portal > the database > Restore).
- **Legal pages:** they name Supabase in Mumbai as the place of the data. They must name Microsoft Azure (UAE) too, from move day.
- **Supabase must stay awake:** Free projects are paused after a week without use. The timed jobs and sign-ins should prevent it; the Pro plan removes the risk.
- `python3 azure/setup.py status` and `logs` show how the server is doing. The spending alert warns by e-mail but switches nothing off.

## For developers

- `supabase/functions/_shared/hosting.ts` decides by `DB_REST_URL` where the functions run. Without it (Supabase) nothing differs from before 26de.
- `azure/server/` the server (Deno), `azure/tools/db.sh` copy, compare, live, back, `azure/sql/` roles and rights, `azure/setup.py` everything in Azure.
- The database takes connections only from the private network, so the tools run there as the Container Apps job `jvt-padel-db-tools`.
- PostgREST sits next to the server on 127.0.0.1 and accepts only five-minute keys signed with `DB_JWT_SECRET`. `anon` and `authenticated` have no rights in Azure.
- Sessions are checked with the Supabase project's public signing keys (`/auth/v1/.well-known/jwks.json`); blocked and deleted accounts are still read from `players` on every request.
- Test: `cd azure/test && npm ci && node run.mjs` (Docker), and `node tests/v26de.test.js`.
