// The live self-test run on the mock, with a fake kit `t`: every step of "walls" and "all" passes, and "dnd5e" is
// not run off dnd5e. Collision is worked out from the walls' movement setting, as Foundry's move backend would.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { setup, NONE } from "./helpers/env.mjs";

const env = setup();
await import("../scripts/main.mjs");
const selftest = await import("../scripts/selftest.mjs");
before(async () => { await env.fire("init"); });

const cross = (a, b, c, d) => {
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
};

function fakeKit() {
  const steps = [];
  let feature = null;
  class NotRun extends Error {}
  const t = {
    steps,
    async scene() {
      const scene = env.fresh([]);
      scene.grid = { size: 100 };
      return scene;
    },
    async waitFor(fn, { message } = {}) {
      for (let i = 0; i < 20; i++) { if (await fn()) return; await new Promise(r => setImmediate(r)); }
      throw new Error(`timed out: ${message}`);
    },
    async feature(id, fn) { feature = id; try { await fn(); } finally { feature = null; } },
    async step(name, fn) {
      try { await fn(); steps.push({ feature, name, pass: true }); }
      catch (err) { steps.push({ feature, name, pass: err instanceof NotRun ? null : false, error: err.message }); }
    },
    ok(v, m) { if (!v) throw new Error(m); },
    equal(a, b, m) { if (a !== b) throw new Error(`${m}: ${a} !== ${b}`); },
    notRun(reason) { throw new NotRun(reason); },
    // Sandbox actors and tokens: plain data with the fields the probe reads; the token's path check is the test's.
    async actor(data) { return { ...data }; },
    async token(actor, { x, y }) {
      const doc = { actor, _source: { x, y }, width: 1, height: 1, shape: 4, parent: canvas.scene };
      doc.object = new t.TokenClass(doc);
      return doc;
    },
    skip(reason) { steps.push({ skip: reason }); }
  };
  return t;
}

test("dryRunSetup returns this copy's suite", () => {
  const s = selftest.dryRunSetup();
  assert.equal(s.suite, selftest.suite);
  assert.equal(s.title, "Wall Movement Toggle");
});

test("the self-test passes walls and all, and does not run dnd5e off dnd5e", async () => {
  game.system.id = "pf2e";
  CONST.WALL_SENSE_TYPES = { NORMAL: 20 };
  CONST.WALL_DOOR_STATES = { CLOSED: 0 };
  CONFIG.Canvas = { polygonBackends: { move: { testCollision: (a, b) =>
    [...canvas.scene.walls].some(w => w.move !== NONE && cross(a, b, { x: w.c[0], y: w.c[1] }, { x: w.c[2], y: w.c[3] })) } } };
  const t = fakeKit();
  await selftest.suite(t);
  const failed = t.steps.filter(s => s.pass === false);
  assert.deepEqual(failed, []);
  assert.equal(t.steps.filter(s => s.pass === true && s.feature === "walls").length, 3);
  assert.equal(t.steps.filter(s => s.pass === true && s.feature === "all").length, 3);
  assert.equal(t.steps.filter(s => s.pass === true && s.feature === "area").length, 3);
  assert.equal(t.steps.filter(s => s.pass === true && s.feature === "restore").length, 1);
  assert.equal(t.steps.filter(s => s.feature === "dnd5e" && s.pass === null).length, 3);
  assert.equal(env.mode(), null);
});

// A dnd5e-like path check: every square after the start is checked for a blocking creature through dnd5e's hook, and
// the path stops before the first square a creature still blocks after every listener ran.
class Token5e {
  constructor(doc) { this.document = doc; }
  constrainMovementPath(points) {
    const occupant = { name: "occupant" };
    const g = canvas.scene.grid.size, path = [points[0]];
    for (let x = points[0].x + g; x <= points.at(-1).x; x += g) {
      const found = new Set(x === points[0].x + g ? [occupant] : []);
      Hooks.callAll("dnd5e.determineOccupiedGridSpaceBlocking", {}, this, { preview: false }, found);
      if (found.size) return [path, true];
      path.push({ ...points[0], x });
    }
    return [path, false];
  }
}
class OtherToken { constrainMovementPath(points) { return [points, false]; } }

async function dnd5eRun(automation, TokenClass) {
  game.system.id = "dnd5e";
  game.system.version = "6.1.2";
  globalThis.dnd5e = { canvas: { Token5e } };
  await game.settings.set("dnd5e", "movementAutomation", automation);
  const t = fakeKit();
  t.TokenClass = TokenClass;
  await selftest.suite(t);
  return t.steps.filter(s => s.feature === "dnd5e");
}

test("restore: passes when Foundry takes the empty combat past round 1 at once (WT-13)", async () => {
  game.system.id = "pf2e";
  const Combat = getDocumentClass("Combat");
  const start = Combat.prototype.startCombat;
  Combat.prototype.startCombat = async function () { await this.update({ round: 1, turn: 0 }); await this.update({ round: 2 }); return this; };
  const t = fakeKit();
  try { await selftest.suite(t); } finally { Combat.prototype.startCombat = start; }
  const [step] = t.steps.filter(s => s.feature === "restore");
  assert.equal(step.pass, true, step.error);
  assert.equal(env.mode(), null);
});

test("restore: with the combat setting off, the step is not run and says why", async () => {
  game.system.id = "pf2e";
  await game.settings.set("wall-movement-toggle", "restoreOnCombat", false);
  const t = fakeKit();
  try { await selftest.suite(t); } finally { await game.settings.set("wall-movement-toggle", "restoreOnCombat", true); }
  const [step] = t.steps.filter(s => s.feature === "restore");
  assert.equal(step.pass, null);
  assert.match(step.error, /Restore walls when combat starts/);
  assert.equal(env.mode(), null);
});

test("dnd5e with Movement Automation off for creatures: the dnd5e part is not run, and says why", async () => {
  const steps = await dnd5eRun("noBlocking", Token5e);
  assert.equal(steps.length, 3);
  for (const s of steps) {
    assert.equal(s.pass, null);
    assert.match(s.error, /Movement Automation setting is "noBlocking"/);
  }
});

test("dnd5e with Movement Automation Full: the creature blocks, the mode lets the path through, off blocks again", async () => {
  const steps = await dnd5eRun("full", Token5e);
  assert.deepEqual(steps.map(s => [s.pass, s.error]), [[true, undefined], [true, undefined], [true, undefined]]);
  assert.equal(env.mode(), null);
});

test("dnd5e path check replaced by another module: the dnd5e part fails and names the cause", async () => {
  const steps = await dnd5eRun("full", OtherToken);
  assert.equal(steps.length, 3);
  for (const s of steps) {
    assert.equal(s.pass, false);
    assert.match(s.error, /dnd5e 6\.1\.2, Movement Automation "full", token class OtherToken, path check replaced by another module/);
  }
});
