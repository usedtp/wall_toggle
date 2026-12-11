// Foundry globals for wall_toggle Node tests: the shared usedtp test kit plus scenes with walls, keybindings,
// scene controls and the self-test register. Call setup() once per test file, before importing scripts:
// the module registers its hooks on the globals that exist at import time. Call env.fresh() per test.
import { readFileSync } from "node:fs";
import { installFoundry } from "usedtp-logger/test-kit";

// The real GM helper from the pinned logger (not in the package exports), as Foundry's usedtp Logger runs it.
const gmRequest = await import(new URL("../../node_modules/usedtp-logger/scripts/gm-request.mjs", import.meta.url));
const LANG = JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url), "utf8"));

export const MODULE = "wall-movement-toggle";
export const NONE = 0, NORMAL = 20;
export const DOOR = 1;

class Collection extends Map {
  [Symbol.iterator]() { return this.values(); }
  get contents() { return [...this.values()]; }
}

/** "a.b": 1 → { a: { b: 1 } }, as Foundry passes changes to update hooks. */
function expand(changes) {
  const out = {};
  for (const [k, v] of Object.entries(changes)) foundry.utils.setProperty(out, k, v);
  return out;
}

export function setup(o = {}) {
  const env = installFoundry({
    // gm1 sorts first, so it is game.users.activeGM; gm2 is an Assistant GM in another browser.
    users: [{ id: "gm1", name: "GM", isGM: true }, { id: "gm2", name: "Assistant", isGM: true }, { id: "p1", name: "Player" }],
    ...o
  });
  gmRequest._reset();
  // scripts/diag.mjs (the logger template) asks UsedtpLogger.forModule; route it to the kit's logger stub.
  const logger = game.modules.get("usedtp-logger").api;
  globalThis.UsedtpLogger = {
    gm: { register: gmRequest.registerGMRequest, request: gmRequest.requestGM },
    forModule: (id, opt) => logger.register(id, opt)
  };
  // Real English strings, so tests compare the text players see. A missing key comes back as the key.
  game.i18n.localize = k => { const v = foundry.utils.getProperty(LANG, k); return typeof v === "string" ? v : k; };
  game.scenes.get = id => (env.scene?.id === id ? env.scene : undefined);
  CONST.WALL_MOVEMENT_TYPES = { NONE, LIMITED: 10, NORMAL };
  CONST.WALL_DOOR_TYPES = { NONE: 0, DOOR, SECRET: 2 };
  foundry.utils.hasProperty = (obj, p) => foundry.utils.getProperty(obj, p) !== undefined;
  game.keybindings = { reg: {}, register(m, k, opt) { this.reg[k] = opt; } };
  env.renders = 0;
  ui.controls = { render() { env.renders++; } };
  env.selfTests = [];
  game.modules.get("usedtp-logger").api.selfTest = { register: (m, fn, opt) => env.selfTests.push({ m, fn, opt }) };

  /** Run every hook registered under name, as Foundry does. */
  env.fire = (name, ...a) => Promise.all([...env.hooks.values()].filter(h => h.name === name).map(h => h.fn(...a)));
  /** The toolbar the GM would see (tokens layer). */
  env.tools = () => {
    const c = { tokens: { tools: {} }, walls: { tools: {} } };
    for (const h of [...env.hooks.values()]) if (h.name === "getSceneControlButtons") h.fn(c);
    return c.tokens.tools;
  };

  /**
   * A new scene on the canvas. walls: [id, move, door]. env.failWallUpdate = n makes the n-th wall update from now
   * throw. Scene and wall writes fire updateScene, updateWall and createWall hooks like Foundry.
   */
  env.fresh = (walls = []) => {
    env.setUser("gm1");
    env.failWallUpdate = 0;
    env.wallWrites = 0;
    env.sceneWrites = 0;
    const scene = env.doc({ name: "Test scene", flags: {} });
    scene.walls = new Collection();
    const add = data => {
      const w = env.doc({ door: 0, sight: 20, ...data });
      w.parent = scene;
      scene.walls.set(w.id, w);
      return w;
    };
    for (const [id, move, door = 0] of walls) add({ id, move, door });
    const update = scene.update;
    scene.update = async changes => {
      env.sceneWrites++;
      await update.call(scene, changes);
      await env.fire("updateScene", scene, expand(changes), {}, game.user.id);
      return scene;
    };
    scene.updateEmbeddedDocuments = async (type, ups, options = {}) => {
      if (type !== "Wall") throw new Error(`no ${type}`);
      env.wallWrites++;
      if (env.failWallUpdate && --env.failWallUpdate === 0) throw new Error("wall update refused");
      const done = [];
      for (const u of ups) {
        const w = scene.walls.get(u._id);
        if (!w) continue;
        const { _id, ...change } = u;
        Object.assign(w, change);
        done.push(w);
        await env.fire("updateWall", w, change, options, game.user.id);
      }
      return done;
    };
    scene.createEmbeddedDocuments = async (type, datas) => {
      const made = datas.map(add);
      for (const w of made) await env.fire("createWall", w, {}, game.user.id);
      return made;
    };
    env.scene = scene;
    globalThis.canvas = { scene, ready: true };
    return scene;
  };
  /** "id:move" for every wall, in creation order. */
  env.state = () => [...env.scene.walls].map(w => `${w.id}:${w.move}`).join(" ");
  env.mode = () => env.scene.getFlag(MODULE, "mode") || null;
  env.saved = () => env.scene.getFlag(MODULE, "saved") ?? [];
  return env;
}
