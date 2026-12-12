# Learnings for agents working on wall_toggle

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets and queries) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (the `uses` SHA and `ci-ref` must match the `usedtp-logger` devDependency SHA). Required status check name: "check / check". `npm install` once before `npm test`. (2026-12-11)
- The repo is named wall_toggle but the module id is wall-movement-toggle: logs, flags, `game.modules` and result files use the id; GitHub URLs and the logger dry run use the repo name. (2026-12-11)
- tests/helpers/env.mjs is test kit v2 (`installWorld`) plus wall constants, keybindings and scene controls (KIT-GAP lines). `env.fresh(walls)` puts a new kit Scene with Wall documents on the canvas per test; writes are real kit documents, so updateScene, updateWall and createWall fire as in Foundry. `env.failWallUpdate = n` makes the n-th wall update call throw; `env.addWalls` creates walls with fixed ids (keepId). The module registers hooks at import, so call setup() once per file, before importing scripts. (2026-12-11)
- Kit v2 documents have no schema defaults: a Wall created without `door` had `door` undefined, so the walls mode skipped it and the self-test run on the mock failed. env.mjs fills Foundry's Wall defaults in a preCreateWall hook (KIT-GAP). (2026-12-11, failed until fixed)
- Kit bug (KIT-GAP in env.mjs): the kit's logger stub stores the second argument of warn/info/debug as `err`, while the real Logger's `warn(msg, data)` has no err, so `entry.data` was undefined for a warn. Read entry data with `env.entryData(entry)` until the kit is fixed. (2026-12-11, failed until fixed)
- In tests the scene under test is `canvas.scene`; `env.scene` is the kit's scene builder. (2026-12-11)
- A toggle started by a hotkey is not awaited; a test must wait for it to finish (`await env.settle()`, from the kit) or the next test meets the busy lock and does nothing. (2026-12-11, two tests failed until fixed)
- Coverage floor is on: coverage-baseline.json holds each scripts/ file's whole-percent of lines run by Node tests; CI fails when a file drops below it or a new scripts/ file is loaded by no test. After adding tests, raise it with `node node_modules/usedtp-logger/ci/coverage.mjs --write`. selftest.mjs stays below 100: the dnd5e path probe runs only in a live dnd5e world. (2026-12-11)
- All tests are node:test and none waits on a real timer: the module starts no timers, and the hotkey toggle and wall syncs finish in microtasks, so `env.settle()` or `core.flush()` is enough and fake timers are not needed. (2026-12-11, read of scripts/)
- The repo copy of module.json has no `download`; the release workflow writes url, manifest, download, bugs, readme and changelog into the released copy. (2026-12-11)

## Mode switch (1.4.0)
- Every toggle runs on the active GM, one at a time (`serial` in scripts/main.mjs). Another GM's toggle goes through `UsedtpLogger.gm.request(MODULE, "setMode", { sceneId, target })`; validate accepts only GM senders, a known scene and a known mode. (2026-12-11)
- `planMode(scene, target)` is pure and builds the new saved list from the old one, so a wall keeps its first original. Order of writes: one `scene.update` (saved and mode together), then one wall update; on a failed wall update the old saved and mode are written back. (2026-12-11)
- The module's own wall updates pass `{ "wall-movement-toggle": true }` as the operation so the updateWall hook skips them. Inferred, not checked live: Foundry v14 passes custom operation keys to updateWall's options. In case it does not, the hook also ignores any change to "no block", so a lost option cannot drop a saved original. (2026-12-11)
- In tests, users gm1 (active GM, sorts first) and gm2 (Assistant GM). The kit's activeGM is the first GM by id. (2026-12-11)
- tests/helpers/env.mjs uses the real lang/en.json for `game.i18n.localize`, so tests compare the text players see. (2026-12-11)
- dnd5e 6.0.0 to 6.1.2 (checked in each release zip) still call `dnd5e.determineOccupiedGridSpaceBlocking` from `Token5e#constrainMovementPath` and `findMovementPath`, but only when the world setting `dnd5e.movementAutomation` is "full" (default) and the mover is a creature. With "noBlocking" or "none" creatures never block, the hook never fires, and the mode has nothing to do. The self-test reads the setting and does not run the dnd5e part then. (2026-12-12, dnd5e source read)

## Auto restore (1.7.0)
- Combat start (1.8.1) = the combat's round goes from 0 to above 0, tracked per combat on every client (`noteCombat` on ready, createCombat, deleteCombat; `startsCombat` on updateCombat); only the active GM restores. Not `combatStart`, which fires only in the browser that pressed Begin Combat, and not `changes.round === 1` (WT-13). A combat never seen before falls back to a move to round 1 that is not `direction: -1`. (2026-12-12)
- Combats may be unlinked (scene null): `combatScenes` uses the linked scene, every combatant's `sceneId`, else the active scene. (2026-12-12)
- Scene change = `updateScene` with `changes.active === true` on the active GM; every other scene with a mode is restored. Viewing a scene without activating it does not count, so GM prep on another scene does not close the players' walls. (2026-12-12)
- tests/helpers/env.mjs: `game.i18n.format` fills {name} from the real lang strings; `Combat#startCombat` is a KIT-GAP. (2026-12-12)

