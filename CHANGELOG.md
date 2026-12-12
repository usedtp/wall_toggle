# Changelog

## 1.8.1
- Combat start is now any move from round 0 to a round above 0, not only to round 1. In a live run on Foundry v14 an empty combat came back on round 2 after Begin Combat, so a start that skips round 1 would not have restored the walls. A step back between rounds still never restores.
- Self-test: the "restore" step checks that the combat started, not that it is on round 1.

## 1.8.0
- Toggle walls in one area: select walls on the Walls layer (drag a box around a room or corridor), then press the new square button on the Walls toolbar or its hotkey. Only those walls stop blocking movement, doors included. Press again to restore them exactly. With nothing selected, the button says how to select.
- The area is separate from the two modes: turning a mode off leaves the area open, and clearing the area leaves the mode on. A wall in both keeps its first original setting. Tokens still block in an area alone.
- Combat start and activating another scene restore the area too. An Assistant GM's area is made by the active GM. The report includes the number of walls in the area.
- Self-test: new "area" part opens one door apart from the mode and checks exact restore.

## 1.7.0
- Walls restore on their own when a combat starts on a scene with a mode on (the combat's scene and every combatant's scene), so a forgotten toggle never leaves the party walking through walls in the next fight. Stepping back to round 1 does not count as a start.
- Walls restore on their own on every other scene when the GM activates a scene.
- Two world settings, both on by default: "Restore walls when combat starts" and "Restore walls when another scene becomes active". The GM gets a notice naming the scene each time.
- Self-test: new "restore" part starts an empty combat on the hidden scene and checks every wall is restored exactly.

## 1.6.1
- Self-test, dnd5e part: not run when dnd5e's Movement Automation setting is not Full, since creatures never block movement then and the mode has nothing to change. The message says so.
- Self-test, dnd5e part: when dnd5e does not check the creature, the failure names the dnd5e version, the setting, the token class and whether another module replaced dnd5e's path check. Each step also checks where the path ends, not only the blockers.
- No change to the mode itself: dnd5e 6.0.0 to 6.1.2 still use the hook this module clears.

## 1.6.0
- Uses usedtp Logger's shipped adapter (scripts/diag.mjs from its template). Without usedtp Logger, a report now says it was not saved instead of claiming it was queued.
- Requires usedtp Logger 1.9.0 or newer.

## 1.5.0
- usedtp Logger can dry-run a branch of this module: scripts/selftest.mjs exports `dryRunSetup()`, and the self-test drives the scripts/core.mjs next to it.
- Self-test split into three parts ("walls", "all", "dnd5e") that each start and end with the mode off, so one part can be run or resumed alone.
- Code split: scripts/core.mjs holds the mode switch with no side effects; scripts/main.mjs only wires hooks, buttons and hotkeys. No change in behaviour.

## 1.4.0
- Safer mode switch: one scene write and one wall write. If the wall write fails, the mode and saved list are put back, so no original wall setting is lost.
- Toggles from an Assistant GM are made by the active GM, one at a time, so two GMs toggling at once can no longer overwrite the saved walls.
- Walls drawn while a mode is on stop blocking too, and are restored when the mode is turned off. A wall edited to block during a mode keeps that setting at restore.
- The toolbar buttons redraw even when a toggle is ignored, so they never show a mode the scene is not in.
- Self-test: on dnd5e, checks a real path between a friendly and a hostile creature (dnd5e must still call its token blocking hook); also checks a wall drawn during a mode.
- Text moved to lang/en.json (same wording). Entry file renamed to scripts/main.mjs.
- Requires usedtp Logger 1.8.0 or newer (GM requests).

## 1.3.1
- Self-test only: finds items and walls by name or position, not by the order they were made in. No change to the module.

## 1.3.0
- Live self-test, run by usedtp Logger once after each update in the GM's browser, on a hidden scene: walls mode lets movement through walls but not closed doors, walls and doors mode frees the door, sight is never touched, dnd5e tokens stop blocking, and toggling off restores every wall exactly.
- `game.modules.get("wall-movement-toggle").api`: `getMode(scene)`, `setMode(mode)`, `reportContext()`.
- Requires usedtp Logger 1.1.2 or newer.

## 1.2.0
- Right-click either toolbar button for Report error or Report unclear. GM only. The report carries the mode, scene and wall counts.

## 1.1.0
- Errors now go to usedtp Logger. Requires the usedtp Logger module (installed automatically).
- Includes the 1.0.2 change in the repo source: on dnd5e, other creatures' tokens stop blocking movement while a mode is on.
- Releases are built by GitHub Actions when the version in module.json changes.

## 1.0.2
- dnd5e: other creatures' tokens stop blocking movement while either mode is on.

## 1.0.1
- Built for Foundry v14: covers every Scene Level, safe re-render of toolbar buttons, switch directly between modes.

## 1.0.0
- First release: two GM toggles (walls only, or walls and doors), hotkeys, exact restore.
