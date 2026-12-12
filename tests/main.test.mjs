import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setup, MODULE, NONE, NORMAL, DOOR } from "./helpers/env.mjs";

const env = setup();
await import("../scripts/main.mjs");
before(() => env.fire("init"));

const WALLS = [["w1", NORMAL], ["w2", NORMAL], ["d1", NORMAL, DOOR], ["d2", NORMAL, 2], ["n1", NONE]];
const ORIG = "w1:20 w2:20 d1:20 d2:20 n1:0";
const api = () => game.modules.get(MODULE).api;

test("ready exposes the api and registers the self-test", async () => {
  await env.fire("ready");
  assert.equal(env.selfTests[0]?.moduleId, MODULE);
  assert.equal(typeof env.selfTests[0].fn, "function");
  assert.equal(typeof api().setMode, "function");
  assert.equal(typeof api().getMode, "function");
});

test("walls mode: walls stop blocking, doors still block, button lit", async () => {
  env.fresh(WALLS);
  game.keybindings.actions.get(`${MODULE}.toggleWalls`).onDown();
  await env.settle(); // the hotkey does not await its toggle
  assert.equal(env.state(), "w1:0 w2:0 d1:20 d2:20 n1:0");
  const t = env.tools();
  assert.ok(t.wmtWalls.active && !t.wmtAll.active);
});

test("a repeated onChange for the mode already on does nothing", async () => {
  env.fresh(WALLS);
  await env.tools().wmtWalls.onChange(null, true);
  const writes = env.wallWrites;
  await env.tools().wmtWalls.onChange(null, true);
  assert.equal(env.wallWrites, writes);
  assert.equal(env.state(), "w1:0 w2:0 d1:20 d2:20 n1:0");
});

test("switching walls to all frees doors, and restore is exact", async () => {
  env.fresh(WALLS);
  await env.tools().wmtWalls.onChange(null, true);
  await env.tools().wmtAll.onChange(null, true);
  assert.equal(env.state(), "w1:0 w2:0 d1:0 d2:0 n1:0");
  await env.tools().wmtWalls.onChange(null, false); // untoggling the other button does nothing
  assert.equal(env.mode(), "all");
  await env.tools().wmtAll.onChange(null, false);
  assert.equal(env.state(), ORIG);
  assert.equal(env.saved().length, 0);
});

test("a wall deleted while a mode is on is skipped on restore", async () => {
  env.fresh(WALLS);
  await api().setMode("all");
  canvas.scene.walls.delete("w2");
  await api().setMode(null);
  assert.equal(env.state(), "w1:20 d1:20 d2:20 n1:0");
});

test("players see no buttons and cannot toggle through the api", async () => {
  env.fresh(WALLS);
  env.setUser("p1");
  assert.equal(Object.keys(env.tools()).length, 0);
  await api().setMode("all");
  assert.equal(env.state(), ORIG);
  assert.equal(env.mode(), null);
});

test("dnd5e: tokens stop blocking only while a mode is on", async () => {
  env.fresh(WALLS);
  const blockers = () => {
    const found = new Set(["x"]);
    Hooks.callAll("dnd5e.determineOccupiedGridSpaceBlocking", {}, { document: { parent: canvas.scene } }, {}, found);
    return found.size;
  };
  assert.equal(blockers(), 1);
  await api().setMode("walls");
  assert.equal(blockers(), 0);
  await api().setMode(null);
  assert.equal(blockers(), 1);
});

test("a hotkey press on the lit mode restores the walls", async () => {
  env.fresh(WALLS);
  game.keybindings.actions.get(`${MODULE}.toggleAll`).onDown();
  await env.settle(); // the hotkey does not await its toggle
  game.keybindings.actions.get(`${MODULE}.toggleAll`).onDown();
  await env.settle(); // the hotkey does not await its toggle
  assert.equal(env.state(), ORIG);
});

test("players get a notice when the mode changes", async () => {
  env.fresh(WALLS);
  env.notes.length = 0;
  await api().setMode("all");
  assert.ok(env.notes.some(n => /no longer block/.test(n.message)));
});

test("a failed toggle goes to usedtp Logger", async () => {
  env.fresh(WALLS);
  env.logged.length = 0;
  env.failWallUpdate = 1;
  await api().setMode("walls");
  assert.ok(env.logged.some(e => e.level === "error" && e.msg === "toggle"));
  assert.ok(env.notes.some(n => n.type === "error"));
});

test("report menu: GM only, attached once, opens reports with scene context", async () => {
  env.fresh(WALLS);
  const menus = [];
  globalThis.HTMLElement = class { constructor() { this.dataset = {}; } };
  foundry.applications.ux = { ContextMenu: { implementation: class { constructor(root, sel, items) { menus.push({ sel, items }); } } } };
  const root = new HTMLElement();
  env.setUser("p1");
  await env.fire("renderSceneControls", {}, root);
  assert.equal(menus.length, 0);
  env.setUser("gm1");
  await env.fire("renderSceneControls", {}, root);
  await env.fire("renderSceneControls", {}, root);
  assert.equal(menus.length, 1);
  assert.ok(menus[0].sel.includes("wmtWalls") && menus[0].sel.includes("wmtAll"));
  assert.equal(menus[0].items.map(i => i.label).join("|"), "Report error|Report unclear");
  env.logged.length = 0;
  await menus[0].items[1].onClick();
  await menus[0].items[0].onClick();
  const reports = env.logged.filter(e => e.level === "report");
  assert.equal(reports[0]?.msg, "unclear");
  assert.equal(reports[0].data.scene, canvas.scene.id);
  assert.equal(reports[0].data.walls, 5);
  assert.equal(reports[1]?.msg, "error");
});

test("without usedtp Logger a report says it was not saved (WT-10)", async () => {
  const { log } = await import("../scripts/diag.mjs");
  const keep = globalThis.UsedtpLogger;
  globalThis.UsedtpLogger = undefined;
  try {
    assert.equal(await log().report("error", {}), "not-saved");
  } finally { globalThis.UsedtpLogger = keep; }
});

test("a mode change on a scene not on the canvas shows no notice", async () => {
  env.fresh(WALLS);
  const other = env.scene({ name: "Other scene", view: false });
  env.notes.length = 0;
  await other.update({ [`flags.${MODULE}.mode`]: "all" });
  await env.settle();
  assert.equal(env.notes.length, 0);
});

test("the canvas becoming ready redraws the buttons for a GM only", async () => {
  env.fresh(WALLS);
  const before = env.renders;
  await env.fire("canvasReady");
  assert.equal(env.renders, before + 1);
  env.setUser("p1");
  await env.fire("canvasReady");
  assert.equal(env.renders, before + 1);
});

test("a wall update the module marks as its own is not synced again", async () => {
  env.fresh(WALLS);
  await api().setMode("all");
  await canvas.scene.updateEmbeddedDocuments("Wall", [{ _id: "w1", move: 10 }], { [MODULE]: true });
  await env.settle();
  assert.equal(canvas.scene.walls.get("w1").move, 10);
  assert.deepEqual(new Map(env.saved()).get("w1"), NORMAL);
});
