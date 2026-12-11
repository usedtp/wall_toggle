/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * On a hidden scene with a plain wall, a door, a wall that already lets movement through and a sight-only setting:
 * walls mode, switch to walls-and-doors mode, exact restore, collision, a wall drawn while a mode is on, and on
 * dnd5e a real path between two creatures (dnd5e must still call its blocking hook, and the mode must clear it).
 */

/**
 * Ask Foundry for the straight path from the mover's square through the occupant's square, counting dnd5e's calls
 * of its blocking hook and how many blockers were left after every listener ran (this listener is added last).
 */
async function probePath(mover, occupant) {
  const token = mover.object;
  if (typeof token?.constrainMovementPath !== "function") return { missing: "Token#constrainMovementPath" };
  const g = mover.parent.grid.size;
  const point = x => ({ x, y: mover._source.y, elevation: 0, width: mover.width, height: mover.height, shape: mover.shape, action: "walk", snapped: true, explicit: true, checkpoint: true });
  const seen = { fired: 0, blockers: 0 };
  const id = Hooks.on("dnd5e.determineOccupiedGridSpaceBlocking", (space, tok, options, found) => {
    seen.fired++;
    seen.blockers += found?.size ?? 0;
  });
  try {
    const [path, constrained] = token.constrainMovementPath([point(mover._source.x), point(occupant._source.x + g)], {});
    return { ...seen, constrained: !!constrained, end: path?.at(-1)?.x };
  } finally {
    Hooks.off("dnd5e.determineOccupiedGridSpaceBlocking", id);
  }
}

import { MODULE_ID as MODULE } from "./id.mjs";

export async function suite(t) {
  const api = game.modules.get(MODULE)?.api;
  if (!api?.setMode) return t.skip("module api not found");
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
    const r = await probePath(mover, occupant);
    if (r.missing) t.notRun(`this Foundry has no ${r.missing}`);
    t.ok(r.fired > 0, "dnd5e calls dnd5e.determineOccupiedGridSpaceBlocking when a path crosses a creature");
    return r;
  };
  let drawn = null;
  const left = { x: 300, y: 300 }, right = { x: 700, y: 300 };
  const leftDoor = { x: 300, y: 500 }, rightDoor = { x: 700, y: 500 };

  await t.step("walls block movement before any toggle", async () => {
    t.ok(blocked(left, right), "wall blocks");
    t.ok(blocked(leftDoor, rightDoor), "closed door blocks");
  });

  await t.step("dnd5e: a hostile creature blocks the path before any toggle", async () => {
    const before = await probe();
    t.ok(before.blockers > 0, "dnd5e finds the hostile creature as a blocker");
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

  await t.step("switching to walls and doors frees the door too", async () => {
    await api.setMode("all");
    await t.waitFor(() => api.getMode(scene) === "all", { message: "mode all" });
    t.equal(scene.walls.get(door.id).move, NONE, "door lets movement through");
    await t.waitFor(() => !blocked(leftDoor, rightDoor), { message: "no collision through the door" });
  });

  await t.step("a wall drawn while a mode is on lets movement through", async () => {
    [drawn] = await scene.createEmbeddedDocuments("Wall", [{ c: [600, 600, 900, 600], move: NORMAL, sight: S, light: S, sound: S }]);
    await t.waitFor(() => scene.walls.get(drawn.id)?.move === NONE, { message: "new wall opened by the mode" });
    t.ok((scene.getFlag(MODULE, "saved") ?? []).some(([id, move]) => id === drawn.id && move === NORMAL), "new wall's original saved");
  });

  await t.step("dnd5e: the creature does not block the path while a mode is on", async () => {
    const on = await probe();
    t.equal(on.blockers, 0, "no blocking creature left while the mode is on");
    t.ok(!on.constrained, "path through the creature's square is not cut short");
  });

  await t.step("toggling off restores every wall exactly", async () => {
    await api.setMode(null);
    await t.waitFor(() => !api.getMode(scene), { message: "mode cleared" });
    t.equal(JSON.stringify(moves()), JSON.stringify(before.moves), "movement restored");
    t.equal(JSON.stringify(sights()), JSON.stringify(before.sights), "sight unchanged");
    t.equal((scene.getFlag(MODULE, "saved") ?? []).length, 0, "nothing left saved");
    await t.waitFor(() => blocked(left, right) && blocked(leftDoor, rightDoor), { message: "wall and door block again" });
    t.equal(scene.walls.get(drawn.id).move, NORMAL, "wall drawn during the mode blocks again");
  });

  await t.step("dnd5e: the creature blocks the path again", async () => {
    const off = await probe();
    t.ok(off.blockers > 0, "dnd5e finds the hostile creature as a blocker");
  });
}
