import { log } from "./diag.mjs";
import { MODULE_ID as MODULE } from "./id.mjs";
import { getMode, setMode, syncWall, registerRequests, refreshControls, reportContext, isActiveGM, restoreScene, combatScenes, RESTORE_SETTING, noteCombat, startsCombat, getArea, setArea, isOpen } from "./core.mjs";
import { suite } from "./selftest.mjs";

const L = key => game.i18n.localize(`WMT.${key}`);

/** Keybinding behaviour: press once to enter the mode, press again to restore. */
function pressMode(target) {
  return setMode(getMode() === target ? null : target);
}

/**
 * Area button and hotkey: with an area open, restore it; otherwise open the walls selected on the Walls layer.
 * With no wall selected, say how to select one.
 */
function pressArea() {
  if (getArea().size) return setArea(null);
  const ids = (canvas?.walls?.controlled ?? []).map(w => w.document?.id ?? w.id).filter(Boolean);
  if (!ids.length) {
    ui.notifications.warn(L("area.none"));
    refreshControls();
    return;
  }
  return setArea(ids);
}

/** Right-click either toolbar button: Report error or Report unclear. Attached once per toolbar element. */
function attachReportMenu(root) {
  if (!(root instanceof HTMLElement) || root.dataset.wmtReportMenu) return;
  root.dataset.wmtReportMenu = "1";
  const report = category => log().guard("report menu", () => log().openReport(category, reportContext()));
  new foundry.applications.ux.ContextMenu.implementation(root, '[data-tool="wmtWalls"], [data-tool="wmtAll"], [data-tool="wmtArea"]', [
    { label: L("menu.error"), icon: '<i class="fa-solid fa-triangle-exclamation"></i>', onClick: () => report("error") },
    { label: L("menu.unclear"), icon: '<i class="fa-solid fa-circle-question"></i>', onClick: () => report("unclear") }
  ], { jQuery: false, fixed: true });
}

Hooks.once("ready", () => {
  log().info("ready");
  game.modules.get(MODULE).api = { getMode, setMode, getArea, setArea, reportContext };
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE, suite, { title: "Wall Movement Toggle" });
  } catch (err) { log().error("self-test register", err); }
});

Hooks.on("renderSceneControls", (app, html) => {
  if (!game.user.isGM) return;
  try { attachReportMenu(html instanceof HTMLElement ? html : html?.[0]); } catch (err) { log().error("report menu attach", err); }
});

Hooks.once("init", () => {
  for (const [reason, key] of Object.entries(RESTORE_SETTING)) {
    game.settings.register(MODULE, key, {
      name: `WMT.setting.${reason}.name`,
      hint: `WMT.setting.${reason}.hint`,
      scope: "world",
      config: true,
      type: Boolean,
      default: true
    });
  }
  for (const [key, mode] of [["toggleWalls", "walls"], ["toggleAll", "all"]]) {
    game.keybindings.register(MODULE, key, {
      name: `WMT.key.${mode}.name`,
      hint: `WMT.key.${mode}.hint`,
      editable: [],
      restricted: true, // GM and Assistant GM only
      onDown: () => { pressMode(mode); return true; }
    });
  }
  game.keybindings.register(MODULE, "toggleArea", {
    name: "WMT.key.area.name",
    hint: "WMT.key.area.hint",
    editable: [],
    restricted: true,
    onDown: () => { pressArea(); return true; }
  });
  try { registerRequests(); } catch (err) { log().error("register GM request", err); }
});

Hooks.on("getSceneControlButtons", (controls) => {
  if (!game.user.isGM) return;
  const mode = getMode();
  for (const layer of ["tokens", "walls"]) {
    const group = controls[layer];
    if (!group?.tools) continue;
    const base = Object.keys(group.tools).length;
    group.tools.wmtWalls = {
      name: "wmtWalls",
      title: L("tool.walls"),
      icon: "fa-solid fa-person-walking",
      order: base,
      toggle: true,
      active: mode === "walls",
      visible: true,
      onChange: (event, active) => setMode(active ? "walls" : (getMode() === "walls" ? null : getMode()))
    };
    group.tools.wmtAll = {
      name: "wmtAll",
      title: L("tool.all"),
      icon: "fa-solid fa-door-open",
      order: base + 1,
      toggle: true,
      active: mode === "all",
      visible: true,
      onChange: (event, active) => setMode(active ? "all" : (getMode() === "all" ? null : getMode()))
    };
    // Selecting walls happens on the Walls layer, so the area button lives there only.
    if (layer === "walls") group.tools.wmtArea = {
      name: "wmtArea",
      title: L("tool.area"),
      icon: "fa-solid fa-vector-square",
      order: base + 2,
      toggle: true,
      active: getArea().size > 0,
      visible: true,
      onChange: () => pressArea()
    };
  }
});

// Tell everyone on the scene when the state changes, and keep the buttons in sync.
// A mode change gets the mode notice; an area change on its own gets the area notice.
Hooks.on("updateScene", (scene, changes) => {
  const modeChanged = foundry.utils.hasProperty(changes, `flags.${MODULE}.mode`);
  const areaChanged = foundry.utils.hasProperty(changes, `flags.${MODULE}.area`);
  if (!modeChanged && !areaChanged) return;
  if (scene.id !== canvas?.scene?.id) return;
  if (modeChanged) ui.notifications.info(L(`notice.${getMode(scene) ?? "off"}`));
  else {
    const count = getArea(scene).size;
    ui.notifications.info(count ? game.i18n.format("WMT.notice.area", { count }) : L("notice.areaOff"));
  }
  if (game.user.isGM) refreshControls();
});

Hooks.on("canvasReady", () => { if (game.user.isGM) refreshControls(); });

// Walls drawn or edited while a mode is on follow the mode. Only the active GM writes.
Hooks.on("createWall", wall => { if (isActiveGM() && getMode(wall.parent)) syncWall(wall); });
Hooks.on("updateWall", (wall, changes, options) => {
  if (options?.[MODULE] || !("move" in (changes ?? {})) || changes.move === CONST.WALL_MOVEMENT_TYPES.NONE) return;
  if (isActiveGM() && isOpen(wall.parent)) syncWall(wall);
});

// dnd5e: while either mode is on, other creatures' tokens don't block movement either.
// Runs on the client of whoever drags, so it applies to players too. No effect on other systems.
Hooks.on("dnd5e.determineOccupiedGridSpaceBlocking", (gridSpace, token, options, found) => {
  const scene = token?.document?.parent ?? canvas?.scene;
  if (getMode(scene) && typeof found?.clear === "function") found.clear();
});


// Walls restore on their own when combat starts (round 0 to above 0) or another scene becomes active, so a
// forgotten toggle cannot carry into the next fight. Every client tracks combats; only the active GM writes.
Hooks.once("ready", () => { for (const c of game.combats ?? []) noteCombat(c); });
Hooks.on("createCombat", combat => noteCombat(combat));
Hooks.on("deleteCombat", combat => noteCombat(combat, true));
Hooks.on("updateCombat", (combat, changes, options) => {
  if (!startsCombat(combat, changes, options) || !isActiveGM()) return;
  for (const scene of combatScenes(combat)) restoreScene(scene, "combat");
});
Hooks.on("updateScene", (scene, changes) => {
  if (changes?.active !== true || !isActiveGM()) return;
  for (const other of game.scenes) if (other.id !== scene.id && isOpen(other)) restoreScene(other, "scene");
});
