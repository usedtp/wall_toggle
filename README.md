# Wall Movement Toggle

Foundry VTT module for v14. Requires [usedtp Logger](https://github.com/usedtp/usedtp-logger), which Foundry installs with it. Covers every Scene Level. One click stops walls from blocking token movement on the current scene, for every player. Click again to restore.

- Two modes: walls only (closed doors still block), or walls and doors.
- dnd5e: other creatures' tokens stop blocking movement too, in both modes.
- Sight, light and sound walls are untouched.
- Every wall's original setting is saved and restored exactly.
- GM and Assistant GM only. An Assistant GM's toggle is made by the active GM, so two GMs never overwrite each other.
- Walls drawn while a mode is on follow the mode and are restored with the rest.
- Players get a notice when it changes.
- One area: select walls on the Walls layer (drag a box around a room or corridor) and press the square button; only those walls stop blocking, doors included. Press it again to restore them. The area is separate from the two modes.
- Walls restore on their own when combat starts on the scene, or when another scene becomes active, so a forgotten toggle never carries into the next fight. Each can be turned off in Configure Settings > Wall Movement Toggle.

## Use

- **Buttons** (Token and Walls toolbars, lit = active):
  - Walking person: walls don't block, closed doors still do.
  - Open door: walls and closed doors don't block.
  - Click the lit button to restore. Click the other button to switch modes directly.
  - Square (Walls toolbar only): the walls you selected stop blocking, doors too. Click again to restore them.
- **Hotkeys:** set one for each mode, and one for the selected walls, in Configure Controls > Wall Movement Toggle.
- **Report a problem:** right-click either button, then Report error or Report unclear. The report includes the mode, scene and wall counts, and shows in usedtp Logger > Open logs.

## Self-test

On the first load of each new version, usedtp Logger runs a self-test on a hidden scene: both modes, one selected door opened apart from the modes, collision through walls and doors, the dnd5e token rule, exact restore, and the restore when a combat starts (it starts and deletes an empty combat on the hidden scene). The GM gets a whispered result.

## Install

In Foundry: Add-on Modules > Install Module > paste the manifest URL:

```
https://github.com/usedtp/wall_toggle/releases/latest/download/module.json
```

## Note

A token moved through a wall gets vision on the other side, so players can see areas behind walls while the toggle is on.

## Names

The repository is `wall_toggle`; the Foundry module id is `wall-movement-toggle`. Logs, flags and `game.modules` use the id; GitHub URLs and the usedtp Logger dry run use the repository name.

## Errors

If a toggle fails, the error goes to usedtp Logger: Game Settings > usedtp Logger > Open logs, filtered by Wall Movement Toggle.

## Releases

Bump `version` in module.json and add a CHANGELOG entry, then push to main. GitHub Actions runs the tests and publishes the release.

## License

MIT
