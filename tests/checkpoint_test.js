'use strict';
// Checkpoints across the street, police and army, and their saves: node tests/checkpoint_test.js
const { load, runner, assert, eq } = require('./harness');

const ctx = load();
const X = ctx.__expose;
const Game = X('Game');
const T = X('T');
const RunSave = new Proxy({}, { get: (_, k) => X('RunSave')[k] });
const CHECKPOINT = new Proxy({}, { get: (_, k) => X('CHECKPOINT')[k] });
const VEHICLE_TYPES = new Proxy({}, { get: (_, k) => X('VEHICLE_TYPES')[k] });
const vehicleTiles = v => X('vehicleTiles')(v);
const { check, done } = runner();

// One town for most checks (building one is slow).
const town = new Game();
town.newGame(993, 4242);
const m = town.map;
const cps = town.checkpoints;
const reload = d => { const g = new Game(); RunSave.restore(g, JSON.parse(JSON.stringify(d))); return g; };

// A spot f metres along the street from the checkpoint's middle and s across it.
const at = (cp, f, s) => {
  const ux = Math.cos(cp.angle);
  const uy = Math.sin(cp.angle);
  return { x: cp.x + ux * f - uy * s, y: cp.y + uy * f + ux * s };
};
const tileAt = p => [Math.floor(p.x), Math.floor(p.y)];
const solid = p => { const [x, y] = tileAt(p); return m.get(x, y) === T.BARRIER; };
const policeStation = () => m.buildings.find(b => b.signText === 'POLICE');

check('piecesNeverOnABuilding', () => {
  assert(cps.length > 0, 'some checkpoints');
  for (const cp of cps) {
    assert(cp.tiles.length > 0, 'a checkpoint has solid pieces');
    for (const k of cp.tiles) {
      assert(m.bld[k] < 0, `a piece on a building at ${k % m.w},${Math.floor(k / m.w)}`);
      eq(m.tiles[k], T.BARRIER, 'a piece is solid');
      assert(m.cpTiles.has(k), 'the map knows it is a checkpoint piece');
    }
    for (const [x, y] of vehicleTiles(cp.vehicle)) assert(m.bld[m.idx(x, y)] < 0, 'the vehicle on a building');
  }
});

check('barriersSpanTheStreet', () => {
  for (const cp of cps) {
    for (const f of [-CHECKPOINT.row, CHECKPOINT.row]) {
      const open = [];
      let samples = 0;
      for (let s = -cp.hw + 0.25; s <= cp.hw - 0.25; s += 0.25) {
        samples++;
        if (!solid(at(cp, f, s))) open.push(s);
      }
      const gap = open.length * 0.25;
      assert(gap >= 2, `a gap to walk through (${gap} m)`);
      assert(gap <= CHECKPOINT.gap + 1, `the rest of the street is closed (${gap} m open of ${cp.hw * 2})`);
      // The gap is at one end of the row, and the two rows have it at opposite ends.
      const side = Math.sign(open[0] + open[open.length - 1]);
      assert(side !== 0, 'the gap is at a side');
      eq(side, f < 0 ? 1 : -1, 'the rows zig-zag');
    }
  }
});

check('walkThroughOnFoot', () => {
  for (const cp of cps) {
    const near = (x, y) => Math.hypot(x + 0.5 - cp.x, y + 0.5 - cp.y) <= 12;
    const open = (x, y) => near(x, y) && !m.blocksMove(x, y);
    // From an open lane 8 m before it to one 8 m after it (the vehicle takes up part of one end).
    const lane = f => [0, -1.5, 1.5, -2.5, 2.5].map(s => tileAt(at(cp, f, s))).find(t => open(...t));
    const start = lane(-8);
    const goal = lane(8);
    assert(start && goal, 'both ends have open street');
    const seen = new Set([start.join()]);
    const queue = [start];
    let found = false;
    while (queue.length && !found) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (seen.has(nx + ',' + ny) || !open(nx, ny)) continue;
        if (nx === goal[0] && ny === goal[1]) found = true;
        seen.add(nx + ',' + ny);
        queue.push([nx, ny]);
      }
    }
    assert(found, `no way through the checkpoint at ${cp.x},${cp.y}`);
  }
});

check('bulletsFlyOverBarriers', () => {
  const cp = cps[0];
  const from = at(cp, -CHECKPOINT.row - 3, 0);
  const a = cp.angle;
  const hit = town.traceShot(from.x, from.y, a, 9);
  assert(!hit.wall, 'the shot stopped at the barrier');
});

