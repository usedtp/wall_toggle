/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * On a hidden scene with a plain wall, a door, a wall that already lets movement through and a sight-only setting:
 * walls mode, switch to walls-and-doors mode, exact restore, collision, a wall drawn while a mode is on, and on
 * dnd5e a real path between two creatures (dnd5e must still call its blocking hook, and the mode must clear it). The
 * dnd5e part is not run when dnd5e's Movement Automation setting is not Full, because creatures never block then.
 * "area" opens one selected door apart from the mode. "restore" starts a combat with no combatants on the sandbox scene and checks the walls restore on their own.
 * Features "walls", "all" and "dnd5e" each start and end with the mode off, so `only` and `resume` can run one.
 * The suite drives the core.mjs next to it: the installed one normally, the branch one in a logger dry run. The wall
 * and dnd5e hooks stay the installed module's in a dry run (main.mjs is not loaded twice).
 */

/**
 * Ask Foundry for the straight path from the mover's square through the occupant's square, counting dnd5e's calls
 * of its blocking hook and how many blockers were left after every listener ran (this listener is added last).
 */
async function probePath(mover, occupant) {
  const token = mover.object;
  if (typeof token?.constrainMovementPath !== "function") return { missing: "Token#constrainMovementPath" };
  const target = occupant._source.x + mover.parent.grid.size;
  const g = mover.parent.grid.size;
  const point = x => ({ x, y: mover._source.y, elevation: 0, width: mover.width, height: mover.height, shape: mover.shape, action: "walk", snapped: true, explicit: true, checkpoint: true });
  const seen = { fired: 0, blockers: 0 };
  const id = Hooks.on("dnd5e.determineOccupiedGridSpaceBlocking", (space, tok, options, found) => {
    seen.fired++;
    seen.blockers += found?.size ?? 0;
  });
  try {
    const [path, constrained] = token.constrainMovementPath([point(mover._source.x), point(occupant._source.x + g)], {});
    const end = path?.at(-1)?.x;
    return { ...seen, constrained: !!constrained, end, reached: end === target };
  } finally {
    Hooks.off("dnd5e.determineOccupiedGridSpaceBlocking", id);
  }
}

/**
 * dnd5e only checks creatures in a path when its world setting "Movement Automation" is Full. With "No Blocking" or
 * "None", creatures never block, so the mode has nothing to change and the dnd5e part is not run. Returns why, or null.
 */
export function creatureBlockingOff() {
  let auto;
  try { auto = game.settings.get("dnd5e", "movementAutomation"); } catch { return null; }
  if (!auto || auto === "full") return null;
  return `dnd5e's Movement Automation setting is "${auto}", so creatures never block movement in this world and the mode has nothing to change. Set it to Full to run this part.`;
}

/** What to look at when dnd5e did not check the creature: versions, the setting, and whether another module replaced the path check. */
function pathDiagnosis(token) {
  let auto;
  try { auto = game.settings.get("dnd5e", "movementAutomation"); } catch { auto = "not registered"; }
  const own = globalThis.dnd5e?.canvas?.Token5e?.prototype?.constrainMovementPath;
  const mine = token?.constrainMovementPath;
  const who = !own ? "dnd5e.canvas.Token5e not found" : mine === own ? "dnd5e's own" : "replaced by another module";
  return `dnd5e ${game.system.version}, Movement Automation "${auto}", token class ${token?.constructor?.name}, path check ${who}`;
}

import { MODULE_ID as MODULE } from "./id.mjs";
import * as core from "./core.mjs";

/** For usedtp Logger's dry run of a branch: the suite bound to this copy's core.mjs. */
export function dryRunSetup() {
  return { suite, title: "Wall Movement Toggle" };
}

