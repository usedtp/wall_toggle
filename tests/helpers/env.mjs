// Foundry globals for wall_toggle Node tests: the shared usedtp test kit v2 (installWorld) plus what the kit does not
// model yet (wall constants, keybindings, scene controls) and the real English strings. Call setup() once per test
// file, before importing scripts: the module registers its hooks on the globals that exist at import time.
// Call env.fresh() per test for a new scene on the canvas.
import { readFileSync } from "node:fs";
import { installWorld, Scene, Combat } from "usedtp-logger/test-kit";

const LANG = JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url), "utf8"));

export const MODULE = "wall-movement-toggle";
export const NONE = 0, NORMAL = 20;
export const DOOR = 1;

export function setup(o = {}) {
  const env = installWorld({
    // gm1 sorts first, so it is game.users.activeGM; gm2 is an Assistant GM in another browser.
    users: [{ id: "gm1", name: "GM", isGM: true }, { id: "gm2", name: "Assistant", isGM: true }, { id: "p1", name: "Player" }],
    modules: { [MODULE]: { id: MODULE, active: true } },
    ...o
  });
  // Real English strings, so tests compare the text players see. A missing key comes back as the key.
  game.i18n.localize = k => { const v = foundry.utils.getProperty(LANG, k); return typeof v === "string" ? v : k; };
  game.i18n.format = (k, data = {}) => game.i18n.localize(k).replace(/{(\w+)}/g, (m, n) => n in data ? String(data[n]) : m);
  // KIT-GAP: wall constants, keybindings and the scene controls app are not in the kit.
  Object.assign(CONST, {
    WALL_MOVEMENT_TYPES: { NONE, LIMITED: 10, NORMAL },
    WALL_DOOR_TYPES: { NONE: 0, DOOR, SECRET: 2 },
    // KIT-GAP: token dispositions, for the self-test's dnd5e sandbox tokens.
    TOKEN_DISPOSITIONS: { SECRET: -2, HOSTILE: -1, NEUTRAL: 0, FRIENDLY: 1 }
  });
  // KIT-GAP: kit documents have no schema defaults. Foundry's WallDocument fills these, and covers() reads door.
  Hooks.on("preCreateWall", wall => {
    for (const [k, v] of Object.entries({ move: NORMAL, sight: NORMAL, light: NORMAL, sound: NORMAL, door: 0, ds: 0, dir: 0 })) wall[k] ??= v;
  });
  // KIT-GAP: Combat#startCombat. Foundry's sends { round: 1, turn: 0 } with no direction; the self-test calls it.
  Combat.prototype.startCombat ??= async function () { await this.update({ round: 1, turn: 0 }); return this; };
  game.keybindings = { reg: {}, register(m, k, opt) { this.reg[k] = opt; } };
  env.renders = 0;
  ui.controls = { render() { env.renders++; } };

  // KIT-GAP: the kit's logger stub stores the 2nd argument of warn/info/debug as `err`; the real Logger's
  // warn(msg, data) has no err. Read an entry's data through this until the kit is fixed.
  env.entryData = e => e && (e.level === "error" ? e.data : e.data ?? e.err);
  /** Run every hook registered under name, as Foundry does, and wait for async handlers. */
  env.fire = async (name, ...a) => { Hooks.callAll(name, ...a); await env.settle(); };
  /** The toolbar the GM would see (tokens layer). */
  env.tools = () => {
    const c = { tokens: { tools: {} }, walls: { tools: {} } };
    Hooks.callAll("getSceneControlButtons", c);
    return c.tokens.tools;
  };

  /**
   * A new scene on the canvas, as GM. walls: [id, move, door]. Scene and wall writes are real kit documents, so they
   * fire updateScene, updateWall and createWall. env.sceneWrites and env.wallWrites count update calls;
   * env.failWallUpdate = n makes the n-th wall update call from now throw.
   */
  env.fresh = (walls = []) => {
    env.setUser("gm1");
    env.failWallUpdate = 0;
    env.wallWrites = 0;
    env.sceneWrites = 0;
    const scene = env.scene({ name: "Test scene", view: true });
    for (const [id, move, door = 0] of walls) env.placeable(scene, "Wall", { _id: id, move, door, sight: 20 });
    const hide = (k, fn) => Object.defineProperty(scene, k, { value: fn, enumerable: false, writable: true });
    hide("update", (changes, options) => { env.sceneWrites++; return Scene.prototype.update.call(scene, changes, options); });
    hide("updateEmbeddedDocuments", async (type, ups, options) => {
      if (type === "Wall") {
        env.wallWrites++;
        if (env.failWallUpdate && --env.failWallUpdate === 0) throw new Error("wall update refused");
      }
      return Scene.prototype.updateEmbeddedDocuments.call(scene, type, ups, options);
    });
    return scene;
  };
  /** KIT-GAP: canvas.walls. Select walls on the Walls layer, as a GM's drag box would: placeables with a document. */
  env.select = (ids = []) => {
    canvas.walls = { controlled: ids.map(id => ({ id, document: canvas.scene.walls.get(id) })) };
  };
  env.area = () => canvas.scene.getFlag(MODULE, "area") ?? [];
  /** The toolbar the GM would see on the Walls layer. */
  env.wallTools = () => {
    const c = { tokens: { tools: {} }, walls: { tools: {} } };
    Hooks.callAll("getSceneControlButtons", c);
    return c.walls.tools;
  };
  /** Make walls on the canvas scene with the ids given, as Foundry does on paste (keepId), firing createWall. */
  env.addWalls = datas => canvas.scene.createEmbeddedDocuments("Wall", datas, { keepId: true });
  /** "id:move" for every wall, in creation order. */
  env.state = () => [...canvas.scene.walls].map(w => `${w.id}:${w.move}`).join(" ");
  env.mode = () => canvas.scene.getFlag(MODULE, "mode") || null;
  env.saved = () => canvas.scene.getFlag(MODULE, "saved") ?? [];
  return env;
}
