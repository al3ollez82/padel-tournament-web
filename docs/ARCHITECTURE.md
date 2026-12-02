# 1. System Architecture

## Overview
JVT Padel Community is a static PWA with a single shared rules engine and three interchangeable backends.

```
Browser (vanilla JS PWA, Netlify static hosting)
  js/app.js -> js/ui.js -> js/{coach,player,league,match,profile,menu}.js
                     |
                js/store.js  (mode chosen by js/config.js)
        +------------+--------------------+
   demo mode        sheets mode        supabase mode
 engine in browser   Apps Script       Edge function `api`
 + localStorage      Code.gs           core.js + engine.generated.js
                     (Google Sheet)    -> Postgres (RLS) + Supabase Auth
```
- **One rule set, three runtimes.** `js/engine.js` is a UMD/IIFE (`PadelEngine`) with no DOM or network. It is loaded by the browser (demo), embedded into `apps-script/Code.gs` and copied to `supabase/functions/api/engine.generated.js`, and required by Node tests.
- **Active backend: Supabase.** Azure SQL migration is on hold (`azure-sql/`). Apps Script is legacy but kept in sync.

## Technologies
| Layer | Tech |
|---|---|
| Frontend | Vanilla JS (ES5-style IIFEs), CSS (`styles.css`, `themes.css`, `splash.css`), PWA (`manifest.json`, `service-worker.js`, `offline.html`) |
| Hosting | Netlify, static, no build step; no-cache headers for `/js` and `/css` (`netlify.toml`) |
| API | Supabase Edge Function `api` (Deno): `core.js` (logic), `index.ts` (wiring: Resend email, Anthropic AI) |
| DB | Postgres with RLS, column-level grants, SECURITY DEFINER helpers (`is_organizer()`, `player_listable`) |
| Auth | Supabase Auth (legacy sha256 salt hashes are migrated at first login); roles admin/organizer/player |
| Legacy | Google Apps Script + Sheets (`Code.template.gs`) |
| Tests | Node scripts (no framework); PGlite for SQL tests |
| Dependencies | None at top level. `supabase/tests` and `services` have own package.json (PGlite etc.) |

## Request flow (Supabase mode)
1. `store.api(body)` posts `{action, token, ...}` to the edge function.
2. `makeApi` switches on `req.action` (`login`, `snapshot`, `act`, `live`, `dashboard`, `ai/plan`, ...).
3. `act()` loads only the needed state (`readState(only)`), calls `engine.runAction(state, ctx, name, args)`, diffs and persists the changed rows, returns the result.
4. Reads go through `publicState`, which strips hidden test tournaments/players and unapproved players for non-organizers.

## Frontend modules
| File | Role |
|---|---|
| `js/engine.js` | Domain model, all rules, ACTIONS registry, demo data |
| `js/store.js` | Data layer: modes, API client, caching, demo-mode engine calls |
| `js/ui.js` | Rendering helpers (`UI.esc`, `UI.render`), router |
| `js/coach.js` | Organizer console: views `V.coach_*`, handlers `A[...]` (click), `F[...]` (form), `C[...]` (change) |
| `js/player.js` | Player home, enrol, partner requests, My Games |
| `js/league.js` | Leagues (divisions, weeks, attendance, rankings) |
| `js/match.js` | Live score entry / recorder screens |
| `js/profile.js`, `js/menu.js`, `js/themes.js`, `js/splash.js`, `js/pwa.js` | Profile, navigation, themes, intro, install/update |

## Module relationships
UI modules call `store.act(name, args)` -> (demo) `engine.runAction` or (server) `core.js act()` -> `engine.runAction`. UI never mutates state directly. Reads: `store.state` (snapshot) plus engine query helpers (`standings`, `overallRanking`, `drawPlan`, ...).

## Deployment
- Site: upload the INNER `padel-tournament-web` folder to Netlify.
- Backend: apply new `supabase/NN_*.sql`, then `supabase functions deploy api`. Secrets: `RESEND_API_KEY`, `ANTHROPIC_API_KEY`, `AI_MODEL`.
- `js/config.js`: public `supabaseUrl`, `supabaseAnonKey`, `instagramUrl`, `leagueForPlayers`, `sheetsUrl`.

## Feature areas
Group Stage tournaments, Americano, Open Category, Mini Tournament, Special pool format, Leagues (divisions/weeks), Player-created matches, Waiting list, Alerts/notifications, Media, Themes, AI prompt-file scheduling/draw (v26au), Test players + registration approval (v26av), Excel export.
