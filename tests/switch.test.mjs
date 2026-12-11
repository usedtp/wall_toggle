// The mode switch: one GM at a time, nothing lost on failure, walls drawn or edited during a mode (WT-3, WT-8, WT-9).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setup, MODULE, NONE, NORMAL, DOOR } from "./helpers/env.mjs";

const env = setup();
await import("../scripts/main.mjs");
const _test = await import("../scripts/core.mjs");
before(async () => {
  await env.fire("init");
  await env.fire("ready");
});

const WALLS = [["w1", NORMAL], ["w2", 10], ["d1", NORMAL, DOOR], ["n1", NONE]];
const ORIG = "w1:20 w2:10 d1:20 n1:0";
const api = () => game.modules.get(MODULE).api;
/** Run fn as the Assistant GM (gm2), whose browser is not the active GM. */
const asGM2 = async fn => { env.setUser("gm2"); try { return await fn(); } finally { env.setUser("gm1"); } };

test("a failed wall write puts back the mode and the saved list", async () => {
  env.fresh(WALLS);
  await api().setMode("walls");
  const saved = JSON.stringify(env.saved());
  env.failWallUpdate = 1;
  await api().setMode("all");
  assert.equal(env.mode(), "walls");
  assert.equal(JSON.stringify(env.saved()), saved);
  assert.equal(env.state(), "w1:0 w2:0 d1:20 n1:0");
  await api().setMode(null);
  assert.equal(env.state(), ORIG);
});

test("a failed first switch leaves the scene off and exactly as it was", async () => {
  env.fresh(WALLS);
  env.failWallUpdate = 1;
  await api().setMode("all");
  assert.equal(env.mode(), null);
  assert.equal(env.saved().length, 0);
  assert.equal(env.state(), ORIG);
});

test("a switch writes the scene once and the walls once", async () => {
  env.fresh(WALLS);
  await api().setMode("walls");
  env.sceneWrites = env.wallWrites = 0;
  await api().setMode("all");
  assert.equal(env.sceneWrites, 1);
  assert.equal(env.wallWrites, 1);
});

test("all to walls puts doors back and keeps every wall's first original", async () => {
  env.fresh(WALLS);
  await api().setMode("all");
  await api().setMode("walls");
  assert.equal(env.state(), "w1:0 w2:0 d1:20 n1:0");
  assert.deepEqual(new Map(env.saved()), new Map([["w1", NORMAL], ["w2", 10]]));
  await api().setMode(null);
  assert.equal(env.state(), ORIG);
});

test("the Assistant GM's toggle is made by the active GM", async () => {
  env.fresh(WALLS);
  const users = [];
  const send = env.query;
  env.query = async (name, data, toId, fromId, opts) => { users.push([toId, fromId]); return send(name, data, toId, fromId, opts); };
  try {
    await asGM2(() => api().setMode("all"));
  } finally { env.query = send; }
  assert.deepEqual(users, [["gm1", "gm2"]]);
  assert.equal(env.mode(), "all");
  assert.equal(env.state(), "w1:0 w2:0 d1:0 n1:0");
});

test("two GMs toggling at once lose no original", async () => {
  env.fresh(WALLS);
  await Promise.all([api().setMode("all"), asGM2(() => api().setMode("walls"))]);
  await _test.flush();
  assert.ok(["all", "walls"].includes(env.mode()));
  await api().setMode(null);
  assert.equal(env.state(), ORIG);
  assert.equal(env.saved().length, 0);
});

test("a player cannot reach the active GM's toggle", async () => {
  env.fresh(WALLS);
  const r = await env.query(`${MODULE}.setMode`, { sceneId: canvas.scene.id, target: "all" }, "gm1", "p1");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "invalid");
  assert.equal(env.state(), ORIG);
});

test("a request with a bad mode or extra keys is refused", async () => {
  env.fresh(WALLS);
  for (const data of [{ sceneId: canvas.scene.id, target: "doors" }, { sceneId: canvas.scene.id, target: "all", saved: [] }, { sceneId: "nope", target: "all" }]) {
    const r = await env.query(`${MODULE}.setMode`, data, "gm1", "gm2");
    assert.equal(r.ok, false);
  }
  assert.equal(env.state(), ORIG);
});

test("with the GM away, the Assistant GM is the active GM and toggles itself", async () => {
  env.fresh(WALLS);
  const gm1 = game.users.get("gm1");
  gm1.active = false;
  env.notes.length = 0;
  try {
    await asGM2(() => api().setMode("all"));
  } finally { gm1.active = true; }
  // gm2 is now the only GM and the active one, so it made the change itself.
  assert.equal(env.mode(), "all");
});