## Area (1.8.0)
- The area is a scene flag `area` (wall ids), apart from `mode`. A wall is open when the mode covers it or it is in the area; `planMode(scene, mode, area)` and `applyState(scene, { mode, area })` handle both, so the saved list and rollback are shared. Only flags that change are written, so updateScene can tell a mode change from an area change for the notice. (2026-12-12)
- The area comes from `canvas.walls.controlled` (the GM's drag box on the Walls layer), so the button is on the Walls toolbar only. Inferred from Foundry v12/v13 PlaceablesLayer; live check: select walls and press. tests/helpers/env.mjs `env.select(ids)` sets canvas.walls (KIT-GAP). (2026-12-12)
- GM request "setArea" { sceneId, ids }: GM sender only, ids must be walls on that scene, at most 2000. (2026-12-12)
- Coverage of core.mjs fell to 98 with the area; the floor stays 100: the Assistant GM warning and player paths of setArea got tests instead. (2026-12-12)
- A wall edit inside an area was ignored at first because the updateWall hook checked only the mode; it checks `isOpen(scene)` now. (2026-12-12, failed until fixed)

## Bugs found
- WT-3: a switch wrote the saved list as `[]` partway through and rebuilt it from the walls as they were; a second GM's toggle or a failed wall write could lose original wall settings for good. Fixed in 1.4.0. Source: Foundry modules review. (2026-12-11)
- WT-8: walls drawn during a mode still blocked, and edits to saved walls were undone at restore. Fixed in 1.4.0. Source: Foundry modules review. (2026-12-11)
- WT-9: an ignored toggle (busy, no scene) returned before refreshing the toolbar, so the button showed a mode the scene was not in. Fixed in 1.4.0. Source: Foundry modules review. (2026-12-11)
- WT-4: the self-test fired dnd5e's blocking hook itself, so it passed on any system and would not notice dnd5e renaming the hook. Replaced in 1.4.0 by a real path check. Source: Foundry modules review. (2026-12-11)
- WT-12: the live run on Mick's world (wall_toggle 1.6.0) failed all 3 dnd5e steps with "dnd5e calls dnd5e.determineOccupiedGridSpaceBlocking". dnd5e did not drop the hook (6.0.0 to 6.1.2 all call it), so the module code is unchanged. Source: the self-test assumed dnd5e always checks creatures; dnd5e skips the check unless Movement Automation is Full, or when another module replaces Token#constrainMovementPath. 1.6.1: the dnd5e part is not run when the setting is off, a failure now names the dnd5e version, the setting, the token class and whether the path check is dnd5e's own, and each step also checks where the path ends. (2026-12-12, Node tests; live cause to confirm on the next run)
- WT-13: the live run on Mick's world (Foundry v14, wall_toggle 1.8.0) failed "walls restore on their own when combat starts on the scene: combat started: expected 1, got 2": after `startCombat()` on an empty combat on the sandbox scene, the combat was on round 2. Source: the self-test, and the module's start check, both assumed Begin Combat leaves a combat on round 1 (inferred from v12/v13). Not yet known whether v14 sends round 2 in one update or round 1 then 2, or whether another module advanced it. Fixed in 1.8.1: start = round 0 to above 0; the self-test checks round >= 1. tests/selftest.test.mjs reproduces it with a startCombat that ends on round 2 (failed before the fix). (2026-12-12, Node tests; live to confirm on the next run)

## Layout and dry run (1.5.0)
- scripts/core.mjs: mode switch, GM request, wall sync, report context; nothing runs on import. scripts/main.mjs: hooks, buttons, hotkeys, api only. scripts/id.mjs: the module id. (2026-12-11)
- The self-test imports ./core.mjs, so the installed suite drives the installed core and a logger dry run (`UsedtpLogger.selfTest.dryRun({ repo: "wall_toggle", sha })`) drives the branch core. The createWall/updateWall and dnd5e hooks stay the installed module's in a dry run: a branch change to them shows only after a release. (2026-12-11)
- tests/selftest.test.mjs runs the live suite on the mock with a fake `t` (collision from wall segments). Change it when a step is added. (2026-12-11)

## Logger adapter (1.6.0)
- scripts/diag.mjs is usedtp-logger templates/diag.mjs with only MODULE_ID and TITLE set; CI checks it because the logger minimum is 1.9.0. It reaches the logger through `UsedtpLogger.forModule`; kit v2 sets that up, so env.mjs has no bridge of its own. (2026-12-11)
- WT-10 bug: the old adapter's fallback `report()` answered "queued" when usedtp Logger was missing and nothing was kept. The template answers "not-saved". Source: Foundry modules review (shared template fault). (2026-12-11)
- Self-test and world state (backlog item 10): the suite works only on the kit's sandbox scene and sandbox actors, and sets no world setting; a non-active GM's toggle sends the sandbox scene id, so nothing outside the sandbox changes. (2026-12-11, read of scripts/selftest.mjs and core.mjs)

- Test kit pinned to usedtp-logger 1.15.0 (e2847d3), which now has what this repo's helper added as KIT-GAP lines (settings definitions, DialogV2, user targets and isActiveGM, wall defaults, grid measuring, Combat#scene, game.time and more); those lines are gone. A kit getter can still be overridden by setting it on the document (`actor.statuses = new Set(...)`). Move the pin to a newer logger commit the same way: package.json and check.yml together, then `npm install`. (2026-12-12, npm run check)

## 2024 rules only (usedtp Logger 1.16.0)
- The 2024 PHB, DMG and MM are the rule set. Never take dnd5e content that could be the 2014 version: no 2014 compendium ids (dnd5e.items, spells, monsters, classes, races and the other non-24 packs), no search across every compendium. In a self-test use `t.find2024(documentName, name)` and `t.notRun` when no 2024 copy exists. Dec 12 2026, checked against dnd5e 6.1.2 system.json pack flags.
- CI step "rules2024" (usedtp-logger ci/rules-2014.mjs) fails on those lookups and on 2014-only rule words (ci/rules-2014-terms.json, for example "Use an Object", "subrace", "Ki Point"). A line that truly needs one carries `rules-2024-ok: <reason>`. The logger's own self-test checks the world's Rules Version setting is Modern and that no world item is stamped 2014.
