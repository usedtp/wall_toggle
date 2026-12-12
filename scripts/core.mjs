/*
 * The mode switch, with no side effects at import: no hooks, no registrations. main.mjs wires it to Foundry.
 * A logger dry run loads the branch copy of this file beside the installed module, so nothing here may run on import.
 */
import { log } from "./diag.mjs";
import { MODULE_ID as MODULE } from "./id.mjs";

/** Marks wall updates made by this module, so the wall hooks leave them alone. */
const OWN = { [MODULE]: true };
const MODES = new Set(["walls", "all"]);
let queue = Promise.resolve();
let pending = 0;

const L = key => game.i18n.localize(`WMT.${key}`);
export const isActiveGM = () => !!game.user?.isGM && game.users?.activeGM?.id === game.user.id;
const gmHelper = () => globalThis.UsedtpLogger?.gm ?? game.modules?.get("usedtp-logger")?.api?.gm;

/** Current mode of a scene: "walls" (doors still block), "all" (nothing blocks), or null (normal). */
export function getMode(scene = canvas?.scene) {
  return scene?.getFlag(MODULE, "mode") || null;
}

/** Does this mode stop the wall from blocking? "walls" leaves doors alone. */
export function covers(mode, wall) {
  return mode === "all" || (mode === "walls" && wall.door === CONST.WALL_DOOR_TYPES.NONE);
}

/** Walls the GM opened by area (selected walls, doors included), as a Set of wall ids. Independent of the mode. */
export function getArea(scene = canvas?.scene) {
  return new Set(scene?.getFlag(MODULE, "area") ?? []);
}

/** Is anything on this scene open: a mode or an area? */
export const isOpen = scene => !!getMode(scene) || getArea(scene).size > 0;

/**
 * What a switch to target writes. Pure: reads the scene, changes nothing. The saved list is built from the old one,
 * so a wall saved earlier keeps its first original value, and the list is never empty partway through.
 * A wall is open when the mode covers it or it is in the area.
 * @param {Set<string>} [area] wall ids open by area; default the scene's current area
 * @returns {{ saved: Array<[string, number]>, walls: Array<{_id: string, move: number}> }}
 */
