import { log } from "./diag.mjs";
import { MODULE_ID as MODULE } from "./id.mjs";
import { suite } from "./selftest.mjs";

/** Marks wall updates made by this module, so the wall hooks leave them alone. */
const OWN = { [MODULE]: true };
const MODES = new Set(["walls", "all"]);
let queue = Promise.resolve();
let pending = 0;

const L = key => game.i18n.localize(`WMT.${key}`);
const isActiveGM = () => !!game.user?.isGM && game.users?.activeGM?.id === game.user.id;
const gmHelper = () => globalThis.UsedtpLogger?.gm ?? game.modules?.get("usedtp-logger")?.api?.gm;

/** Current mode of a scene: "walls" (doors still block), "all" (nothing blocks), or null (normal). */
function getMode(scene = canvas?.scene) {
  return scene?.getFlag(MODULE, "mode") || null;
}

/** Does this mode stop the wall from blocking? "walls" leaves doors alone. */
function covers(mode, wall) {
  return mode === "all" || (mode === "walls" && wall.door === CONST.WALL_DOOR_TYPES.NONE);
}

/**
 * What a switch to target writes. Pure: reads the scene, changes nothing. The saved list is built from the old one,
 * so a wall saved earlier keeps its first original value, and the list is never empty partway through.
 * @returns {{ saved: Array<[string, number]>, walls: Array<{_id: string, move: number}> }}
 */
function planMode(scene, target) {
  const NONE = CONST.WALL_MOVEMENT_TYPES.NONE;
  const old = new Map(scene.getFlag(MODULE, "saved") ?? []);
  const saved = [], walls = [];
  for (const w of scene.walls) {
    const original = old.has(w.id) ? old.get(w.id) : w.move;
    if (covers(target, w)) {
      if (original === NONE) continue;
      saved.push([w.id, original]);
      if (w.move !== NONE) walls.push({ _id: w.id, move: NONE });
    } else if (old.has(w.id) && w.move !== original) {
      walls.push({ _id: w.id, move: original });
    }
  }
  return { saved, walls };
}

/** Run jobs one at a time on this browser, so two toggles never read the same old state. */
function serial(job) {
  pending++;
  const run = queue.then(job).finally(() => { pending--; });
  queue = run.catch(() => {});
  return run;
}

/**
 * Switch a scene to target, on the active GM only. One scene write (saved list and mode), then one wall write.
 * If the wall write fails, the old saved list and mode are put back, so the flag never claims a mode the walls are not in.
 */
function applyMode(scene, target) {
  return serial(async () => {
    const current = getMode(scene);
    if (current === target) return;
    const before = { saved: scene.getFlag(MODULE, "saved") ?? [], mode: current ?? "" };
    const plan = planMode(scene, target);
    await scene.update({ [`flags.${MODULE}.saved`]: plan.saved, [`flags.${MODULE}.mode`]: target ?? "" });
    try {
      if (plan.walls.length) await scene.updateEmbeddedDocuments("Wall", plan.walls, OWN);
    } catch (err) {
      await scene.update({ [`flags.${MODULE}.saved`]: before.saved, [`flags.${MODULE}.mode`]: before.mode });
      throw err;
    }
  });
}

/**
 * Keep a wall created or edited while a mode is on in step with the mode (active GM only): a new wall the mode
 * covers is saved and opened; an edit that makes a covered wall block becomes its new original. An edit to "no block"
 * is left alone: it cannot be told apart from this module's own writes if Foundry drops the OWN option.
 */
function syncWall(wall) {
  return serial(async () => {
    const scene = wall.parent;
    const mode = getMode(scene);
    if (!scene || !mode || !scene.walls.has(wall.id) || !covers(mode, wall)) return;
    const NONE = CONST.WALL_MOVEMENT_TYPES.NONE;
    if (wall.move === NONE) return;
    const saved = new Map(scene.getFlag(MODULE, "saved") ?? []);
    saved.set(wall.id, wall.move);
    await scene.update({ [`flags.${MODULE}.saved`]: [...saved] });
    await scene.updateEmbeddedDocuments("Wall", [{ _id: wall.id, move: NONE }], OWN);
  }).catch(err => log().error("wall sync", err, { wall: wall.id, scene: wall.parent?.id }));
}

/**
 * Put the current scene into the target mode. Idempotent: the mode the scene is already in does nothing.
 * Any GM may call it; the active GM makes the change, so two GMs toggling at once cannot overwrite the saved list.
 * @param {"walls"|"all"|null} target
 */
async function setMode(target) {
  const scene = canvas?.scene;
  try {
    if (!scene || !game.user?.isGM) return;
    if (target !== null && !MODES.has(target)) return;
    if (getMode(scene) === target) return;
    if (isActiveGM()) return await applyMode(scene, target);
    const gm = gmHelper();
    const r = gm ? await gm.request(MODULE, "setMode", { sceneId: scene.id, target }) : { ok: false, reason: "no-helper" };
    if (!r.ok) {
      log().warn("toggle not done by the active GM", { reason: r.reason, target, scene: scene.id });
      ui.notifications.warn(L("noGM"));
    }
  } catch (err) {
    log().error("toggle", err, { target, scene: scene?.id });
    ui.notifications.error(L("failed"));
  } finally {
    refreshControls();
  }
}

