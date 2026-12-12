// Toggle walls in one area: the walls the GM selected stop blocking, doors too, apart from the scene mode (feature #16).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setup, MODULE, NONE, NORMAL, DOOR } from "./helpers/env.mjs";

const env = setup();
await import("../scripts/main.mjs");
const core = await import("../scripts/core.mjs");
before(async () => {
  await env.fire("init");
  await env.fire("ready");
});

const WALLS = [["w1", NORMAL], ["w2", 10], ["d1", NORMAL, DOOR], ["n1", NONE], ["w3", NORMAL]];
const ORIG = "w1:20 w2:10 d1:20 n1:0 w3:20";
const api = () => game.modules.get(MODULE).api;
const asGM2 = async fn => { env.setUser("gm2"); try { return await fn(); } finally { env.setUser("gm1"); } };
const press = async () => { env.wallTools().wmtArea.onChange({}, true); await env.settle(); await core.flush(); };

test("the area button opens the selected walls and doors, and only them", async () => {
  env.fresh(WALLS);
  env.select(["w1", "d1", "n1"]);
  await press();
  assert.equal(env.state(), "w1:0 w2:10 d1:0 n1:0 w3:20");
  assert.deepEqual(env.area(), ["w1", "d1", "n1"]);
  assert.ok(env.notes.some(n => n.message === "3 walls in one area no longer block movement."));
  assert.equal(env.wallTools().wmtArea.active, true);
});

test("pressing the area button again restores those walls exactly", async () => {
  env.fresh(WALLS);
  env.select(["w1", "w2", "d1"]);
  await press();
  env.select([]);
  env.notes.length = 0;
  await press();
  assert.equal(env.state(), ORIG);
  assert.equal(env.saved().length, 0);
  assert.deepEqual(env.area(), []);
  assert.ok(env.notes.some(n => n.message === "The walls in the area block movement again."));
});

test("with no wall selected the button says how to select, and changes nothing", async () => {
  env.fresh(WALLS);
  env.select([]);
  env.notes.length = 0;
  await press();
  assert.equal(env.state(), ORIG);
  assert.ok(env.notes.some(n => /drag a box around them on the Walls layer/.test(n.message)));
});

test("the area button is on the Walls toolbar only", () => {
  env.fresh(WALLS);
  assert.ok(env.wallTools().wmtArea);
  assert.equal(env.tools().wmtArea, undefined);
});

test("a scene mode turned off keeps the area open, and the area off keeps the mode", async () => {
  env.fresh(WALLS);
  await api().setArea(["d1"]);
  await api().setMode("walls");
  assert.equal(env.state(), "w1:0 w2:0 d1:0 n1:0 w3:0");
  await api().setMode(null);
  assert.equal(env.state(), "w1:20 w2:10 d1:0 n1:0 w3:20");
  await api().setMode("walls");
  await api().setArea(null);
  assert.equal(env.state(), "w1:0 w2:0 d1:20 n1:0 w3:0");
  await api().setMode(null);
  assert.equal(env.state(), ORIG);
});

test("a wall in both the area and the mode keeps its first original", async () => {
  env.fresh(WALLS);
  await api().setMode("all");
  await api().setArea(["w2"]);
  await api().setMode(null);
  assert.equal(env.state(), "w1:20 w2:0 d1:20 n1:0 w3:20");
  assert.deepEqual(env.saved(), [["w2", 10]]);
  await api().setArea(null);
  assert.equal(env.state(), ORIG);
});

test("an area write changes the area flag, not the mode flag", async () => {
  env.fresh(WALLS);
  await api().setArea(["w1"]);
  const sceneUpdates = env.updates.filter(u => u.name === "Scene");
  const last = sceneUpdates.at(-1).changes;
  assert.equal(foundry.utils.hasProperty(last, `flags.${MODULE}.mode`), false);
  assert.deepEqual(foundry.utils.getProperty(last, `flags.${MODULE}.area`), ["w1"]);
});

test("unknown wall ids are dropped", async () => {
  env.fresh(WALLS);
  await api().setArea(["w1", "nope", 7]);
  assert.deepEqual(env.area(), ["w1"]);
});

