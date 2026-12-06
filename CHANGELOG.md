# Changelog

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
