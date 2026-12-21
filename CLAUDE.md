# Wall Movement Toggle: guide for agents

Foundry VTT v14 module (repo wall_toggle, module id wall-movement-toggle): two GM toolbar buttons and hotkeys that make walls, or walls and doors, stop blocking movement on the current scene and restore them exactly. On dnd5e, tokens stop blocking too while a mode is on. Entry point: scripts/main.mjs. Read the test lines of docs/LEARNINGS.md before changing anything (`grep -n -i -A1 "test\|mock\|kit" docs/LEARNINGS.md`); add a line there for every bug you find or rule you learn.

## Files
- `core.mjs` the mode switch (`planMode` pure, `setMode`, wall sync, the GM request); nothing runs on import, because a logger dry run loads a branch copy beside the installed one.
- `main.mjs` hooks, toolbar buttons, hotkeys, report menu, api; `id.mjs` the module id; `selftest.mjs` the live self-test; `diag.mjs` the logger template (change only MODULE_ID and TITLE).

## Tests
- How to write and run tests: the usedtp testing guide, foundry-testing/TESTING-GUIDE.md in the project's shared folder (/mnt/project-files). Follow it.
- `npm install` once. `npm test` runs tests/*.test.mjs on node:test and prints only failures.
- One file while working: `node --test --test-reporter=spec tests/switch.test.mjs`; one test: add `--test-name-pattern "<part of the name>"`.
- Before each commit: `npm run check` runs what CI runs (syntax, lint, tests, module.json and CHANGELOG, coverage floor).
- Setup: tests/helpers/env.mjs on the shared kit v2 (`installWorld` from `usedtp-logger/test-kit`); `env.fresh(walls)` per test, the scene under test is `canvas.scene`. Never mock `game`, `ui`, `Hooks`, `foundry` or `CONFIG` in a test file; add what the kit lacks to the helper with a `KIT-GAP:` comment.
- A hotkey toggle is not awaited by the module: `await env.settle()` after it. Wall syncs run in a queue: `await core.flush()` after a wall create or edit.
- Live self-test steps: write new ones with `t.check` (the list form: place, do, expect, never; usedtp-logger README, "Live steps: the list form"), copied from the closest passing step (`node node_modules/usedtp-logger/ci/live-steps.mjs --like "<words>"`). CI step livesteps refuses fixed waits (setTimeout, pause, sleep) in live step files and any rise above live-steps-baseline.json. A new kind of live fault is fixed in the kit, not with a note here.

## Rules for changes
- CI also breaks your changed lines in scripts/ on purpose (9 in 10 must make a test fail, inside the check's usual time), and a CHANGELOG fix line needs a test that fails on the code before the fix and must end with `(why: <cause>)`, one of the causes in usedtp-logger ci/breakcheck.mjs `WHY`. Test fault counts in test-quality-baseline.json only go down (`node node_modules/usedtp-logger/ci/test-quality.mjs --write` after lowering one). The issue "Breaks no test caught (nightly)" lists breaks you must catch when you change those files.
- New code that reads a token's position, picks the active GM, checks what a player can see, saves a file, whispers the GMs or looks up 2024 content uses `UsedtpLogger.doors` (usedtp-logger README, "Doors"). CI counts the raw uses left in scripts/ (test-quality-baseline.json, raw* kinds); they only go down.
- Branch and PR; merge only after the "check / check" CI job passes.
- Test-only changes merge without a release. A change under scripts/ or lang/ bumps module.json version and adds a CHANGELOG `## x.y.z` entry in the same PR; the release workflow builds the tag, zip and manifest. Never delete, overwrite or re-tag a release.
- The usedtp-logger pin is the same SHA in package.json and .github/workflows/check.yml (`uses` and `ci-ref`).
- No player character names anywhere (code, tests, docs, commits).