test("an ignored toggle still redraws the buttons", async () => {
  env.fresh(WALLS);
  const scene = globalThis.canvas.scene;
  globalThis.canvas.scene = null;
  const renders = env.renders;
  await api().setMode("all");
  assert.equal(env.renders, renders + 1);
  globalThis.canvas.scene = scene;
  await api().setMode("all");
  const again = env.renders;
  await api().setMode("all"); // already on
  assert.equal(env.renders, again + 1);
});

test("a wall drawn during a mode stops blocking and is restored at off", async () => {
  env.fresh(WALLS);
  await api().setMode("walls");
  const [wall] = await env.addWalls([{ _id: "w3", move: NORMAL, door: 0 }]);
  const [door] = await env.addWalls([{ _id: "d2", move: NORMAL, door: DOOR }]);
  await _test.flush();
  assert.equal(wall.move, NONE);
  assert.equal(door.move, NORMAL, "walls mode leaves a new door alone");
  await api().setMode(null);
  assert.equal(env.state(), `${ORIG} w3:20 d2:20`);
});

test("editing a saved wall during a mode becomes its new original", async () => {
  env.fresh(WALLS);
  await api().setMode("all");
  await canvas.scene.updateEmbeddedDocuments("Wall", [{ _id: "w1", move: 10 }]);
  await _test.flush();
  assert.equal(canvas.scene.walls.get("w1").move, NONE);
  await api().setMode(null);
  assert.equal(env.state(), "w1:10 w2:10 d1:20 n1:0");
});

test("a wall that let movement through, made blocking during a mode, is opened and restored as blocking", async () => {
  env.fresh(WALLS);
  await api().setMode("all");
  await canvas.scene.updateEmbeddedDocuments("Wall", [{ _id: "n1", move: NORMAL }]);
  await _test.flush();
  assert.equal(canvas.scene.walls.get("n1").move, NONE);
  await api().setMode(null);
  assert.equal(env.state(), "w1:20 w2:10 d1:20 n1:20");
});

test("the wall hooks act only on the active GM's browser", async () => {
  env.fresh(WALLS);
  await api().setMode("all");
  env.setUser("gm2");
  await env.addWalls([{ _id: "w3", move: NORMAL }]);
  env.setUser("gm1");
  await _test.flush();
  assert.equal(canvas.scene.walls.get("w3").move, NORMAL);
});

test("planMode reads only: it writes nothing", () => {
  env.fresh(WALLS);
  env.sceneWrites = env.wallWrites = 0;
  const plan = _test.planMode(canvas.scene, "all");
  assert.deepEqual(plan.saved, [["w1", NORMAL], ["w2", 10], ["d1", NORMAL]]);
  assert.equal(plan.walls.length, 3);
  assert.equal(env.sceneWrites + env.wallWrites, 0);
});

test("every string the module shows is in lang/en.json", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../scripts/main.mjs", import.meta.url), "utf8");
  const keys = [...src.matchAll(/L\("([\w.]+)"\)|`WMT\.key\.\$\{mode\}\.(name|hint)`/g)];
  for (const [, key] of keys) if (key) assert.notEqual(game.i18n.localize(`WMT.${key}`), `WMT.${key}`, key);
  for (const n of ["all", "walls", "off"]) assert.notEqual(game.i18n.localize(`WMT.notice.${n}`), `WMT.notice.${n}`);
  for (const m of ["walls", "all"]) for (const f of ["name", "hint"]) assert.notEqual(game.i18n.localize(`WMT.key.${m}.${f}`), `WMT.key.${m}.${f}`);
});

test("when the active GM's change fails, the Assistant GM is warned and it is logged", async () => {
  env.fresh(WALLS);
  env.notes.length = env.logged.length = 0;
  env.failWallUpdate = 1;
  await asGM2(() => api().setMode("all"));
  assert.equal(env.mode(), null);
  assert.equal(env.state(), ORIG);
  assert.ok(env.notes.some(n => n.type === "warning" && n.message === game.i18n.localize("WMT.noGM")));
  assert.ok(env.logged.some(e => e.level === "warn" && e.msg === "toggle not done by the active GM"));
});

test("without usedtp Logger's GM helper, the Assistant GM's toggle is refused with a warning", async () => {
  env.fresh(WALLS);
  const logger = globalThis.UsedtpLogger; // the kit's logger api, also game.modules.get("usedtp-logger").api
  const gm = logger.gm;
  logger.gm = undefined;
  env.notes.length = env.logged.length = 0;
  try {
    await asGM2(() => api().setMode("all"));
  } finally { logger.gm = gm; }
  assert.equal(env.mode(), null);
  assert.ok(env.notes.some(n => n.type === "warning"));
  assert.equal(env.entryData(env.logged.find(e => e.msg === "toggle not done by the active GM"))?.reason, "no-helper");
});

test("an unknown mode through the api changes nothing", async () => {
  env.fresh(WALLS);
  await api().setMode("doors");
  assert.equal(env.mode(), null);
  assert.equal(env.state(), ORIG);
  assert.equal(env.sceneWrites + env.wallWrites, 0);
});