test("a failed wall write puts the area back", async () => {
  env.fresh(WALLS);
  await api().setArea(["w1"]);
  env.failWallUpdate = 1;
  await api().setArea(["w3"]);
  assert.deepEqual(env.area(), ["w1"]);
  assert.equal(env.state(), "w1:0 w2:10 d1:20 n1:0 w3:20");
  await api().setArea(null);
  assert.equal(env.state(), ORIG);
});

test("a wall in the area edited to block becomes its new original and stays open", async () => {
  env.fresh(WALLS);
  await api().setArea(["n1"]);
  await canvas.scene.updateEmbeddedDocuments("Wall", [{ _id: "n1", move: NORMAL }]);
  await env.settle();
  await core.flush();
  assert.equal(canvas.scene.walls.get("n1").move, NONE);
  await api().setArea(null);
  assert.equal(canvas.scene.walls.get("n1").move, NORMAL);
});

test("an area alone does not stop dnd5e tokens blocking", async () => {
  env.fresh(WALLS);
  await api().setArea(["w1"]);
  const found = new Set(["creature"]);
  Hooks.callAll("dnd5e.determineOccupiedGridSpaceBlocking", {}, { document: { parent: canvas.scene } }, {}, found);
  assert.equal(found.size, 1);
});

test("the Assistant GM's area is made by the active GM", async () => {
  env.fresh(WALLS);
  await asGM2(() => api().setArea(["w1"]));
  assert.deepEqual(env.area(), ["w1"]);
  assert.equal(env.state(), "w1:0 w2:10 d1:20 n1:0 w3:20");
});

test("the area request refuses players, unknown walls and extra keys", async () => {
  const scene = env.fresh(WALLS);
  const send = (data, from) => env.query(`${MODULE}.setArea`, data, "gm1", from);
  for (const [data, from] of [
    [{ sceneId: scene.id, ids: ["w1"] }, "p1"],
    [{ sceneId: scene.id, ids: ["nope"] }, "gm2"],
    [{ sceneId: scene.id, ids: "w1" }, "gm2"],
    [{ sceneId: scene.id, ids: ["w1"], from: "gm1" }, "gm2"],
    [{ sceneId: "nope", ids: [] }, "gm2"]
  ]) {
    const r = await send(data, from);
    assert.equal(r.ok, false, JSON.stringify(data));
  }
  assert.equal((await send({ sceneId: scene.id, ids: ["w1"] }, "gm2")).ok, true);
  await core.flush();
  assert.deepEqual(env.area(), ["w1"]);
  await api().setArea(null);
  assert.deepEqual(env.area(), []);
  assert.equal(env.state(), ORIG);
});

test("combat start restores the area too", async () => {
  const scene = env.fresh(WALLS);
  await api().setArea(["w1", "d1"]);
  const combat = await getDocumentClass("Combat").create({ scene: scene.id, round: 0 });
  await combat.update({ round: 1, turn: 0 });
  await env.settle();
  await core.flush();
  assert.equal(env.state(), ORIG);
  assert.deepEqual(env.area(), []);
});

test("activating another scene restores an area left open", async () => {
  const old = env.fresh(WALLS);
  await api().setArea(["w1"]);
  const next = env.scene({ name: "Next" });
  await next.update({ active: true });
  await env.settle();
  await core.flush();
  assert.deepEqual(old.getFlag(MODULE, "area"), []);
  assert.equal(env.state(), ORIG);
  await next.update({ active: false });
});

test("the report includes the number of walls in the area", async () => {
  env.fresh(WALLS);
  await api().setArea(["w1", "w3"]);
  assert.equal(api().reportContext().area, 2);
});

test("when the active GM's area change fails, the Assistant GM is warned and it is logged", async () => {
  env.fresh(WALLS);
  env.notes.length = env.logged.length = 0;
  env.failWallUpdate = 1;
  await asGM2(() => api().setArea(["w1"]));
  assert.deepEqual(env.area(), []);
  assert.equal(env.state(), ORIG);
  assert.ok(env.notes.some(n => n.type === "warning" && n.message === game.i18n.localize("WMT.noGM")));
  assert.ok(env.logged.some(e => e.level === "warn" && e.msg === "area not done by the active GM"));
});

test("a player's call to setArea changes nothing", async () => {
  env.fresh(WALLS);
  env.setUser("p1");
  try { await api().setArea(["w1"]); } finally { env.setUser("gm1"); }
  assert.equal(env.state(), ORIG);
});
