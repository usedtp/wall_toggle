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
  assert.equal(t.steps.filter(s => s.feature === "dnd5e" && s.pass === null).length, 3);
  assert.equal(env.mode(), null);
});
