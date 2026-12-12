// Walls restore on their own when combat starts or another scene becomes active (feature list #8).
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

const WALLS = [["w1", NORMAL], ["d1", NORMAL, DOOR], ["n1", NONE]];
const ORIG = "w1:20 d1:20 n1:0";
const api = () => game.modules.get(MODULE).api;
const Combat = () => getDocumentClass("Combat");
/** A scene with the walls above, put into mode "all". */
async function openScene() {
  const scene = env.fresh(WALLS);
  await api().setMode("all");
  assert.equal(env.state(), "w1:0 d1:0 n1:0");
  return scene;
}
async function startCombat(data, options = {}) {
  const combat = await Combat().create({ round: 0, turn: 0, ...data });
  env.notes.length = 0;
  await combat.update({ round: 1, turn: 0 }, options);
  await env.settle();
  await core.flush();
  return combat;
}
const setting = (key, v) => game.settings.set(MODULE, key, v);

test("the restore settings are world settings, on by default", () => {
  assert.equal(game.settings.get(MODULE, "restoreOnCombat"), true);
  assert.equal(game.settings.get(MODULE, "restoreOnScene"), true);
});

test("combat starting on a scene with a mode on restores every wall exactly and tells the GM", async () => {
  const scene = await openScene();
  await startCombat({ scene: scene.id });
  assert.equal(env.mode(), null);
  assert.equal(env.state(), ORIG);
  assert.equal(env.saved().length, 0);
  assert.ok(env.notes.some(n => n.message === "Combat started: walls on Test scene block movement again."));
});

test("stepping back to round 1 does not restore", async () => {
  const scene = await openScene();
  const combat = await Combat().create({ scene: scene.id, round: 2, turn: 0 });
  await combat.update({ round: 1 }, { direction: -1 });
  await env.settle();
  await core.flush();
  assert.equal(env.mode(), "all");
});

test("a later round does not restore a mode the GM turned on during combat", async () => {
  const scene = await openScene();
  const combat = await Combat().create({ scene: scene.id, round: 1, turn: 0 });
  await combat.update({ round: 2 }, { direction: 1 });
  await env.settle();
  assert.equal(env.mode(), "all");
});

test("with the combat setting off, combat start leaves the walls open", async () => {
  const scene = await openScene();
  await setting("restoreOnCombat", false);
  try { await startCombat({ scene: scene.id }); } finally { await setting("restoreOnCombat", true); }
  assert.equal(env.mode(), "all");
});

test("an unlinked combat restores the scene of its combatants' tokens", async () => {
  const scene = await openScene();
  const combat = await Combat().create({ scene: null, round: 0 });
  await combat.createEmbeddedDocuments("Combatant", [{ sceneId: scene.id, tokenId: "t1" }]);
  await combat.update({ round: 1, turn: 0 });
  await env.settle();
  await core.flush();
  assert.equal(env.mode(), null);
  assert.equal(env.state(), ORIG);
});

test("a combat with no scene and no combatants restores the active scene", async () => {
  const scene = await openScene();
  await scene.update({ active: true });
  await startCombat({ scene: null });
  assert.equal(env.mode(), null);
  await scene.update({ active: false });
});

test("only the active GM restores: another GM's browser writes nothing", async () => {
  const scene = await openScene();
  env.setUser("gm2");
  try { await startCombat({ scene: scene.id }); } finally { env.setUser("gm1"); }
  assert.equal(env.mode(), "all");
});

test("a failed restore keeps the mode and logs the error", async () => {
  const scene = await openScene();
  env.failWallUpdate = 1;
  await startCombat({ scene: scene.id });
  assert.equal(env.mode(), "all");
  assert.equal(env.state(), "w1:0 d1:0 n1:0");
  assert.ok(env.logged.some(e => e.level === "error" && /auto restore/.test(e.msg ?? e.message ?? "")));
});

test("activating another scene restores the scene left open, not the new one", async () => {
  const old = await openScene();
  const next = env.scene({ name: "Next scene" });
  await next.setFlag(MODULE, "mode", "walls");
  env.notes.length = 0;
  await next.update({ active: true });
  await env.settle();
  await core.flush();
  assert.equal(old.getFlag(MODULE, "mode") || null, null);
  assert.equal(env.state(), ORIG);
  assert.equal(next.getFlag(MODULE, "mode"), "walls");
  assert.ok(env.notes.some(n => n.message === "Another scene is active: walls on Test scene block movement again."));
  await next.update({ active: false });
});

test("with the scene setting off, activating another scene leaves the walls open", async () => {
  await openScene();
  const next = env.scene({ name: "Next scene" });
  await setting("restoreOnScene", false);
  try {
    await next.update({ active: true });
    await env.settle();
  } finally { await setting("restoreOnScene", true); }
  assert.equal(env.mode(), "all");
});

test("restoreScene does nothing on a scene with no mode", async () => {
  const scene = env.fresh(WALLS);
  assert.equal(await core.restoreScene(scene, "combat"), false);
  assert.equal(env.state(), ORIG);
});

test("a combat that goes from round 0 straight to round 2 still counts as started", async () => {
  const scene = await openScene();
  const combat = await Combat().create({ scene: scene.id, round: 0, turn: 0 });
  await combat.update({ round: 2, turn: 0 });
  await env.settle();
  await core.flush();
  assert.equal(env.mode(), null);
  assert.equal(env.state(), ORIG);
});

test("a combat started, then moved on a round at once, restores once", async () => {
  const scene = await openScene();
  const combat = await startCombat({ scene: scene.id });
  assert.equal(env.mode(), null);
  await api().setMode("walls");
  await combat.update({ round: 2 }, { direction: 1 });
  await env.settle();
  await core.flush();
  assert.equal(env.mode(), "walls");
});

test("a combat put back to round 0 and started again restores again", async () => {
  const scene = await openScene();
  const combat = await startCombat({ scene: scene.id });
  await combat.update({ round: 0 });
  await api().setMode("all");
  await combat.update({ round: 1, turn: 0 });
  await env.settle();
  await core.flush();
  assert.equal(env.mode(), null);
});