export function planMode(scene, target, area = getArea(scene)) {
  const NONE = CONST.WALL_MOVEMENT_TYPES.NONE;
  const old = new Map(scene.getFlag(MODULE, "saved") ?? []);
  const saved = [], walls = [];
  for (const w of scene.walls) {
    const original = old.has(w.id) ? old.get(w.id) : w.move;
    if (covers(target, w) || area.has(w.id)) {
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
 * Switch a scene to a mode and an area, on the active GM only. One scene write (saved list, mode, area), then one wall
 * write. If the wall write fails, the old flags are put back, so the flags never claim a state the walls are not in.
 * A key left out of next keeps its current value, read when the job runs.
 * @param {{ mode?: "walls"|"all"|null, area?: string[] }} next
 */
function applyState(scene, next) {
  return serial(async () => {
    const current = getMode(scene), currentArea = [...getArea(scene)];
    const mode = "mode" in next ? next.mode : current;
    const area = "area" in next ? next.area.filter(id => scene.walls.has(id)) : currentArea;
    const modeChanges = current !== mode;
    const areaChanges = area.length !== currentArea.length || !area.every(id => currentArea.includes(id));
    if (!modeChanges && !areaChanges) return;
    // Only the flags that change are written, so the updateScene notice can tell a mode change from an area change.
    const flags = (saved, m, a) => ({
      [`flags.${MODULE}.saved`]: saved,
      ...(modeChanges ? { [`flags.${MODULE}.mode`]: m ?? "" } : {}),
      ...(areaChanges ? { [`flags.${MODULE}.area`]: a } : {})
    });
    const before = flags(scene.getFlag(MODULE, "saved") ?? [], current, currentArea);
    const plan = planMode(scene, mode, new Set(area));
    await scene.update(flags(plan.saved, mode, area));
    try {
      if (plan.walls.length) await scene.updateEmbeddedDocuments("Wall", plan.walls, OWN);
    } catch (err) {
      await scene.update(before);
      throw err;
    }
  });
}

const applyMode = (scene, target) => applyState(scene, { mode: target });

/**
 * Keep a wall created or edited while a mode is on in step with the mode (active GM only): a new wall the mode
 * covers is saved and opened; an edit that makes a covered wall block becomes its new original. An edit to "no block"
 * is left alone: it cannot be told apart from this module's own writes if Foundry drops the OWN option.
 */
export function syncWall(wall) {
  return serial(async () => {
    const scene = wall.parent;
    const mode = getMode(scene);
    if (!scene || !scene.walls.has(wall.id) || !(covers(mode, wall) || getArea(scene).has(wall.id))) return;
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
export async function setMode(target) {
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

/**
 * Stop the given walls on the current scene from blocking movement (doors too), whatever the mode; null or [] restores
 * them. Replaces the scene's area. Any GM may call it; the active GM makes the change, as for setMode.
 * @param {string[]|null} ids wall ids, usually the walls the GM selected on the Walls layer
 */
export async function setArea(ids) {
  const scene = canvas?.scene;
  try {
    if (!scene || !game.user?.isGM) return;
    const area = [...new Set((ids ?? []).filter(id => typeof id === "string" && scene.walls.has(id)))];
    if (isActiveGM()) return await applyState(scene, { area });
    const gm = gmHelper();
    const r = gm ? await gm.request(MODULE, "setArea", { sceneId: scene.id, ids: area }) : { ok: false, reason: "no-helper" };
    if (!r.ok) {
      log().warn("area not done by the active GM", { reason: r.reason, walls: area.length, scene: scene.id });
      ui.notifications.warn(L("noGM"));
    }
  } catch (err) {
    log().error("area", err, { walls: ids?.length, scene: scene?.id });
    ui.notifications.error(L("failed"));
  } finally {
    refreshControls();
  }
}

/** Most walls one area request may name. */
const MAX_AREA = 2000;

/** The active GM's side of a toggle another GM asked for. */
export function registerRequests() {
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
  gm.register(MODULE, "setArea", {
    validate: (data, sender) => {
      if (!sender?.isGM || !data || typeof data !== "object") return false;
      if (!Object.keys(data).every(k => k === "sceneId" || k === "ids")) return false;
      const scene = typeof data.sceneId === "string" ? game.scenes?.get(data.sceneId) : null;
      return !!scene && Array.isArray(data.ids) && data.ids.length <= MAX_AREA
        && data.ids.every(id => typeof id === "string" && scene.walls.has(id));
    },
    handler: async ({ sceneId, ids }) => { await applyState(game.scenes.get(sceneId), { area: ids }); return true; },
    limit: 20
  });
}

/** World settings that turn each automatic restore on or off. */
export const RESTORE_SETTING = { combat: "restoreOnCombat", scene: "restoreOnScene" };

/**
 * Turn the mode off on a scene because something happened at the table (combat started, another scene became active),
 * so a GM who forgot cannot leave walls open. Active GM only, and only when the world setting for that trigger is on.
 * @param {Scene} scene
 * @param {"combat"|"scene"} reason
 * @returns {Promise<boolean>} true when walls were restored
 */
export async function restoreScene(scene, reason) {
  if (!scene || !isActiveGM() || !isOpen(scene)) return false;
  if (!game.settings.get(MODULE, RESTORE_SETTING[reason])) return false;
  try {
    await applyState(scene, { mode: null, area: [] });
  } catch (err) {
    log().error("auto restore", err, { scene: scene.id, reason });
    return false;
  }
  log().info("walls restored", { scene: scene.id, reason });
  ui.notifications.info(game.i18n.format(`WMT.restored.${reason}`, { scene: scene.name }));
  if (scene.id === canvas?.scene?.id) refreshControls();
  return true;
}

/** Whether each combat had started (round above 0) when last seen in this browser. */
const startedCombats = new Map();

/** Remember whether a combat has started (on ready and createCombat), or forget it (deleteCombat). */
export function noteCombat(combat, gone = false) {
  if (gone) startedCombats.delete(combat?.id);
  else if (combat?.id) startedCombats.set(combat.id, (combat.round ?? 0) > 0);
}

/**
 * Did this update start the combat: round 0 before, above 0 now? Read on every client so a GM who becomes the active
 * GM already knows. Foundry v14 can take an empty combat past round 1 at once (WT-13), so the round number is not used.
 * A combat never seen before counts as starting only on a move to round 1 that is not a step back.
 */
export function startsCombat(combat, changes, options) {
  const now = (combat?.round ?? 0) > 0;
  const was = startedCombats.has(combat?.id) ? startedCombats.get(combat.id) : !(changes?.round === 1 && options?.direction !== -1);
  noteCombat(combat);
  return now && !was;
}

/**
 * Scenes a combat is fought on: its linked scene and the scene of every combatant's token. With neither (an unlinked
 * combat with no combatants yet), the active scene.
 */
export function combatScenes(combat) {
  const ids = new Set();
  const linked = combat?.scene;
  if (linked) ids.add(typeof linked === "string" ? linked : linked.id);
  for (const c of combat?.combatants ?? []) if (c.sceneId) ids.add(c.sceneId);
  if (!ids.size && game.scenes?.active) ids.add(game.scenes.active.id);
  return [...ids].map(id => game.scenes?.get(id)).filter(Boolean);
}

/** Rebuild the toolbar so button states match the scene. */
export function refreshControls() {
  ui.controls?.render({ reset: true });
}

/** What the GM sees when reporting: mode, scene and wall counts. */
export function reportContext() {
  const scene = canvas?.scene;
  const walls = scene ? [...scene.walls] : [];
  return {
    mode: getMode(scene),
    scene: scene?.id,
    sceneName: scene?.name,
    walls: walls.length,
    blocking: walls.filter(w => w.move !== CONST.WALL_MOVEMENT_TYPES.NONE).length,
    saved: (scene?.getFlag(MODULE, "saved") ?? []).length,
    area: getArea(scene).size,
    busy: pending > 0
  };
}

/** Resolves when every queued toggle and wall sync has finished (tests, self-test). */
export const flush = () => queue;
