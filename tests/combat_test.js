'use strict';
// Bash (buttstroke, pistol-whip, shove) and the silent knife kill: node tests/combat_test.js
const { load, runner, assert, eq } = require('./harness');

const ctx = load();
const X = ctx.__expose;
const Game = X('Game');
const Player = X('Player');
const { check, done } = runner();

// One town for every check (building it is slow). Each check gets a new you outside your front
// door, facing away from the house, with nobody else about.
const town = new Game();
town.newGame(993, 4242);
const fresh = () => {
  const g = town;
  g.state = 'play';
  g.zombies = [];
  g.toasts = [];
  const d = g.home.doors[0];
  const p = (g.player = new Player(g.homeDoorFront.x + d.nx * 1.5, g.homeDoorFront.y + d.ny * 1.5));
  p.angle = Math.atan2(d.ny, d.nx);
  return g;
};
// A spot dist ahead of you (negative: behind), side to your right.
const at = (g, dist, side = 0) => {
  const p = g.player;
  const c = Math.cos(p.angle);
  const s = Math.sin(p.angle);
  return { x: p.x + c * dist - s * side, y: p.y + s * dist + c * side };
};
const put = (g, pos, facing) => {
  const z = g.spawnZombie(pos);
  z.angle = facing;
  return z;
};
const hold = (g, slot, id) => {
  const p = g.player;
  if (slot) p[slot] = id;
  p.hand = slot;
};
const dist = (g, z) => Math.hypot(z.x - g.player.x, z.y - g.player.y);
const near = (a, b, msg) => assert(Math.abs(a - b) < 1e-6, `${msg}: ${a} != ${b}`);

// ---------------------------------------------------------------- bash

check('bashKindByHand', () => {
  const g = fresh();
  hold(g, 'primary', 'shotgun');
  eq(g.bashKind(), 'butt', 'shotgun');
  hold(g, 'secondary', 'pistol');
  eq(g.bashKind(), 'whip', 'pistol');
  hold(g, 'melee', 'knife');
  eq(g.bashKind(), 'shove', 'knife');
  hold(g, null);
  eq(g.bashKind(), 'shove', 'bare hands');
});

check('buttstroke', () => {
  const g = fresh();
  hold(g, 'primary', 'shotgun');
  const z = put(g, at(g, 1.0), g.player.angle + Math.PI);
  g.bash();
  eq(z.hp, 2, 'one damage');
  near(z.stunT, 1.4, 'down for 1.4 s');
  assert(dist(g, z) > 1.6, 'knocked back, now ' + dist(g, z).toFixed(2));
  eq(g.player.bashKind, 'butt', 'the buttstroke plays');
  assert(g.player.bashT > 0, 'animation running');
});

check('pistolWhip', () => {
  const g = fresh();
  hold(g, 'secondary', 'pistol');
  const z = put(g, at(g, 1.0), g.player.angle + Math.PI);
  g.bash();
  eq(z.hp, 2, 'one damage');
  near(z.stunT, 0.9, 'staggered 0.9 s');
  eq(g.player.bashKind, 'whip');
});

check('shoveDoesNoDamage', () => {
  const g = fresh();
  hold(g, 'melee', 'knife');
  const z = put(g, at(g, 1.0), g.player.angle + Math.PI);
  g.bash();
  eq(z.hp, 3, 'no damage');
  near(z.stunT, 1.0, 'staggered 1 s');
  assert(dist(g, z) > 1.5, 'pushed back, now ' + dist(g, z).toFixed(2));
  eq(g.player.bashKind, 'shove');
});

check('onlyInFront', () => {
  const g = fresh();
  hold(g, 'primary', 'shotgun');
  const behind = put(g, at(g, -1.0), g.player.angle);
  const far = put(g, at(g, 1.6), g.player.angle + Math.PI);
  g.bash();
  eq([behind.hp, behind.stunT], [3, 0], 'the one behind you');
  eq([far.hp, far.stunT], [3, 0], 'the one out of reach');
});

