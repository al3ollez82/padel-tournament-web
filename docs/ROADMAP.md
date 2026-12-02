# 10. Development Roadmap (all items need approval)

## Phase 0: Stabilise (days)
- git baseline, `.gitignore`, `package.json` scripts, `run-all` test runner, CI.
- Pin the clock in the date-dependent Americano test.
- Confirm AI endpoint health (credits, model name).

## Phase 1: Safety net (1-2 weeks)
- Characterization tests: snapshot group tables, overall ranking, qualification, brackets, schedules for a few real tournaments (MEN/LADIES/MIX, special pools) so refactors prove "same output".
- Escaping audit of `innerHTML` templates.
- Schema migration table + separate seed folder.

## Phase 2: Maintainability (2-4 weeks)
- Split `engine.js` and `coach.js` into modules with the same bundle output.
- Single schema source generating SQL/COLS/TABLES.
- Typed/jsonb columns for JSON-in-text fields.

## Phase 3: Product
- Decide on Apps Script retirement; finish or drop Azure SQL.
- Documentation of organizer flows with screenshots; in-app help.
- Possible features: multi-language, exportable PDFs of draws, notification channels.

## Always
Keep release convention (version bump, README entry, tests, generated files rebuilt).
