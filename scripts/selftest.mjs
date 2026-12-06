/*
 * Live self-test, run by usedtp Logger in the GM's browser once per module version.
 * On a hidden scene with a plain wall, a door, a wall that already lets movement through and a sight-only setting:
 * walls mode, switch to walls-and-doors mode, exact restore, collision, and the dnd5e token blocking hook.
 */

const MODULE = "wall-movement-toggle";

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
  const left = { x: 300, y: 300 }, right = { x: 700, y: 300 };
  const leftDoor = { x: 300, y: 500 }, rightDoor = { x: 700, y: 500 };

  await t.step("walls block movement before any toggle", async () => {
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

  await t.step("switching to walls and doors frees the door too", async () => {
    await api.setMode("all");
    await t.waitFor(() => api.getMode(scene) === "all", { message: "mode all" });
    t.equal(scene.walls.get(door.id).move, NONE, "door lets movement through");
    await t.waitFor(() => !blocked(leftDoor, rightDoor), { message: "no collision through the door" });
  });

  await t.step("dnd5e: other tokens stop blocking while a mode is on", async () => {
    const found = new Set([{ document: { id: "test-occupant" } }]); // both documents need an id: Flight Plan's rider hook (linked) removes entries when both ids are undefined
    Hooks.callAll("dnd5e.determineOccupiedGridSpaceBlocking", {}, { document: { id: "test-mover", parent: scene } }, {}, found);
    t.equal(found.size, 0, "blocking tokens cleared");
  });

  await t.step("toggling off restores every wall exactly", async () => {
    await api.setMode(null);
    await t.waitFor(() => !api.getMode(scene), { message: "mode cleared" });
    t.equal(JSON.stringify(moves()), JSON.stringify(before.moves), "movement restored");
    t.equal(JSON.stringify(sights()), JSON.stringify(before.sights), "sight unchanged");
    t.equal((scene.getFlag(MODULE, "saved") ?? []).length, 0, "nothing left saved");
    await t.waitFor(() => blocked(left, right) && blocked(leftDoor, rightDoor), { message: "wall and door block again" });
    const found = new Set([{ document: { id: "test-occupant" } }]); // both documents need an id: Flight Plan's rider hook (linked) removes entries when both ids are undefined
    Hooks.callAll("dnd5e.determineOccupiedGridSpaceBlocking", {}, { document: { id: "test-mover", parent: scene } }, {}, found);
    t.equal(found.size, 1, "tokens block again");
  });
}