/** The active GM's side of a toggle another GM asked for. */
function registerRequests() {
  const gm = gmHelper();
  if (!gm?.register) return;
  gm.register(MODULE, "setMode", {
    validate: (data, sender) => !!sender?.isGM && !!data && typeof data === "object"
      && Object.keys(data).every(k => k === "sceneId" || k === "target")
      && typeof data.sceneId === "string" && !!game.scenes?.get(data.sceneId)
      && (data.target === null || MODES.has(data.target)),
    handler: async ({ sceneId, target }) => { await applyMode(game.scenes.get(sceneId), target); return true; },
    limit: 20
  });
}

/** Keybinding behaviour: press once to enter the mode, press again to restore. */
function pressMode(target) {
  return setMode(getMode() === target ? null : target);
}

/** Rebuild the toolbar so button states match the scene. */
function refreshControls() {
  ui.controls?.render({ reset: true });
}

/** What the GM sees when reporting: mode, scene and wall counts. */
function reportContext() {
  const scene = canvas?.scene;
  const walls = scene ? [...scene.walls] : [];
  return {
    mode: getMode(scene),
    scene: scene?.id,
    sceneName: scene?.name,
    walls: walls.length,
    blocking: walls.filter(w => w.move !== CONST.WALL_MOVEMENT_TYPES.NONE).length,
    saved: (scene?.getFlag(MODULE, "saved") ?? []).length,
    busy: pending > 0
  };
}

/** Right-click either toolbar button: Report error or Report unclear. Attached once per toolbar element. */
function attachReportMenu(root) {
  if (!(root instanceof HTMLElement) || root.dataset.wmtReportMenu) return;
  root.dataset.wmtReportMenu = "1";
  const report = category => log().guard("report menu", () => log().openReport(category, reportContext()));
  new foundry.applications.ux.ContextMenu.implementation(root, '[data-tool="wmtWalls"], [data-tool="wmtAll"]', [
    { label: L("menu.error"), icon: '<i class="fa-solid fa-triangle-exclamation"></i>', onClick: () => report("error") },
    { label: L("menu.unclear"), icon: '<i class="fa-solid fa-circle-question"></i>', onClick: () => report("unclear") }
  ], { jQuery: false, fixed: true });
}

Hooks.once("ready", () => {
  log().info("ready");
  game.modules.get(MODULE).api = { getMode, setMode, reportContext };
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE, suite, { title: "Wall Movement Toggle" });
  } catch (err) { log().error("self-test register", err); }
});

Hooks.on("renderSceneControls", (app, html) => {
  if (!game.user.isGM) return;
  try { attachReportMenu(html instanceof HTMLElement ? html : html?.[0]); } catch (err) { log().error("report menu attach", err); }
});

Hooks.once("init", () => {
  for (const [key, mode] of [["toggleWalls", "walls"], ["toggleAll", "all"]]) {
    game.keybindings.register(MODULE, key, {
      name: `WMT.key.${mode}.name`,
      hint: `WMT.key.${mode}.hint`,
      editable: [],
      restricted: true, // GM and Assistant GM only
      onDown: () => { pressMode(mode); return true; }
    });
  }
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
  }
});

// Tell everyone on the scene when the state changes, and keep the buttons in sync.
Hooks.on("updateScene", (scene, changes) => {
  if (!foundry.utils.hasProperty(changes, `flags.${MODULE}.mode`)) return;
  if (scene.id !== canvas?.scene?.id) return;
  const mode = getMode(scene);
  ui.notifications.info(L(`notice.${mode ?? "off"}`));
  if (game.user.isGM) refreshControls();
});

Hooks.on("canvasReady", () => { if (game.user.isGM) refreshControls(); });

// Walls drawn or edited while a mode is on follow the mode. Only the active GM writes.
Hooks.on("createWall", wall => { if (isActiveGM() && getMode(wall.parent)) syncWall(wall); });
Hooks.on("updateWall", (wall, changes, options) => {
  if (options?.[MODULE] || !("move" in (changes ?? {})) || changes.move === CONST.WALL_MOVEMENT_TYPES.NONE) return;
  if (isActiveGM() && getMode(wall.parent)) syncWall(wall);
});

// dnd5e: while either mode is on, other creatures' tokens don't block movement either.
// Runs on the client of whoever drags, so it applies to players too. No effect on other systems.
Hooks.on("dnd5e.determineOccupiedGridSpaceBlocking", (gridSpace, token, options, found) => {
  const scene = token?.document?.parent ?? canvas?.scene;
  if (getMode(scene) && typeof found?.clear === "function") found.clear();
});

export const _test = { planMode, covers, flush: () => queue };
