// Foundry globals for wall_toggle Node tests: the shared usedtp test kit v2 (installWorld) plus what the kit does not
// model yet and the real English strings. Call setup() once per test
// file, before importing scripts: the module registers its hooks on the globals that exist at import time.
// Call env.fresh() per test for a new scene on the canvas.
import { readFileSync } from "node:fs";
import { installWorld, Scene } from "usedtp-logger/test-kit";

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
  // Wall constants and defaults, Combat#startCombat, game.keybindings and ui.controls are the kit's.
  Object.defineProperty(env, "renders", { get: () => ui.controls.renders }); // scene control redraws

  /** A logger entry's data (warn, info and debug take (msg, data), as the real Logger). */
  env.entryData = e => e?.data;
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
  /** Select walls on the Walls layer, as a GM's drag box would. */
  env.select = (ids = []) => {
    canvas.walls.releaseAll();
    for (const id of ids) canvas.walls.get(id)?.control({ releaseOthers: false });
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
