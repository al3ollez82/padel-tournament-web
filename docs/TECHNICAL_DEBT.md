# 6. Technical Debt Report

Observations only. No code was changed. Severity: H / M / L.

| # | Finding | Sev | Evidence | Suggested direction (needs approval) |
|---|---|---|---|---|
| 1 | Monolithic `engine.js` (~8,100 lines, 620 KB) and `coach.js` (1,800 lines, 180 KB) | H | one file holds all rules, leagues, mini, AI, demo data | split into modules with a build that still emits one ES5 bundle for Apps Script/Deno |
| 2 | Three runtimes must stay identical; generated files are checked in | M | `engine.generated.js`, `Code.gs` | CI check that generated files are up to date; consider retiring Apps Script |
| 3 | Version-tagged comments (`v26ak:` etc., 160+) are the only change history; no git repo in the working folder | M | `git` not present | initialise git, tag releases, keep README updates short |
| 4 | Schema is "text everywhere" and JSON-in-text columns (`rankOverrides`, `koRecorders`, bracket map) | M | 01_schema.sql | typed columns / jsonb in a future migration, with converters |
| 5 | New column needs edits in 4 places (SQL, `COLS`, Apps Script `TABLES`, `SCHEMA_VERSION`) | M | CLAUDE.md | single schema definition generating the others |
| 6 | No FKs for logical links (matches.groupId, teamIds arrays, courtId) | M | arrays of ids | acceptable for Sheets parity; add integrity checks / tests |
| 7 | No migration runner/versioning on Supabase | M | manual SQL 01-38; seed scripts mixed in | numbered folder + `schema_migrations` table; separate `seed/` folder |
| 8 | Tests are plain Node scripts with ad-hoc output, ~50 files, some assert on UI source strings | M | `tests/` | add a single runner (`npm test`) and exit codes; keep string-wiring tests but label them |
| 9 | Date-dependent test: `tests/backend.test.js` "Americano ... live score" failed earlier in the project when the test tournament date equalled the current day; it passed in this assessment run (2026-12-02) | L | flaky by date | pin the clock in the test |
| 10 | Duplicate/parallel logic: ranking comparers for teams, players, leagues; `rankedTeamsByGroup` + `cmpTeamRows` + `overallRanking` partly overlap; group plan logic duplicated between `generateGroupMatches` (initial slots) and `groupPlan` (scheduled) | M | engine.js | consolidate behind `rankRows` once tests pin current behaviour |
| 11 | Legacy stages (QUARTER/SEMI/FINAL tournament stage values) and retired settings kept for compatibility | L | `STAGES` comment, `KNOCKOUT_SIZES` | document, retire later |
| 12 | `innerHTML` string templating with manual `UI.esc` | M | 26 `innerHTML/eval` hits in js/ | audit escaping on every user-supplied field (names, locations, media captions); no framework safety net |
| 13 | Public Supabase anon key in `js/config.js` | L | by design | keep RLS strict; never add service key |
| 14 | AI endpoint depends on external credits/model name | L | AI 400 earlier | clearer UI error + health check button |
| 15 | No lint/format/type tooling; no CI | M | no package.json | ESLint + `node --check`, GitHub Actions running all suites |
| 16 | Docs scattered (README holds all release notes, `MIGRATION.md`, one guide) | L | README | this `docs/` set; trim README to current-state |
| 17 | `act()` is async but `runAction` sync; large snapshot reads for each act | L | core.js `readState(only)` | measure on large tournaments |
| 18 | Time handling: `matchNowIso`, `_dubai_now` assume Dubai time | L | engine/SQL | confirm intent; centralise |

## Risk areas for future enhancements
- Anything touching `rankRows` / `overallRanking` / `qualifierQuotas`: affects group tables, qualification, brackets and mapped drafts at once.
- `saveBracketMap`, `refreshMappedDrafts`, `confirmBracket`, `regenerateBracket`: bracket tokens must stay in sync with ranking changes.
- `normalise`: every new field needs a default or older databases break.
- `runAction` gates (blocked/approval/closed): new actions must declare roles and `viaTid`.
- Access control is enforced both in engine (roles) and RLS (column grants/policies); changes need both.

## Validation results (2026-12-02, no code changes)
- `tests/*.test.js`: all 48 files pass (e.g. engine 67, backend 35, league 35, v26au 9, v26av 10).
- `supabase/tests/run.mjs` 156 passed; `api.test.mjs` 47 passed; `services/test.mjs` 20 passed.
- Not validated: real Supabase deployment, real Anthropic call, browser rendering (static review only), Apps Script runtime.