export async function suite(t) {
  const api = core;
  const scene = await t.scene({ width: 1000, height: 1000, grid: { size: 100 } });
  await t.waitFor(() => canvas.scene?.id === scene.id && canvas.ready, { timeout: 15000, message: "sandbox scene on the canvas" });

  const { NONE, NORMAL } = CONST.WALL_MOVEMENT_TYPES;
  const S = CONST.WALL_SENSE_TYPES.NORMAL;
  const DOOR = CONST.WALL_DOOR_TYPES.DOOR;
  const madeWalls = await scene.createEmbeddedDocuments("Wall", [
    { c: [500, 100, 500, 450], move: NORMAL, sight: S, light: S, sound: S },
    { c: [500, 450, 500, 550], move: NORMAL, sight: S, light: S, sound: S, door: DOOR, ds: CONST.WALL_DOOR_STATES.CLOSED },
    { c: [100, 800, 400, 800], move: NONE, sight: S, light: S, sound: S }
  ]);
  const wallByC = c => madeWalls.find(w => w.c.join() === c.join());
  const wall = wallByC([500, 100, 500, 450]), door = wallByC([500, 450, 500, 550]), open = wallByC([100, 800, 400, 800]);
  if (!wall || !door || !open) throw new Error("a wall was not made");
  const moves = () => [wall, door, open].map(w => scene.walls.get(w.id).move);
  const sights = () => [wall, door, open].map(w => scene.walls.get(w.id).sight);
  const before = { moves: moves(), sights: sights() };
  const blocked = (a, b) => {
    const backend = CONFIG.Canvas.polygonBackends.move;
    return !!backend.testCollision(a, b, { type: "move", mode: "any" });
  };
  // dnd5e: a friendly mover and a hostile occupant side by side on row 9, clear of the walls above.
  let mover = null, occupant = null;
  if (game.system.id === "dnd5e") {
    const friend = await t.actor({ name: "WMT Mover", type: "npc", prototypeToken: { disposition: CONST.TOKEN_DISPOSITIONS.FRIENDLY } });
    const foe = await t.actor({ name: "WMT Occupant", type: "npc", prototypeToken: { disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE } });
    mover = await t.token(friend, { x: 100, y: 900 });
    occupant = await t.token(foe, { x: 200, y: 900 });
  }
  const probe = async () => {
    if (!mover) t.notRun("not dnd5e");
    const off = creatureBlockingOff();
    if (off) t.notRun(off);
    const r = await probePath(mover, occupant);
    if (r.missing) t.notRun(`this Foundry has no ${r.missing}`);
    t.ok(r.fired > 0, `dnd5e checks the creature's square for blocking when a path crosses it (${pathDiagnosis(mover.object)})`);
    return r;
  };
  const left = { x: 300, y: 300 }, right = { x: 700, y: 300 };
  const leftDoor = { x: 300, y: 500 }, rightDoor = { x: 700, y: 500 };

  const off = async () => {
    await api.setMode(null);
    await t.waitFor(() => !api.getMode(scene), { message: "mode off" });
  };

  await t.feature("walls", async () => {
    await t.step("walls block movement before any toggle", async () => {
      await off();
      t.ok(blocked(left, right), "wall blocks");
      t.ok(blocked(leftDoor, rightDoor), "closed door blocks");
    });

    await t.step("walls mode: walls stop blocking, closed doors still block, sight untouched", async () => {
      await api.setMode("walls");
      await t.waitFor(() => api.getMode(scene) === "walls", { message: "mode walls" });
      t.equal(scene.walls.get(wall.id).move, NONE, "wall lets movement through");
      t.equal(scene.walls.get(door.id).move, NORMAL, "door still blocks");
      t.equal(JSON.stringify(sights()), JSON.stringify(before.sights), "sight unchanged");
      await t.waitFor(() => !blocked(left, right), { message: "no collision through the wall" });
      t.ok(blocked(leftDoor, rightDoor), "collision at the closed door");
    });

    await t.step("toggling walls mode off restores every wall exactly", async () => {
      await off();
      t.equal(JSON.stringify(moves()), JSON.stringify(before.moves), "movement restored");
      t.equal(JSON.stringify(sights()), JSON.stringify(before.sights), "sight unchanged");
      t.equal((scene.getFlag(MODULE, "saved") ?? []).length, 0, "nothing left saved");
      await t.waitFor(() => blocked(left, right) && blocked(leftDoor, rightDoor), { message: "wall and door block again" });
    });
  });

  await t.feature("all", async () => {
    let drawn = null;
    await t.step("switching from walls to walls and doors frees the door too", async () => {
      await off();
      await api.setMode("walls");
      await t.waitFor(() => api.getMode(scene) === "walls", { message: "mode walls" });
      await api.setMode("all");
      await t.waitFor(() => api.getMode(scene) === "all", { message: "mode all" });
      t.equal(scene.walls.get(wall.id).move, NONE, "wall lets movement through");
      t.equal(scene.walls.get(door.id).move, NONE, "door lets movement through");
      await t.waitFor(() => !blocked(leftDoor, rightDoor), { message: "no collision through the door" });
    });

    await t.step("a wall drawn while a mode is on lets movement through", async () => {
      [drawn] = await scene.createEmbeddedDocuments("Wall", [{ c: [600, 600, 900, 600], move: NORMAL, sight: S, light: S, sound: S }]);
      await t.waitFor(() => scene.walls.get(drawn.id)?.move === NONE, { message: "new wall opened by the mode" });
      t.ok((scene.getFlag(MODULE, "saved") ?? []).some(([id, move]) => id === drawn.id && move === NORMAL), "new wall's original saved");
    });

    await t.step("toggling off restores every wall exactly", async () => {
      await off();
      t.equal(JSON.stringify(moves()), JSON.stringify(before.moves), "movement restored");
      t.equal(JSON.stringify(sights()), JSON.stringify(before.sights), "sight unchanged");
      t.equal((scene.getFlag(MODULE, "saved") ?? []).length, 0, "nothing left saved");
      await t.waitFor(() => blocked(left, right) && blocked(leftDoor, rightDoor), { message: "wall and door block again" });
      if (drawn) t.equal(scene.walls.get(drawn.id).move, NORMAL, "wall drawn during the mode blocks again");
    });
  });

  await t.feature("area", async () => {
    await t.step("area: the selected door stops blocking, the wall outside the area still blocks", async () => {
      await off();
      await api.setArea([door.id]);
      await t.waitFor(() => api.getArea(scene).has(door.id), { message: "area set" });
      t.equal(scene.walls.get(door.id).move, NONE, "door in the area lets movement through");
      t.equal(scene.walls.get(wall.id).move, NORMAL, "wall outside the area still blocks");
      await t.waitFor(() => !blocked(leftDoor, rightDoor), { message: "no collision through the door" });
      t.ok(blocked(left, right), "collision at the wall outside the area");
    });

    await t.step("area: the scene mode on and off leaves the area open", async () => {
      await api.setMode("walls");
      await t.waitFor(() => api.getMode(scene) === "walls", { message: "mode walls" });
      t.equal(scene.walls.get(wall.id).move, NONE, "wall opened by the mode");
      await off();
      t.equal(scene.walls.get(wall.id).move, NORMAL, "wall blocks again");
      t.equal(scene.walls.get(door.id).move, NONE, "door in the area still open");
    });

    await t.step("area: toggling the area off restores every wall exactly", async () => {
      await api.setArea(null);
      await t.waitFor(() => api.getArea(scene).size === 0, { message: "area cleared" });
      t.equal(JSON.stringify(moves()), JSON.stringify(before.moves), "movement restored");
      t.equal((scene.getFlag(MODULE, "saved") ?? []).length, 0, "nothing left saved");
      await t.waitFor(() => blocked(left, right) && blocked(leftDoor, rightDoor), { message: "wall and door block again" });
    });
  });

  await t.feature("restore", async () => {
    await t.step("walls restore on their own when combat starts on the scene", async () => {
      if (!game.settings.get(MODULE, core.RESTORE_SETTING.combat)) t.notRun("the world setting \"Restore walls when combat starts\" is off");
      await off();
      await api.setMode("all");
      await t.waitFor(() => api.getMode(scene) === "all", { message: "mode all" });
      const combat = await getDocumentClass("Combat").create({ scene: scene.id });
      try {
        await combat.startCombat();
        // Foundry v14 may take an empty combat straight past round 1 (WT-13): started is all that matters here.
        t.ok((combat.round ?? 0) >= 1, `combat started (round ${combat.round})`);
        await t.waitFor(() => !api.getMode(scene), { message: "walls restored when combat started" });
        await core.flush();
        t.equal(JSON.stringify(moves()), JSON.stringify(before.moves), "movement restored");
        t.equal((scene.getFlag(MODULE, "saved") ?? []).length, 0, "nothing left saved");
      } finally {
        await combat.delete();
      }
    });
  });

  await t.feature("dnd5e", async () => {
    await t.step("dnd5e: a hostile creature blocks the path with no mode on", async () => {
      await off();
      const r = await probe();
      t.ok(r.blockers > 0, "dnd5e finds the hostile creature as a blocker");
      t.ok(r.constrained && !r.reached, "the path stops before the creature");
    });

    await t.step("dnd5e: the creature does not block the path while a mode is on", async () => {
      await api.setMode("walls");
      await t.waitFor(() => api.getMode(scene) === "walls", { message: "mode walls" });
      const r = await probe();
      t.equal(r.blockers, 0, "no blocking creature left while the mode is on");
      t.ok(!r.constrained && r.reached, "the path goes through the creature's square to the end");
    });

    await t.step("dnd5e: the creature blocks the path again after the mode is off", async () => {
      await off();
      const r = await probe();
      t.ok(r.blockers > 0, "dnd5e finds the hostile creature as a blocker");
      t.ok(r.constrained && !r.reached, "the path stops before the creature");
    });
  });
}