check('breaksAGrab', () => {
  const g = fresh();
  hold(g, null);
  const z = put(g, at(g, 0.6), g.player.angle + Math.PI);
  z.grabbing = true;
  g.bash();
  eq(z.grabbing, false, 'let go');
});

check('waitBetweenBashes', () => {
  const g = fresh();
  hold(g, 'primary', 'shotgun');
  const z = put(g, at(g, 1.0), g.player.angle + Math.PI);
  g.bash();
  z.x = at(g, 1.0).x;
  z.y = at(g, 1.0).y;
  z.stunT = 0;
  g.bash();
  eq(z.hp, 2, 'too soon: no second hit');
  g.updatePlayer(0.65);
  g.bash();
  eq(z.hp, 1, 'after 0.6 s it works again');
});

check('stopsAReload', () => {
  const g = fresh();
  hold(g, 'primary', 'shotgun');
  g.player.reload = { gun: 'shotgun', t: 0.2, dur: 0.8 };
  g.bash();
  eq(g.player.reload, null, 'reload stopped');
  assert(g.player.bashT > 0, 'bash happened');
});

check('notWhileDriving', () => {
  const g = fresh();
  hold(g, 'primary', 'shotgun');
  const z = put(g, at(g, 1.0), g.player.angle + Math.PI);
  g.player.vehicle = g.map.vehicles[0];
  g.bash();
  eq([z.hp, g.player.bashT], [3, 0], 'nothing happens');
});

check('vKeyBashes', () => {
  const g = fresh();
  hold(g, 'primary', 'shotgun');
  const z = put(g, at(g, 1.0), g.player.angle + Math.PI);
  ctx.Input.pressed.add('v');
  g.updatePlayer(1 / 60);
  ctx.Input.pressed.clear();
  eq(z.hp, 2, 'V bashed');
});

check('bashIsHeardClose', () => {
  const g = fresh();
  hold(g, 'primary', 'shotgun');
  const ear = put(g, at(g, -3), g.player.angle);
  g.bash();
  eq(ear.state, 'investigate', 'one 3 m away comes to look');
});

// ---------------------------------------------------------------- the silent knife kill

const sneakWith = (g, id) => {
  hold(g, 'melee', id);
  g.player.sneak = true;
  g.player.mode = 'sneak';
};

check('silentKillFromBehind', () => {
  const g = fresh();
  sneakWith(g, 'knife');
  const z = put(g, at(g, 0.9), g.player.angle); // facing the same way as you: its back to you
  const ear = put(g, at(g, -3), g.player.angle);
  const kills = g.stats.kills;
  g.attack();
  eq(z.dead, true, 'dead in one');
  eq(g.stats.kills, kills + 1, 'counted');
  eq(ear.state, 'wander', 'the one 3 m away heard nothing');
  assert(g.player.takedownT > 0, 'the takedown plays');
});

check('seenMeansAStab', () => {
  const g = fresh();
  sneakWith(g, 'knife');
  const z = put(g, at(g, 0.9), g.player.angle);
  z.seesPlayer = true;
  g.attack();
  eq([z.dead, z.hp], [false, 2], 'a normal stab');
});

check('facingYouMeansAStab', () => {
  const g = fresh();
  sneakWith(g, 'knife');
  const z = put(g, at(g, 0.9), g.player.angle + Math.PI);
  g.attack();
  eq([z.dead, z.hp], [false, 2], 'a normal stab');
});

check('notSneakingMeansAStab', () => {
  const g = fresh();
  sneakWith(g, 'knife');
  g.player.sneak = false;
  g.player.mode = 'walk';
  const z = put(g, at(g, 0.9), g.player.angle);
  g.attack();
  eq([z.dead, z.hp], [false, 2], 'a normal stab');
});

check('onlyTheKnife', () => {
  const g = fresh();
  sneakWith(g, 'machete');
  const z = put(g, at(g, 0.9), g.player.angle);
  g.attack();
  eq([z.dead, z.hp], [false, 1], 'a machete hit, not a takedown');
});

done();