check('threePoliceFiveArmy', () => {
  eq(cps.filter(c => c.kind === 'police').length, 3, 'police checkpoints');
  eq(cps.filter(c => c.kind === 'army').length, 5, 'army checkpoints');
});

check('policeNearTheCentre', () => {
  const ps = policeStation();
  for (const cp of cps) {
    const d = Math.hypot(cp.x - ps.cx, cp.y - ps.cy);
    if (cp.kind === 'police') assert(d <= CHECKPOINT.policeWithin, `police checkpoint ${Math.round(d)} m out`);
    else assert(d > CHECKPOINT.policeWithin, `army checkpoint in the centre (${Math.round(d)} m)`);
  }
});

check('aVehicleAtEach', () => {
  eq(VEHICLE_TYPES.police.name, 'police mobile', 'police mobile');
  eq(VEHICLE_TYPES.truck.name, 'army truck', 'army truck');
  for (const cp of cps) {
    const v = cp.vehicle;
    assert(m.vehicles.includes(v), 'it is a vehicle you can drive');
    eq(v.kind, cp.kind === 'police' ? 'police' : 'truck', 'kind');
    assert(v.tiles.length > 0 && v.tiles.every(k => m.tiles[k] === T.VEHICLE), 'parked, solid');
    assert(v.fuel > 0, 'it has fuel');
    assert(Math.hypot(v.cx - cp.x, v.cy - cp.y) < 12, 'at the checkpoint');
  }
});

check('officersAndSoldiers', () => {
  for (const cp of cps) {
    const crew = town.soldiers.filter(s => s.group === cp);
    eq(crew.length, cp.kind === 'police' ? 2 : 3, 'how many');
    for (const s of crew) eq(!!s.police, cp.kind === 'police', 'police or army');
  }
});

check('officerDropsRounds', () => {
  const officer = town.soldiers.find(s => s.police && !s.dead);
  const soldier = town.soldiers.find(s => !s.police && s.group !== town.camp && !s.dead);
  town.soldierDown(officer);
  eq(town.ground[town.ground.length - 1].id, 'rounds', 'an officer had pistol rounds');
  town.soldierDown(soldier);
  eq(town.ground[town.ground.length - 1].id, 'shells', 'a soldier had shells');
});

check('sameSeedSameCheckpoints', () => {
  const g = new Game();
  g.newGame(993, 4242);
  eq(g.checkpoints.map(c => [c.kind, c.x, c.y, c.tiles]), cps.map(c => [c.kind, c.x, c.y, c.tiles]), 'checkpoints');
});

check('saveKeepsCheckpoints', () => {
  const g = new Game();
  g.newGame(993, 777);
  g.state = 'play';
  const s = g.soldiers.find(q => q.group !== g.camp);
  s.x += 0.7;
  g.checkpoints[1].crate.t = 33;
  const data = RunSave.capture(g);
  eq(data.layout, 2, 'the save knows its layout');
  const g2 = reload(data);
  eq(g2.checkpoints.map(c => [c.kind, c.x, c.y]), g.checkpoints.map(c => [c.kind, c.x, c.y]), 'checkpoints');
  eq(g2.checkpoints[1].crate.t, 33, 'crate timer');
  eq(g2.soldiers.find(q => q.group !== g2.camp).x, s.x, 'soldier where he was');
});

check('oldSaveLeavesNewPostsAlone', () => {
  const g = new Game();
  g.newGame(993, 777);
  const data = RunSave.capture(g);
  delete data.layout; // a save from before
  data.soldiers = data.soldiers.map(([, , ...rest]) => [5, 5, ...rest]);
  data.checkpoints = data.checkpoints.map(([spawnT]) => [spawnT, 99, 0, 0]);
  const g2 = reload(data);
  for (const s of g2.soldiers) {
    if (s.group === g2.camp) eq([s.x, s.y], [5, 5], 'camp soldiers come back');
    else assert(s.x !== 5 || s.y !== 5, 'a checkpoint soldier sent to the old spot');
  }
  assert(g2.checkpoints.every(c => c.crate.t !== 99), 'old crates left alone');
});

check('risenOfficerStaysPolice', () => {
  const g = new Game();
  g.newGame(993, 777);
  const z = g.spawnZombie({ x: g.homeDoorFront.x + 6, y: g.homeDoorFront.y });
  z.uniform = 'police';
  const g2 = reload(RunSave.capture(g));
  assert(g2.zombies.some(q => q.uniform === 'police'), 'still in police blue');
});

done();
