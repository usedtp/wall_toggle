# Learnings for agents working on wall_toggle

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets and queries) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (the `uses` SHA and `ci-ref` must match the `usedtp-logger` devDependency SHA). Required status check name: "check / check". `npm install` once before `npm test`. (2026-12-11)
- The repo is named wall_toggle but the module id is wall-movement-toggle: logs, flags, `game.modules` and result files use the id; GitHub URLs and the logger dry run use the repo name. (2026-12-11)
- tests/helpers/env.mjs adds scenes with walls to the shared kit. `env.fresh(walls)` puts a new scene on the canvas per test; scene and wall writes fire updateScene, updateWall and createWall hooks, and `env.failWallUpdate = n` makes the n-th wall update throw. The module registers hooks at import, so call setup() once per file, before importing scripts. (2026-12-11)
- A toggle started by a hotkey is not awaited; a test must wait for it to finish (`settle()` in tests/main.test.mjs) or the next test meets the busy lock and does nothing. (2026-12-11, two tests failed until fixed)
- The repo copy of module.json has no `download`; the release workflow writes url, manifest, download, bugs, readme and changelog into the released copy. (2026-12-11)

## Mode switch (1.4.0)
- Every toggle runs on the active GM, one at a time (`serial` in scripts/main.mjs). Another GM's toggle goes through `UsedtpLogger.gm.request(MODULE, "setMode", { sceneId, target })`; validate accepts only GM senders, a known scene and a known mode. (2026-12-11)
- `planMode(scene, target)` is pure and builds the new saved list from the old one, so a wall keeps its first original. Order of writes: one `scene.update` (saved and mode together), then one wall update; on a failed wall update the old saved and mode are written back. (2026-12-11)
- The module's own wall updates pass `{ "wall-movement-toggle": true }` as the operation so the updateWall hook skips them. Inferred, not checked live: Foundry v14 passes custom operation keys to updateWall's options. In case it does not, the hook also ignores any change to "no block", so a lost option cannot drop a saved original. (2026-12-11)
- In tests, users gm1 (active GM, sorts first) and gm2 (Assistant GM). The kit's activeGM is the first GM by id. (2026-12-11)
- tests/helpers/env.mjs uses the real lang/en.json for `game.i18n.localize`, so tests compare the text players see. (2026-12-11)
- Unverified, needs a live dnd5e world: the self-test calls `Token#constrainMovementPath` with two waypoints and expects dnd5e to call `dnd5e.determineOccupiedGridSpaceBlocking` with the hostile token in `found`. If the step is not run or fails, check the v14/dnd5e 6 path API first. (2026-12-11)

## Bugs found
- WT-3: a switch wrote the saved list as `[]` partway through and rebuilt it from the walls as they were; a second GM's toggle or a failed wall write could lose original wall settings for good. Fixed in 1.4.0. Source: Foundry modules review. (2026-12-11)
- WT-8: walls drawn during a mode still blocked, and edits to saved walls were undone at restore. Fixed in 1.4.0. Source: Foundry modules review. (2026-12-11)
- WT-9: an ignored toggle (busy, no scene) returned before refreshing the toolbar, so the button showed a mode the scene was not in. Fixed in 1.4.0. Source: Foundry modules review. (2026-12-11)
- WT-4: the self-test fired dnd5e's blocking hook itself, so it passed on any system and would not notice dnd5e renaming the hook. Replaced in 1.4.0 by a real path check. Source: Foundry modules review. (2026-12-11)

## Layout and dry run (1.5.0)
- scripts/core.mjs: mode switch, GM request, wall sync, report context; nothing runs on import. scripts/main.mjs: hooks, buttons, hotkeys, api only. scripts/id.mjs: the module id. (2026-12-11)
- The self-test imports ./core.mjs, so the installed suite drives the installed core and a logger dry run (`UsedtpLogger.selfTest.dryRun({ repo: "wall_toggle", sha })`) drives the branch core. The createWall/updateWall and dnd5e hooks stay the installed module's in a dry run: a branch change to them shows only after a release. (2026-12-11)
- tests/selftest.test.mjs runs the live suite on the mock with a fake `t` (collision from wall segments). Change it when a step is added. (2026-12-11)
