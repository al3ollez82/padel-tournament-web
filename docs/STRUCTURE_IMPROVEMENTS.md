# 9. Recommended Project Structure Improvements (proposals, not applied)

Goal: lower risk without changing behaviour. Each step should be a separate, tested, approved change.

```
padel-tournament-web/
  CLAUDE.md
  docs/                      (done)
  src/engine/                engine split into modules (rank.js, groups.js, draws.js, schedule.js, leagues.js, ai.js ...)
  dist/engine.js             concatenated ES5 bundle (what browser, Deno, Apps Script consume)
  js/ css/ ...               unchanged UI
  supabase/
    migrations/NN_*.sql      numbered, applied in order
    seed/                    one-off scripts (32, 33, 36, 38)
    functions/api/
    tests/
  tests/
    run-all.js               single runner with exit code
    unit/ ui-wiring/
  .github/workflows/ci.yml
  package.json               scripts: test, build, verify (no runtime deps)
```
Incremental order: (1) git + .gitignore, (2) `package.json` scripts wrapping existing commands, (3) `tests/run-all.js`, (4) CI, (5) move SQL into `migrations/` and `seed/`, (6) split the engine only after characterization tests lock current outputs.
