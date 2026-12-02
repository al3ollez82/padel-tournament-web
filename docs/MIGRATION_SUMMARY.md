# 7. Migration Summary Report: Claude Co-worker -> Claude Code

## Verdict
The project is **ready to be developed in Claude Code with no code changes**. It is a self-contained folder: no top-level dependencies, no build step for the site, three small Node build scripts, and all tests runnable with plain `node`.

## What was inspected (read-only)
Full tree, `engine.js` structure and the ranking/standings/overall/draw/schedule/recorder/court code paths, `ACTIONS` registry (131 actions: 23 player, 107 organizer, 1 admin), `core.js` routes, SQL schema 01-38, deployment config (`netlify.toml`, `service-worker.js`, `tools/`), test suites.

## Validation
All suites pass: 48 `tests/*.test.js`, 156 SQL tests, 47 API tests, 20 service tests. Details in `TECHNICAL_DEBT.md`.

## What this migration added (docs only)
`CLAUDE.md` (project root, auto-read by Claude Code) and `docs/` (10 documents). Nothing in `js/`, `supabase/`, `apps-script/`, `css/` was modified, so production behaviour is unchanged. Generated files were not rebuilt.

## Things that do NOT carry over automatically
| Item | Action for you |
|---|---|
| Conversation history and the context of earlier Co-worker sessions | Replaced by `CLAUDE.md` + `docs/`. README "Update" sections hold release history |
| Project files in Claude's cloud workspace | Download the zip, unzip locally, `git init` (the folder is not a git repo) |
| Supabase / Netlify / Resend / Anthropic credentials | Not in the repo. Keep them in your own environment; Claude Code needs the Supabase CLI logged in to deploy functions |
| Delivery habit "zip + send file" | In Claude Code you commit and deploy directly; the zip step is only needed for manual Netlify upload |
| Task widgets/skills used here | Optional: recreate as Claude Code slash commands (see onboarding guide) |

## Setup steps (about 15 minutes)
1. Unzip, `cd padel-tournament-web`, `git init && git add -A && git commit -m "baseline 26av-1"`.
2. Install Node 18+ (and `npm i` inside `supabase/tests` and `services`).
3. Run the test commands from `CLAUDE.md`; expect 156 / 47 / 20 and all `tests/*.test.js` passing.
4. Start `claude` in the folder; it reads `CLAUDE.md`.
5. Optional: Supabase CLI (`supabase login`, `supabase link`) for function deploys; Netlify CLI or manual upload for the site.

## Open points to confirm with you
1. Whether the AI 400 error was resolved (API credits / redeploy `index.ts`).
2. Whether Apps Script backend is still needed (it doubles the sync work).
3. Whether to move to git + CI (recommended in the roadmap).
4. Some business-rule details in `BUSINESS_RULES.md` were derived from code reading; items such as minimum round length and exact quota rounding should be confirmed against a real tournament before any change.

## Approval gate
No functional changes are proposed or made. Roadmap items require your explicit approval one by one.
