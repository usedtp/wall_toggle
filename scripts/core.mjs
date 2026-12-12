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

/**
 * What a switch to target writes. Pure: reads the scene, changes nothing. The saved list is built from the old one,
 * so a wall saved earlier keeps its first original value, and the list is never empty partway through.
 * @returns {{ saved: Array<[string, number]>, walls: Array<{_id: string, move: number}> }}
 */
export function planMode(scene, target) {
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
export function syncWall(wall) {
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
  if (!scene || !isActiveGM() || !getMode(scene)) return false;
  if (!game.settings.get(MODULE, RESTORE_SETTING[reason])) return false;
  try {
    await applyMode(scene, null);
  } catch (err) {
    log().error("auto restore", err, { scene: scene.id, reason });
    return false;
  }
  log().info("walls restored", { scene: scene.id, reason });
  ui.notifications.info(game.i18n.format(`WMT.restored.${reason}`, { scene: scene.name }));
  if (scene.id === canvas?.scene?.id) refreshControls();
  return true;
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
    busy: pending > 0
  };
}

/** Resolves when every queued toggle and wall sync has finished (tests, self-test). */
export const flush = () => queue;
