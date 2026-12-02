# 8. Claude Code Onboarding Guide

## First session
1. Open the folder in Claude Code. `CLAUDE.md` loads automatically.
2. Ask it to run the verification block from `CLAUDE.md` to confirm a green baseline.
3. For any task, say which area (ranking, draw, scheduling, UI) and attach the rule you want; Claude Code should read `docs/BUSINESS_RULES.md` + the code first and propose before editing.

## Working agreement (put in your prompts or keep in CLAUDE.md)
- Analyse existing implementation first; propose changes and wait for approval when behaviour changes.
- Every behaviour change ships with a test (`tests/vNN.test.js` pattern).
- Rebuild generated files, bump `APP_VERSION`, add a README "Update" section, run all suites.

## Typical tasks
| Task | Touch points |
|---|---|
| New organizer action | `ACTIONS` in engine.js (+`viaTid`), handler in `coach.js` (`A[...]`/`F[...]`), `core.js` route only if non-`act`, tests, rebuild |
| New tournament/player field | `normalise`, SQL migration, `COLS` in core.js, Apps Script `TABLES`, `SCHEMA_VERSION`, UI form, tests |
| Ranking change | `rankKeyList`/`rankRows`; check `standings`, `overallRanking`, `rankedTeamsByGroup`, brackets, tests v26w/v26ak/v26as/v26at |
| New screen | `V.coach_*` or player view, route in `app.js`, CSS in `styles.css`, bump service worker via `build-pwa.js` |

## Suggested Claude Code setup
- `.claude/settings.json`: allow `node tools/*.js`, `node tests/*`, `node supabase/tests/*`, `zip`; deny writes to `supabase/functions/api/engine.generated.js`, `apps-script/Code.gs`.
- Slash commands (`.claude/commands/`): `/verify` (all suites), `/release` (bump version, build, test, README entry, zip), `/audit-rule <area>` (read-only analysis).
- Hook: after edits to `js/engine.js`, remind to run `node tools/build-edge.js && node tools/build-appsscript.js`.
- Add a `.gitignore`: `node_modules/`, `*.zip`.

## Secrets
Never commit keys. `js/config.js` only holds the public anon key. Supabase secrets: `supabase secrets set RESEND_API_KEY=... ANTHROPIC_API_KEY=... AI_MODEL=...` (run from your terminal after `supabase link`).

## Deploy cheat sheet
- Site: upload inner folder to Netlify (or connect the git repo; publish dir = repo root, no build).
- DB: run new `supabase/NN_*.sql` in the SQL editor.
- API: `supabase functions deploy api`.
