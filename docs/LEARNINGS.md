# Learnings for agents working on wall_toggle

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets and queries) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (the `uses` SHA and `ci-ref` must match the `usedtp-logger` devDependency SHA). Required status check name: "check / check". `npm install` once before `npm test`. (2026-12-11)
- The repo is named wall_toggle but the module id is wall-movement-toggle: logs, flags, `game.modules` and result files use the id; GitHub URLs and the logger dry run use the repo name. (2026-12-11)
- tests/helpers/env.mjs adds scenes with walls to the shared kit. `env.fresh(walls)` puts a new scene on the canvas per test; scene and wall writes fire updateScene, updateWall and createWall hooks, and `env.failWallUpdate = n` makes the n-th wall update throw. The module registers hooks at import, so call setup() once per file, before importing scripts. (2026-12-11)
- A toggle started by a hotkey is not awaited; a test must wait for it to finish (`settle()` in tests/main.test.mjs) or the next test meets the busy lock and does nothing. (2026-12-11, two tests failed until fixed)
- The repo copy of module.json has no `download`; the release workflow writes url, manifest, download, bugs, readme and changelog into the released copy. (2026-12-11)
