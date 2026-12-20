'use strict';
// Saving a run and putting it back: node tests/save_test.js
const { load, runner, assert, eq } = require('./harness');

const ctx = load();
const X = ctx.__expose;
const Game = X('Game');
const RunSave = new Proxy({}, { get: (_, k) => X('RunSave')[k] });
const T = X('T');
const { check, done } = runner();

const step = (g, frames) => { for (let i = 0; i < frames; i++) g.update(1 / 60); };
const fresh = (seed) => { const g = new Game(); g.newGame(993, seed); return g; };
const noTime = d => { const c = JSON.parse(JSON.stringify(d)); delete c.savedAt; return c; };
const reload = d => { const g = new Game(); RunSave.restore(g, JSON.parse(JSON.stringify(d))); return g; };

check('seedIsDeterministic', () => {
  const a = fresh(12345);
  const b = fresh(12345);
  const loot = g => g.map.furniture.filter(f => f.container).map(f => f.items);
  eq(loot(a), loot(b), 'container loot');
  eq([a.camp.x, a.camp.y, a.camp.gate], [b.camp.x, b.camp.y, b.camp.gate], 'camp');
  eq(a.checkpoints.map(c => [c.x, c.y]), b.checkpoints.map(c => [c.x, c.y]), 'checkpoints');
});

let firstSave = null;
check('roundTrip', () => {
  const g = fresh(777);
  g.state = 'play';
  step(g, 120);
  const p = g.player;
  const m = g.map;
  p.x += 0.3;
  p.angle = 1.2;
  p.inv = p.inv.map((_, i) => (i === 0 ? 'water' : i === 1 ? 'bandage' : null));
  p.worn.headgear = 'goggles';
  g.home.doors[0].open = true;
  const win = [...m.openings.values()].find(o => o.kind === 'window' && o.building === g.home.id);
  win.boards = 2;
  // A cupboard you took one thing from because your bag was nearly full.
  const box = m.furniture.find(f => f.container && f.items.length >= 3
    && f.items.every(id => X('ITEMS')[id].kind !== 'ammo' && X('ITEMS')[id].kind !== 'gun' && !X('ITEMS')[id].slot));
  p.inv = p.inv.map((id, i) => (i === p.inv.length - 1 ? null : id || 'rope'));
  g.finishSearch(box);
  const left = box.items.slice();
  assert(left.length >= 2 && !box.searched, 'box should still hold things');
  g.putDown('pipe', {});
  g.startOutbreak();
  g.startHold();
  g.camp.hold.phase = 'hold';
  g.camp.hold.left = 123.4;
  g.camp.flare = { x: g.camp.x, y: g.camp.y, t: 3 };
  g.soldiers[0].dead = true;
  g.soldiers[0].hp = 0;
  g.soldiers[0].deadT = 2;
  step(g, 30);
  const a = RunSave.capture(g);
  firstSave = a;
  const g2 = reload(a);
  const b = RunSave.capture(g2);
  eq(noTime(b), noTime(a), 'capture after restore');
  const m2 = g2.map;
  eq(g2.player.worn.headgear, 'goggles', 'goggles');
  assert(g2.home.doors[0].open, 'door open');
  assert([...m2.openings.values()].find(o => o.kind === 'window' && o.building === g2.home.id).boards === 2, 'window boarded');
  eq(m2.furniture[m.furniture.indexOf(box)].items, left, 'cupboard items');
  assert(g2.ground.some(x => x.id === 'pipe'), 'pipe on the ground');
  eq([g2.camp.hold.phase, g2.camp.hold.left], ['hold', a.camp.hold.left], 'camp hold');
  assert(g2.camp.flare && g2.soldiers[0].dead, 'flare and fallen soldier');
  assert(g2.toasts.length === 0, 'no start-of-run messages after Continue');
});

check('drivingRoundTrip', () => {
  const g = fresh(555);
  g.state = 'play';
  const v = g.map.vehicles[3];
  v.fuel = 0.5;
  g.enterVehicle(v);
  v.cx += 6;
  v.angle += 0.7;
  g.player.x = v.cx;
  g.player.y = v.cy;
  // Another car someone moved and parked again.
  const w = g.map.vehicles[5];
  X('unparkVehicle')(g.map, w);
  w.cy += 4;
  X('parkVehicle')(g.map, w);
  const g2 = reload(RunSave.capture(g));
  const v2 = g2.map.vehicles[3];
  assert(g2.player.vehicle === v2, 'back in the same vehicle');
  eq([v2.cx, v2.cy, v2.angle], [v.cx, v.cy, v.angle], 'where it was');
  assert(v2.running === false && v2.tiles === null, 'engine off, not parked while you sit in it');
  const w2 = g2.map.vehicles[5];
  eq(w2.tiles, w.tiles, 'the other car is parked where it was moved to');
  assert(w2.tiles.every(k => g2.map.tiles[k] === T.VEHICLE), 'its tiles are vehicle tiles');
});

check('zombiesBack', () => {
  const g = fresh(4242);
  g.state = 'play';
  g.zombies = [];
  const h = g.homeCenter;
  for (let i = 0; i < 14; i++) g.spawnZombie({ x: h.x + 20 + i, y: h.y + 3 });
  g.zombies[0].uniform = true;
  g.zombies[1].wave = true;
  g.zombies[2].hp = 1;
  g.zombies[2].night = true;
  g.zombies[12].dead = true;
  g.zombies[13].dead = true;
  const g2 = reload(RunSave.capture(g));
  eq(g2.zombies.length, 12, 'living ones only');
  g2.zombies.forEach((z, i) => {
    const o = g.zombies[i];
    assert(Math.abs(z.x - o.x) < 0.001 && Math.abs(z.y - o.y) < 0.001, 'zombie ' + i + ' place');
  });
  assert(g2.zombies[0].uniform && g2.zombies[1].wave && g2.zombies[2].hp === 1 && g2.zombies[2].night, 'flags kept');
  assert(g2.zombies.every(z => z.state === 'wander'), 'they wander again');
});

check('sizeOk', () => {
  assert(firstSave, 'roundTrip ran');
  const n = JSON.stringify(firstSave).length;
  assert(n < 300000, 'save is ' + n + ' characters');
  return n + ' characters';
});

check('label', () => {
  eq(RunSave.label({ day: 2, clock: 13 * 60 + 20.4 }), 'Day 2 · 13:20');
});

done();
