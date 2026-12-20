'use strict';
// Game state and rules: the clock, your actions and needs, the zombies and the night.

const TOWN_ID = 'nasugbu';
const TOWN_DATA = (window.TOWNS || {})[TOWN_ID];

function loadHome() {
  try {
    const v = localStorage.getItem(HOME_KEY + TOWN_ID);
    return v === null ? -1 : Number(v);
  } catch { return -1; }
}

function saveHome(id) {
  try { localStorage.setItem(HOME_KEY + TOWN_ID, String(id)); } catch { /* private mode: ignore */ }
}

function loadBest() {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
}

function saveBest(day) {
  try { localStorage.setItem(BEST_KEY, String(day)); } catch { /* private mode: ignore */ }
}

function listJoin(items) {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

function formatClock(min) {
  const h = Math.floor(min / 60) % 24;
  const m = Math.floor(min % 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

class Game {
  constructor() {
    this.noise = new NoiseSystem(this);
    this.renderer = null; // set by main.js
    this.state = 'start'; // start | play | paused | morning | over
    this.best = loadBest();
    this.mapStamp = 0;
    this.homeIndex = loadHome();
    this.newGame(this.homeIndex);
  }

  // A new run, living in the given building (or the last one you picked).
  // A given seed rebuilds the same town loot, camp and checkpoints (Continue uses it).
  newGame(homeIndex = this.homeIndex, seed = null) {
    this.seed = seed === null ? (Math.random() * 2 ** 31) >>> 0 : seed >>> 0;
    this.rng = mulberry32(this.seed);
    this.map = buildTownFromData(TOWN_DATA, homeIndex);
    if (!this.map.home) this.map = buildTownFromData(TOWN_DATA, defaultHomeIndex(this.map));
    this.homeIndex = this.map.home.id;
    stockLoot(this.map, this.rng);
    this.home = this.map.home;
    const hd = this.home.doors[0];
    this.homeDoorFront = { x: hd.x + 0.5 + hd.nx * 1.5, y: hd.y + 0.5 + hd.ny * 1.5 };
    this.homeCenter = { x: this.home.cx, y: this.home.cy };
    this.nearHomeDoors = this.map.buildings
      .filter(b => b !== this.home && b.doors.length && Math.hypot(b.cx - this.home.cx, b.cy - this.home.cy) < 40)
      .map(b => b.doors[0]);
    this.player = new Player(this.home.spawn.x, this.home.spawn.y);
    this.outfit = null; // what you look like, with the clothes you found (see outfitColors)
    this.zombies = [];
    this.projectiles = [];
    this.fuses = [];
    this.swings = [];
    this.shots = [];
    this.fx = [];       // crashes and hits for the renderer to show
    this.hornT = 0;
    this.muzzle = 0;
    this.toasts = [];
    this.spawnQueue = [];
    this.targets = { use: null, board: null, rest: false };
    this.day = 1;
    this.clock = TIME_CFG.dayStart + 30;
    this.playTime = 0;
    this.homeHeat = 0;
    this.resting = false;
    this.hurtFlash = 0;
    this.endReason = '';
    this.nightVisitors = 0;
    this.report = null;
    this.stats = { kills: 0, searched: 0 };
    this.popT = 0;
    this.outbreak = false; // the quiet morning: no zombies until OUTBREAK_AT
    this.invOpen = false;  // the inventory (G)
    this.ground = [];      // things lying on the ground: { id, x, y, angle, loaded (guns), n (ammo) }
    this.ePress = null;    // E held down: a tap uses, a hold boards up
    this.placeCamp();
    this.mapStamp++;
    this.updatePopulation(0, true);
    this.toast('The radio says something is spreading, town to town. It will be here by afternoon.');
    this.toast('Police and soldiers are setting up checkpoints in the streets. They keep ammo crates.');
    this.toast('Get ready while it is quiet.');
  }

  // ------------------------------------------------------------ spawning

  // A random spot rmin to rmax tiles from (cx, cy), indoors or out, that you cannot see.
  spawnSpot(cx, cy, rmin, rmax, minFromHome) {
    const m = this.map;
    const p = this.player;
    for (let i = 0; i < 80; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = rmin + this.rng() * (rmax - rmin);
      const x = Math.floor(cx + Math.cos(a) * r);
      const y = Math.floor(cy + Math.sin(a) * r);
      if (x < 4 || y < 4 || x >= m.w - 4 || y >= m.h - 4) continue;
      const indoor = m.get(x, y) === T.FLOOR;
      if (!indoor && !m.isOutdoorWalkable(x, y)) continue;
      if (indoor && m.bld[m.idx(x, y)] === this.home.id) continue;
      const sx = x + 0.5;
      const sy = y + 0.5;
      if (Math.hypot(sx - this.homeCenter.x, sy - this.homeCenter.y) < minFromHome) continue;
      const dp = Math.hypot(sx - p.x, sy - p.y);
      if (dp < 12 || (dp < 30 && hasLineOfSight(m, p.x, p.y, sx, sy))) continue;
      return { x: sx, y: sy };
    }
    return null;
  }

  populationTarget() {
    if (!this.outbreak) return 0;
    return this.isNight() ? POPULATION.night(this.day) : POPULATION.day(this.day);
  }

  // Keep the streets around you as busy as the hour calls for. fill: top up all at once.
  updatePopulation(dt, fill = false) {
    this.popT -= dt;
    if (!fill && this.popT > 0) return;
    this.popT = 0.6;
    const p = this.player;
    let gone = false;
    for (const z of this.zombies) {
      if (z.dead || z.state !== 'wander') continue;
      if (Math.hypot(z.x - p.x, z.y - p.y) < POPULATION.despawn) continue;
      if (Math.hypot(z.x - this.homeCenter.x, z.y - this.homeCenter.y) < 30) continue;
      z.gone = true;
      gone = true;
    }
    if (gone) this.zombies = this.zombies.filter(z => !z.gone);
    let near = 0;
    for (const z of this.zombies) if (!z.dead && Math.hypot(z.x - p.x, z.y - p.y) < POPULATION.radius) near++;
    const want = this.populationTarget();
    let tries = fill ? want * 2 : 3;
    while (near < want && tries-- > 0 && this.aliveZombies() < ZOMBIE_CFG.maxAlive) {
      const homeClear = this.isNight() ? 8 : POPULATION.homeClear;
      const spot = this.spawnSpot(p.x, p.y, fill ? 18 : POPULATION.spawnMin, POPULATION.spawnMax, homeClear);
      if (spot && this.spawnZombie(spot)) near++;
    }
  }

  aliveZombies() {
    let n = 0;
    for (const z of this.zombies) if (!z.dead) n++;
    return n;
  }

  spawnZombie(pos, night = false) {
    if (this.aliveZombies() >= ZOMBIE_CFG.maxAlive) return null;
    const z = new Zombie(pos.x, pos.y, this.rng, night);
    this.zombies.push(z);
    return z;
  }

  // ------------------------------------------------------------ the clock

  phase() {
    const c = this.clock;
    if (c >= TIME_CFG.night || c < TIME_CFG.dayStart) return 'night';
    if (c >= TIME_CFG.dusk) return 'dusk';
    return 'day';
  }

  isNight() { return this.phase() === 'night'; }

  phaseLabel() {
    const c = this.clock;
    const ph = this.phase();
    if (ph === 'night') return 'Night';
    if (ph === 'dusk') return 'Dusk';
    if (c < 12 * 60) return 'Morning';
    if (c < 15 * 60) return 'Noon';
    return 'Afternoon';
  }

  // 0 = full dark, 1 = full daylight
  daylight() {
    const c = this.clock;
    if (c >= 7 * 60 && c < 17 * 60) return 1;
    if (c >= 6 * 60 && c < 7 * 60) return 0.25 + 0.75 * ((c - 360) / 60);
    if (c >= 17 * 60 && c < 20 * 60) return 1 - 0.85 * ((c - 1020) / 180);
    return 0.15;
  }

  advanceClock(dt) {
    const rate = this.isNight() ? 600 / TIME_CFG.nightRealSec : 840 / TIME_CFG.dayRealSec;
    const dm = rate * (this.resting ? TIME_CFG.restBoost : 1) * dt;
    const before = this.phase();
    this.clock += dm;
    if (this.clock >= 1440) this.clock -= 1440;
    const after = this.phase();
    if (before !== after) {
      if (after === 'dusk') {
        this.toast('The sun is going down. Get home before dark.');
        Sound.play('dusk', 1);
      } else if (after === 'night') {
        this.onNightfall();
      } else if (after === 'day') {
        this.onDawn();
      }
    }
    return dm;
  }

  onNightfall() {
    this.resting = false;
    this.nightVisitors = 0;
    for (const z of this.zombies) z.visitedHome = false;
    const room = ZOMBIE_CFG.maxAlive - this.aliveZombies();
    const count = Math.max(0, Math.min(5 + this.day * 3, room));
    const pHome = clamp(0.3 + this.homeHeat / 150, 0.3, 0.85);
    for (let i = 0; i < count; i++) {
      const pos = this.spawnSpot(this.homeCenter.x, this.homeCenter.y, 24, 40, 20);
      if (!pos) continue;
      let target;
      if (this.rng() < pHome || !this.nearHomeDoors.length) {
        target = { x: this.homeDoorFront.x + (this.rng() - 0.5) * 6, y: this.homeDoorFront.y + (this.rng() - 0.5) * 6 };
      } else {
        const d = this.nearHomeDoors[Math.floor(this.rng() * this.nearHomeDoors.length)];
        target = { x: d.x + 0.5 + d.nx * 2, y: d.y + 0.5 + d.ny * 2 };
      }
      this.spawnQueue.push({ pos, target, delay: i * 0.7 });
    }
    Sound.play('night', 1);
    this.toast('Night. More of them are coming out of the dark.');
    if (!this.isPlayerHome()) this.toast("You're still outside. Get home.");
  }

  onDawn() {
    this.day++;
    this.resting = false;
    for (const z of this.zombies) z.night = false;
    this.report = this.buildMorningReport();
    this.homeHeat = 0;
    if (this.day > this.best) {
      this.best = this.day;
      saveBest(this.day);
    }
    // Holding the camp, there is no stopping for the morning.
    if (this.camp && this.camp.hold) {
      this.toast(`The sun comes up over the camp. Day ${this.day}.`);
      return;
    }
    this.state = 'morning';
  }

  buildMorningReport() {
    const p = this.player;
    const lines = [];
    const needs = [];
    if (p.hunger >= 50) needs.push('food');
    if (p.thirst >= 50) needs.push('water');
    lines.push(needs.length ? `You need ${listJoin(needs)}.` : 'You have eaten and had water. You will need more.');
    if (p.hp < 60) lines.push('You are hurt. Bandages or paracetamol would help.');
    lines.push(this.nightVisitors > 0
      ? `${this.nightVisitors} of them came up to the house in the night.`
      : 'Nothing came near the house in the night.');
    const open = [...this.home.windows, ...this.home.doors].filter(o => o.broken && o.boards === 0).length;
    if (open) lines.push(`${open} ${open === 1 ? 'window or door is' : 'windows and doors are'} broken open.`);
    return { day: this.day, lines };
  }

  // ------------------------------------------------------------ main update

  update(dt) {
    if (this.state !== 'play') return;
    this.playTime += dt;
    const gameMin = this.advanceClock(dt);
    if (this.state !== 'play') return;

    this.targets = this.findTargets();
    this.updatePlayer(dt);
    if (this.state !== 'play') return;
    this.updateOutbreak();
    this.updateNeeds(gameMin);
    if (this.state !== 'play') return;
    this.updateSpawns(dt);
    this.updatePopulation(dt);
    for (const z of this.zombies) z.update(dt, this);
    this.separate();
    this.vehicleContacts(dt);
    this.updateCamp(dt);
    if (this.fx.length > 40) this.fx.splice(0, this.fx.length - 40);
    this.trackVisitors();
    this.updateProjectiles(dt);
    this.updateFuses(dt);

    for (const s of this.swings) s.t += dt;
    this.swings = this.swings.filter(s => s.t < 0.18);
    for (const s of this.shots) s.t += dt;
    this.shots = this.shots.filter(s => s.t < 0.5);
    this.muzzle = Math.max(0, this.muzzle - dt * 10);
    for (const t of this.toasts) t.t += dt;
    this.toasts = this.toasts.filter(t => t.t < t.life);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.5);
    this.player.hurtCd = Math.max(0, this.player.hurtCd - dt);
    this.zombies = this.zombies.filter(z => !z.dead || z.deadT < 90);
    this.checkEvacuated();
  }

  updateSpawns(dt) {
    for (const s of this.spawnQueue) s.delay -= dt;
    while (this.spawnQueue.length && this.spawnQueue[0].delay <= 0) {
      const s = this.spawnQueue.shift();
      const z = this.spawnZombie(s.pos, true);
      if (z) {
        z.hear(s.target.x, s.target.y, 'call');
        z.alertT = 0;
      }
    }
  }

  separate() {
    const zs = this.zombies;
    const minD = ZOMBIE_CFG.radius * 1.9;
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i];
      if (a.dead) continue;
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j];
        if (b.dead) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        if (Math.abs(dx) > minD || Math.abs(dy) > minD) continue;
        let d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        if (d < 1e-6) {
          dx = this.rng() - 0.5;
          dy = this.rng() - 0.5;
          d = Math.hypot(dx, dy);
        }
        const push = (minD - d) / 2;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
        collideCircle(this.map, a, ZOMBIE_CFG.radius);
        collideCircle(this.map, b, ZOMBIE_CFG.radius);
      }
    }
    // Keep them from sliding inside you.
    const p = this.player;
    const pd = ZOMBIE_CFG.radius + PLAYER_CFG.radius;
    for (const z of zs) {
      if (z.dead) continue;
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d < pd && d > 1e-6) {
        z.x = p.x + (dx / d) * pd;
        z.y = p.y + (dy / d) * pd;
        collideCircle(this.map, z, ZOMBIE_CFG.radius);
      }
    }
  }

  trackVisitors() {
    if (!this.isNight()) return;
    for (const z of this.zombies) {
      if (z.dead || z.visitedHome) continue;
      if (Math.hypot(z.x - this.homeCenter.x, z.y - this.homeCenter.y) < 8) {
        z.visitedHome = true;
        this.nightVisitors++;
      }
    }
  }

  isPlayerHome() {
    return this.map.bld[this.map.idx(Math.floor(this.player.x), Math.floor(this.player.y))] === this.home.id;
  }

  // ------------------------------------------------------------ you

  updatePlayer(dt) {
    const p = this.player;
    const map = this.map;
    if (p.dead) return;
    p.attackCd = Math.max(0, p.attackCd - dt);
    p.throwT = Math.max(0, p.throwT - dt);
    p.fireCd = Math.max(0, p.fireCd - dt);
    p.recoilT = Math.max(0, p.recoilT - dt);
    p.bashT = Math.max(0, p.bashT - dt);
    p.bashCd = Math.max(0, p.bashCd - dt);
    p.takedownT = Math.max(0, p.takedownT - dt);
    if (p.pumpPending && p.fireCd < 0.5) {
      p.pumpPending = false;
      Sound.play('reload', 0.8); // rack the shotgun
    }

    // Behind the wheel: W/S throttle and brake, A/D steer, Space horn, E out.
    if (p.vehicle) {
      p.moving = false;
      p.mode = 'drive';
      this.resting = false;
      this.updateDriving(dt);
      if (Input.hit('e')) this.exitVehicle();
      if (Input.hit(' ') || Input.mouse.leftPressed) this.honk();
      if (Input.hit('q')) this.toast('Not while driving.');
      return;
    }

    // Climbing through a window: nothing else until you are over.
    if (p.vault) {
      this.updateVault(dt);
      return;
    }

    if (this.lastOpening) this.lastOpening.t -= dt;
    if (Input.hit('1')) this.toggleHand('primary');
    if (Input.hit('2')) this.toggleHand('secondary');
    if (Input.hit('3')) this.toggleHand('melee');
    if (Input.hit('c')) {
      p.sneak = !p.sneak;
      this.toast(p.sneak ? 'Sneaking: silent, but slow.' : 'Walking.');
    }

    let mx = 0;
    let my = 0;
    if (Input.down('w') || Input.down('arrowup')) my -= 1;
    if (Input.down('s') || Input.down('arrowdown')) my += 1;
    if (Input.down('a') || Input.down('arrowleft')) mx -= 1;
    if (Input.down('d') || Input.down('arrowright')) mx += 1;
    // The touch stick: push it all the way to run.
    const st = Input.stick;
    let stickRun = false;
    if (st && st.active && st.mag > 0.18) {
      mx = st.x;
      my = st.y;
      stickRun = st.mag > 0.92;
    }
    const moving = mx !== 0 || my !== 0;
    p.moving = moving;
    // Aiming: hold the right mouse button. You face the cursor, cannot run, and a click attacks.
    const aiming = !Input.touch && Input.mouse.right && !p.dead;
    p.aiming = aiming;
    const run = (Input.down('shift') || stickRun) && !aiming;
    p.mode = moving && run ? 'run' : p.sneak ? 'sneak' : 'walk';

    // Face the cursor while aiming (on a touch screen, where you tapped, for a moment); else where you walk.
    if (this.renderer && (aiming || (Input.touch && performance.now() < Input.aimUntil))) {
      const m = this.renderer.screenToWorld(Input.mouse.x, Input.mouse.y);
      p.angle = Math.atan2(m.y - p.y, m.x - p.x);
    } else if (moving) {
      p.angle = Math.atan2(my, mx);
    }

    if (moving) {
      if (this.resting) {
        this.resting = false;
        this.toast('You get up.');
      }
      if (p.action) this.cancelAction();
      const len = Math.hypot(mx, my);
      const tile = map.get(Math.floor(p.x), Math.floor(p.y));
      let speed = PLAYER_CFG.speed[p.mode] * (TERRAIN_SPEED[tile] || 1) * (1 - this.defense().slow);
      if (p.mode === 'run') speed *= this.perk('run', 1);
      if (this.zombies.some(z => z.grabbing)) speed *= PLAYER_CFG.grabbedSlow;
      moveEntity(map, p, (mx / len) * speed * dt, (my / len) * speed * dt, PLAYER_CFG.radius);
      this.tryClimb(mx, my);
      const here = map.get(Math.floor(p.x), Math.floor(p.y));
      if (here === T.DOOR) this.lastOpening = { o: map.opening(Math.floor(p.x), Math.floor(p.y)), t: 3 };
      p.walkPhase += speed * dt * 3.5;
      p.stepT += dt;
      if (p.stepT >= STEP_INTERVAL[p.mode]) {
        p.stepT -= STEP_INTERVAL[p.mode];
        this.footstep();
      }
    }

    if (Input.hit('r')) {
      // R reloads the gun in your hand; beside your bed at night it is still rest.
      const gun = p.gunInHand();
      if (this.resting || !gun || this.targets.rest) this.toggleRest();
      else this.reloadGun(gun);
    }
    if (this.resting) return;
    this.updateReload(dt);

    this.useKey(dt);
    if (Input.hit('b')) this.toggleFlashlight();
    const click = Input.mouse.leftPressed && (aiming || Input.touch);
    if (Input.mouse.leftPressed && !click && !this.aimTold) {
      this.aimTold = true;
      this.toast('Hold the right mouse button to aim, then click to punch, strike or shoot.');
    }
    if (Input.hit(' ') || click) {
      const gun = p.gunInHand();
      if (gun) this.fire(gun);
      else this.attack();
    }
    if (Input.hit('v')) this.bash();
    if (Input.hit('q')) this.throwItem();
    this.updateAction(dt);
  }

  // E: a tap uses what is in front of you. Held, it boards up the window or door there,
  // and keeps hammering for as long as you hold it.
  useKey(dt) {
    const p = this.player;
    if (Input.hit('e')) {
      if (this.targets.board) this.ePress = { t: 0, boarding: false };
      else this.useTarget();
    }
    const e = this.ePress;
    if (!e) return;
    if (Input.down('e')) {
      e.t += dt;
      if (!e.boarding && e.t >= 0.35) {
        e.boarding = true;
        this.startBoarding();
      }
      return;
    }
    if (!e.boarding) {
      if (this.targets.use) this.useTarget();
      else this.toast('Hold {e} to board it up.');
    } else if (p.action && p.action.type === 'board') {
      this.cancelAction();
    }
    this.ePress = null;
  }

  toggleFlashlight() {
    const p = this.player;
    p.flashlight = !p.flashlight;
    Sound.play('click', 1);
    if (p.flashlight && !this.lightTold) {
      this.lightTold = true;
      this.toast('Flashlight on. In the dark they can see it from 11 m.');
    }
  }

  footstep() {
    const p = this.player;
    const tile = this.map.get(Math.floor(p.x), Math.floor(p.y));
    const mul = (TERRAIN_NOISE[tile] ?? 1) * this.perk('quiet', 1);
    if (p.mode === 'run') this.noise.emit(p.x, p.y, NOISE.run * mul, 'run', { fromPlayer: true });
    // Walking steps still reach nearby ears, but draw no circle (only running does).
    else if (p.mode === 'walk') this.noise.emit(p.x, p.y, NOISE.walk * mul, 'step', { fromPlayer: true });
    else if (tile === T.PADDY) this.noise.emit(p.x, p.y, NOISE.sneakWet, 'step', { fromPlayer: true });
  }

  findTargets() {
    const p = this.player;
    const map = this.map;
    const out = { use: null, board: null, rest: false };
    if (p.dead) return out;
    let bestUse = Infinity;
    let bestBoard = Infinity;
    const px = Math.floor(p.x);
    const py = Math.floor(p.y);
    for (let ty = py - 2; ty <= py + 2; ty++) {
      for (let tx = px - 2; tx <= px + 2; tx++) {
        if (!map.inside(tx, ty)) continue;
        const cx = tx + 0.5;
        const cy = ty + 0.5;
        const d = Math.hypot(cx - p.x, cy - p.y);
        if (d > PLAYER_CFG.reach) continue;
        let score = d + Math.abs(angleDiff(Math.atan2(cy - p.y, cx - p.x), p.angle)) * 0.35;
        // The door or window you just went through comes first, so E shuts it behind you.
        const last = this.lastOpening;
        if (last && last.t > 0 && last.o.x === tx && last.o.y === ty) score -= 1.5;
        const t = map.get(tx, ty);
        if (t === T.FURN) {
          const f = map.furnitureAt(tx, ty);
          if (f.container && !f.searched && score < bestUse) {
            bestUse = score;
            out.use = { kind: 'search', f, x: f.x, y: f.y, w: f.w, h: f.h };
          }
        } else if (t === T.DOOR || t === T.WINDOW) {
          const o = map.opening(tx, ty);
          // Doors and windows both open and close (E).
          if (!o.broken && o.boards === 0 && score < bestUse) {
            bestUse = score;
            out.use = { kind: o.kind, o, x: tx, y: ty, w: 1, h: 1 };
          }
          const boardable = o.boards < 2 && (o.kind === 'window' || !o.open);
          if (boardable && score < bestBoard) {
            bestBoard = score;
            out.board = { o, x: tx, y: ty, w: 1, h: 1 };
          }
        }
      }
    }
    // A vehicle to get into.
    const v = this.vehicleNear(p.x, p.y, 1.1);
    if (v && vehicleDist(v, p.x, p.y) + 0.3 < bestUse) out.use = { kind: 'vehicle', v };
    // Your bed at home: rest there at night (or wait there for it to start).
    const bed = map.homeBed;
    if (bed) {
      const bx = clamp(p.x, bed.x, bed.x + bed.w);
      const by = clamp(p.y, bed.y, bed.y + bed.h);
      out.rest = (this.isNight() || !this.outbreak) && Math.hypot(p.x - bx, p.y - by) < 1.6;
    }
    // At the camp: the ammo crate, and the helicopter once it is down.
    const c = this.camp;
    if (c && c.hold && !p.vehicle) {
      if (c.heli && c.heli.landed) {
        const hp = this.heliPos();
        if (Math.hypot(hp.x - p.x, hp.y - p.y) < 4.4) out.use = { kind: 'heli', x: hp.x, y: hp.y, w: 0, h: 0 };
      }
    }
    if (c && this.outbreak && !out.use && !p.vehicle) {
      for (const sup of c.supplies) {
        if (Math.hypot(sup.x - p.x, sup.y - p.y) < 1.5) out.use = { kind: 'supply', sup, x: sup.x - 0.6, y: sup.y - 0.6, w: 1.2, h: 1.2 };
      }
    }
    if (c && !out.use && !p.vehicle) {
      for (const k of this.crates()) {
        if (Math.hypot(k.x - p.x, k.y - p.y) < 1.5) out.use = { kind: 'crate', crate: k, x: k.x - 0.5, y: k.y - 0.5, w: 1, h: 1 };
      }
    }
    // The camp's radio (call headquarters, then take the flare gun), and the flare itself.
    if (c && c.hold && !out.use && !p.vehicle) {
      const h = c.hold;
      const r = c.radio;
      if ((h.phase === 'radio' || r.gun) && Math.hypot(r.x - p.x, r.y - p.y) < 1.6) out.use = { kind: 'radio', x: r.x - 0.6, y: r.y - 0.6, w: 1.2, h: 1.2 };
      else if (h.phase === 'flare' && p.inv.includes('flaregun') && this.insideCamp(p.x, p.y)) out.use = { kind: 'flare', x: p.x - 0.3, y: p.y - 0.3, w: 0.6, h: 0.6 };
    }
    return out;
  }

  useTarget() {
    const use = this.targets.use;
    if (!use) return;
    if (use.kind === 'search') {
      this.startAction({ type: 'search', f: use.f, dur: 2, label: 'Searching the ' + FURNITURE[use.f.kind].label });
    } else if (use.kind === 'door' || use.kind === 'window') this.toggleOpening(use.o);
    else if (use.kind === 'vehicle') this.enterVehicle(use.v);
    else if (use.kind === 'heli') this.boardHeli();
    else if (use.kind === 'crate') this.takeCrate(use.crate);
    else if (use.kind === 'supply') this.takeSupply(use.sup);
    else if (use.kind === 'radio') {
      if (this.camp.hold.phase === 'radio') this.callHQ();
      else this.takeFlareGun();
    } else if (use.kind === 'flare') this.fireFlare(this.player.inv.indexOf('flaregun'));
  }

  // Open or shut a door or window. Only someone standing right in its way stops it shutting (the
  // door itself is thin), so you can shut it behind you as you run through; whoever is still in
  // the doorway is moved out to the side they were on.
  toggleOpening(o) {
    const p = this.player;
    if (o.open) {
      if ((p.vault && p.vault.o === o) || this.peopleAt(o).some(({ e, r, across }) => Math.abs(across) < 0.13 + r * 0.7)) {
        this.toast('Something is in the way.');
        return;
      }
      o.open = false;
      for (const { e, r, across } of this.peopleAt(o)) {
        const side = Math.sign(across) || 1;
        if (o.horizontal) e.y = o.y + 0.5 + side * (0.5 + r + 0.01);
        else e.x = o.x + 0.5 + side * (0.5 + r + 0.01);
      }
    } else o.open = true;
    const quiet = p.mode === 'sneak';
    const loud = (quiet ? NOISE.doorSneak : NOISE.door) * (o.kind === 'window' ? 0.7 : 1);
    this.noise.emit(o.x + 0.5, o.y + 0.5, loud, 'door', { fromPlayer: true });
    if (o.kind === 'window' && o.open && !this.climbTold) {
      this.climbTold = true;
      this.toast('Window open. Walk into it to climb through. The dead cannot climb after you: they have to break it.');
    }
  }

  // You, the dead and the soldiers overlapping a door or window's tile, with how far each is
  // across its line (+ on one side, - on the other).
  peopleAt(o) {
    const cx = o.x + 0.5;
    const cy = o.y + 0.5;
    const out = [];
    const check = (e, r) => {
      if (!e || e.dead) return;
      const across = o.horizontal ? e.y - cy : e.x - cx;
      const along = o.horizontal ? e.x - cx : e.y - cy;
      if (Math.abs(across) < 0.5 + r && Math.abs(along) < 0.5 + r * 0.7) out.push({ e, r, across });
    };
    if (!this.player.vehicle) check(this.player, PLAYER_CFG.radius);
    for (const z of this.zombies) check(z, ZOMBIE_CFG.radius);
    for (const s of this.soldiers || []) check(s, 0.3);
    return out;
  }

  // Walking into an open window climbs through it. Not with one of them holding on to you, and
  // not if something stands right behind it.
  tryClimb(mx, my) {
    const p = this.player;
    const map = this.map;
    const len = Math.hypot(mx, my);
    if (!len || p.vault) return;
    const r = PLAYER_CFG.radius;
    const px = Math.floor(p.x);
    const py = Math.floor(p.y);
    for (let ty = py - 1; ty <= py + 1; ty++) {
      for (let tx = px - 1; tx <= px + 1; tx++) {
        if (map.get(tx, ty) !== T.WINDOW) continue;
        const o = map.opening(tx, ty);
        if (!o || !o.open || o.broken || o.boards > 0) continue;
        const cx = tx + 0.5;
        const cy = ty + 0.5;
        const across = o.horizontal ? p.y - cy : p.x - cx;
        const along = o.horizontal ? p.x - cx : p.y - cy;
        const into = -(o.horizontal ? my : mx) / len * Math.sign(across);
        if (Math.abs(along) > 0.45 || Math.abs(across) > 0.5 + r + 0.08 || into < 0.6) continue;
        if (this.zombies.some(z => z.grabbing)) {
          if (performance.now() - (this.climbNagAt || 0) > 2500) {
            this.climbNagAt = performance.now();
            this.toast('One has hold of you: shake it off before you climb.');
          }
          return;
        }
        const side = -Math.sign(across);
        const to = o.horizontal ? { x: cx, y: cy + side * (0.5 + r + 0.08) } : { x: cx + side * (0.5 + r + 0.08), y: cy };
        if (map.blocksMove(Math.floor(to.x), Math.floor(to.y))) {
          if (performance.now() - (this.climbNagAt || 0) > 2500) {
            this.climbNagAt = performance.now();
            this.toast('Something is in the way on the other side.');
          }
          return;
        }
        if (p.action) this.cancelAction();
        this.resting = false;
        const dur = p.mode === 'run' ? 0.55 : p.mode === 'sneak' ? 0.9 : 0.7;
        p.vault = { o, fx: p.x, fy: p.y, tx: to.x, ty: to.y, t: 0, dur };
        p.angle = Math.atan2(to.y - p.y, to.x - p.x);
        this.noise.emit(cx, cy, p.mode === 'sneak' ? NOISE.doorSneak : NOISE.door, 'search', { fromPlayer: true });
        return;
      }
    }
  }

  // Partway through a window: you go over the sill and drop down on the other side.
  updateVault(dt) {
    const p = this.player;
    const v = p.vault;
    v.t += dt;
    const k = Math.min(1, v.t / v.dur);
    const e = k * k * (3 - 2 * k);
    p.x = v.fx + (v.tx - v.fx) * e;
    p.y = v.fy + (v.ty - v.fy) * e;
    p.moving = true;
    p.walkPhase += dt * 5;
    if (k >= 1) {
      p.vault = null;
      collideCircle(this.map, p, PLAYER_CFG.radius);
      this.lastOpening = { o: v.o, t: 3 };
    }
  }

  startAction(a) {
    a.t = 0;
    a.tick = 0;
    this.player.action = a;
  }

  cancelAction() {
    this.player.action = null;
  }

  updateAction(dt) {
    const a = this.player.action;
    if (!a) return;
    a.t += dt;
    a.tick -= dt;
    if (a.tick <= 0) {
      if (a.type === 'search') {
        a.tick = 0.7;
        this.noise.emit(this.player.x, this.player.y, NOISE.search, 'search', { fromPlayer: true });
      } else if (a.type === 'radio') {
        a.tick = 0.8;
        Sound.play('click', 0.5);
      } else {
        a.tick = 0.6;
        this.noise.emit(a.o.x + 0.5, a.o.y + 0.5, NOISE.hammer, 'hammer', { fromPlayer: true });
      }
    }
    if (a.t >= a.dur) {
      this.player.action = null;
      if (a.type === 'search') this.finishSearch(a.f);
      else if (a.type === 'radio') this.finishCall();
      else this.finishBoard(a.o);
    }
  }

  finishSearch(f) {
    const got = [];
    const left = [];
    const p = this.player;
    for (const id of f.items) {
      const it = ITEMS[id];
      if (it.kind === 'ammo') {
        const n = randInt(this.rng, it.amount[0], it.amount[1]);
        p.ammo[id] += n;
        got.push(`${n} ${it.name.toLowerCase()}`);
      } else if (it.kind === 'gun' && p.owns(id)) {
        // A second one of the same gun: just take what is in it.
        const n = randInt(this.rng, 1, it.mag);
        p.ammo[it.ammo] += n;
        got.push(`a ${it.name.toLowerCase()} (you take its ${n} ${ITEMS[it.ammo].name.toLowerCase()})`);
      } else if (p.addItem(id)) {
        if (it.kind === 'gun') {
          p.loaded[id] = randInt(this.rng, 2, it.mag);
          got.push(`a ${it.name.toLowerCase()} with ${p.loaded[id]} in it`);
        } else got.push(it.name);
      } else left.push(id);
    }
    f.items = left;
    f.touched = true; // a saved run keeps what is left in it
    f.searched = left.length === 0;
    this.stats.searched++;
    if (got.length) {
      this.toast('Found: ' + listJoin(got) + (left.length ? '. Your bag is full.' : '.'));
      Sound.play('pickup', 1);
    } else if (left.length) this.toast('Your bag is full.');
    else this.toast('Nothing useful.');
  }

  startBoarding() {
    const board = this.targets.board;
    if (!board) {
      this.toast('Stand next to a window or a closed door to board it up.');
      return;
    }
    if (!this.player.has(id => ITEMS[id].kind === 'plank')) {
      this.toast('You need plywood. Try the hardware store.');
      return;
    }
    this.startAction({ type: 'board', o: board.o, dur: 1.8 * this.perk('boardFast', 1), label: 'Boarding up' });
  }

  finishBoard(o) {
    if (o.boards >= 2) return;
    if (o.kind === 'door' && o.open) {
      this.toast('Close the door first.');
      return;
    }
    const id = this.player.takeFirst(it => ITEMS[it].kind === 'plank');
    if (!id) return;
    if (o.kind === 'window') o.open = false; // shut it, then the planks go across
    o.boards++;
    o.hp += 10 * this.perk('boardHp', 1);
    this.toast(o.boards === 2 ? 'Boarded up tight.' : 'Boarded up. A second plank makes it stronger.');
  }

  toggleRest() {
    if (this.resting) {
      this.resting = false;
      return;
    }
    if (this.outbreak && !this.isNight()) {
      this.toast('You can only rest at night.');
      return;
    }
    if (!this.targets.rest) {
      this.toast('Rest on your bed, at home.');
      return;
    }
    this.resting = true;
    this.player.action = null;
    this.toast(this.outbreak
      ? 'You lie down on your bed. Time passes faster. Move to get up.'
      : 'You lie down and wait for it. Time passes faster. Move to get up.');
  }

  // 1, 2 and 3: hold your primary, secondary or melee weapon; the same key again puts it away.
  toggleHand(slot) {
    const p = this.player;
    if (!p[slot]) {
      this.toast({
        primary: 'No primary weapon. It takes a long gun: a shotgun.',
        secondary: 'No secondary weapon. It takes a sidearm: a pistol.',
        melee: 'No melee weapon. It takes a blade or a club: machete, fire axe, steel pipe or kitchen knife.',
      }[slot]);
      return;
    }
    p.hand = p.hand === slot ? null : slot;
    if (p.action) this.cancelAction();
  }

  dropBagItem(i) {
    const p = this.player;
    const id = p.inv[i];
    if (!id) return;
    if (p.vehicle) {
      this.toast('Not while driving.');
      return;
    }
    p.inv[i] = null;
    this.putDown(id, ITEMS[id].kind === 'gun' ? { loaded: 0 } : {});
    Sound.play('search', 0.5);
    this.toast(`You put the ${ITEMS[id].name.toLowerCase()} on the ground.`);
  }

  // Every one of a kind out of the bag onto the ground (three planks at once).
  dropAllOf(id) {
    const p = this.player;
    if (p.vehicle) {
      this.toast('Not while driving.');
      return;
    }
    let n = 0;
    p.inv.forEach((x, i) => {
      if (x !== id) return;
      p.inv[i] = null;
      this.putDown(id, ITEMS[id].kind === 'gun' ? { loaded: 0 } : {});
      n++;
    });
    if (!n) return;
    Sound.play('search', 0.5);
    this.toast(`You put ${n} ${ITEMS[id].name.toLowerCase()} on the ground.`);
  }

  // Take the rounds out of a gun and back into your ammo.
  unloadGun(id) {
    const p = this.player;
    const gun = ITEMS[id];
    const n = p.loaded[id] || 0;
    if (!gun || gun.kind !== 'gun' || !n) return;
    if (p.reload && p.reload.gun === id) p.reload = null;
    p.loaded[id] = 0;
    p.ammo[gun.ammo] = (p.ammo[gun.ammo] || 0) + n;
    Sound.play('reload', 0.8);
    this.toast(`You take ${n} ${ITEMS[gun.ammo].name.toLowerCase()} out of the ${gun.name.toLowerCase()}.`);
  }

  // Reload a gun from its box: it goes in your hand first, since you reload what you hold.
  reloadSlot(slot) {
    const p = this.player;
    const id = p[slot];
    if (!id || ITEMS[id].kind !== 'gun') return;
    if (p.vehicle) {
      this.toast('Not while driving.');
      return;
    }
    if (p.hand !== slot) p.hand = slot;
    this.reloadGun(id);
  }

  // Something you wear, straight onto the ground (not into the bag).
  dropWorn(slot) {
    const p = this.player;
    const id = p.worn[slot];
    if (!id) return;
    if (p.vehicle) {
      this.toast('Not while driving.');
      return;
    }
    const room = this.bagSize({ ...p.worn, [slot]: null });
    if (p.inv.filter(Boolean).length > room) {
      this.toast(`Make room first: without it, your bag holds ${room}.`);
      return;
    }
    p.worn[slot] = null;
    this.fitBag();
    this.putDown(id, {});
    Sound.play('search', 0.6);
    this.toast(`You take off the ${ITEMS[id].name.toLowerCase()} and put it on the ground.`);
  }

  // A weapon from your hand onto the ground (a gun keeps what is loaded in it).
  dropHand(slot) {
    const p = this.player;
    const id = p[slot];
    if (!id) return;
    if (p.vehicle) {
      this.toast('Not while driving.');
      return;
    }
    if (p.action) this.cancelAction();
    p[slot] = null;
    if (p.hand === slot) p.hand = null;
    const gun = ITEMS[id].kind === 'gun';
    this.putDown(id, gun ? { loaded: p.loaded[id] || 0 } : {});
    if (gun) p.loaded[id] = 0;
    Sound.play('search', 0.5);
    this.toast(`You put the ${ITEMS[id].name.toLowerCase()} on the ground.`);
  }

  putDown(id, extra, at = this.player) {
    const a = this.rng() * Math.PI * 2;
    const r = 0.2 + this.rng() * 0.25;
    let x = at.x + Math.cos(a) * r;
    let y = at.y + Math.sin(a) * r;
    if (this.map.blocksMove(Math.floor(x), Math.floor(y))) {
      x = at.x;
      y = at.y;
    }
    this.ground.push({ id, x, y, angle: this.rng() * Math.PI * 2, ...extra });
  }

  // What is on the ground within reach (and not behind a wall), nearest first.
  groundNear() {
    const p = this.player;
    if (p.vehicle || p.dead) return [];
    const out = [];
    this.ground.forEach((g, i) => {
      const d = Math.hypot(g.x - p.x, g.y - p.y);
      if (d < GROUND_REACH && hasLineOfSight(this.map, p.x, p.y, g.x, g.y)) out.push({ g, i, d });
    });
    return out.sort((a, b) => a.d - b.d);
  }

  // Pick something up off the ground. Returns false if there is no room for it.
  takeGround(g, quiet) {
    const p = this.player;
    const it = ITEMS[g.id];
    const name = it.name.toLowerCase();
    let msg;
    if (it.kind === 'ammo') {
      p.ammo[g.id] = (p.ammo[g.id] || 0) + (g.n || 1);
      msg = `You pick up ${g.n || 1} ${name}.`;
    } else if (it.kind === 'gun' && p.owns(g.id)) {
      if (!g.loaded) {
        if (!quiet) this.toast(`You already have a ${name}, and this one is empty.`);
        return false;
      }
      p.ammo[it.ammo] = (p.ammo[it.ammo] || 0) + g.loaded;
      msg = `You already have a ${name}: you take the ${g.loaded} ${ITEMS[it.ammo].name.toLowerCase()} in it.`;
    } else {
      if (!p.addItem(g.id)) {
        if (!quiet) this.toast('Your bag is full. Use or drop something first.');
        return false;
      }
      if (it.kind === 'gun') p.loaded[g.id] = g.loaded || 0;
      msg = `You pick up the ${name}` + (it.kind === 'gun' ? ` (${g.loaded || 0} in it).` : '.');
    }
    this.ground.splice(this.ground.indexOf(g), 1);
    Sound.play('pickup', 0.8);
    if (!quiet) this.toast(msg);
    return true;
  }

  takeAllGround() {
    let n = 0;
    let full = false;
    for (const { g } of this.groundNear()) {
      if (this.takeGround(g, true)) n++;
      else full = true;
    }
    this.toast(n ? `You pick up ${n} thing${n > 1 ? 's' : ''}.` + (full ? ' The rest does not fit.' : '') : 'Nothing fits in your bag.');
  }

  // Use what is in the bag: only from the bag itself (G), never from a hotkey.
  useBagItem(i) {
    const p = this.player;
    const id = p.inv[i];
    if (!id) {
      this.toast('That bag pocket is empty.');
      return;
    }
    const it = ITEMS[id];
    const heal = amount => { p.hp = Math.min(p.maxHp, p.hp + amount * this.perk('heal', 1)); };
    switch (it.kind) {
      case 'food':
        p.hunger = Math.max(0, p.hunger - it.food);
        this.toast(`You ate the ${it.name.toLowerCase()}.`);
        break;
      case 'water':
        p.thirst = Math.max(0, p.thirst - it.water);
        this.toast('You drank some water.');
        break;
      case 'heal': heal(it.heal); this.toast('You bandaged yourself.'); break;
      case 'medicine': heal(it.heal); this.toast('You took the paracetamol.'); break;
      case 'clothes': this.wear(i); return;
      case 'throw': this.throwItem(i); return;
      case 'flare': this.fireFlare(i); return;
      case 'fuel': if (this.refuel(it)) p.inv[i] = null; return;
      case 'weapon': case 'gun': {
        if (p.vehicle) {
          this.toast('Not while driving.');
          return;
        }
        const old = p[it.slot];
        p.swapIn(i);
        this.toast(`${it.name} in hand` + (old ? `; the ${ITEMS[old].name.toLowerCase()} goes in your bag.` : '.'));
        return;
      }
      default: this.toast(`${it.name}: ${it.desc}`); return;
    }
    p.inv[i] = null;
  }

  attack() {
    const p = this.player;
    if (p.attackCd > 0 || p.dead || p.bashT > 0) return;
    const weapon = p.meleeInHand();
    // Sneaking up behind one that has not seen you, knife in hand: a silent kill.
    if (weapon === 'knife' && p.mode === 'sneak') {
      const z = this.takedownTarget();
      if (z) return this.takedown(z);
    }
    p.attackCd = 0.45;
    if (p.action) this.cancelAction();
    // Your role can make it hit harder (a mason's arms, a scout ranger's blade) or knock them down longer.
    const blade = weapon === 'machete' || weapon === 'knife';
    const heavy = weapon === 'axe' || weapon === 'pipe';
    const dmg = weapon ? ITEMS[weapon].dmg + this.perk('melee', 0) + (blade ? this.perk('blade', 0) : 0) : 0;
    const reach = weapon ? 1.5 : 1.15;
    let hits = 0;
    for (const z of this.zombies) {
      if (z.dead) continue;
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > reach) continue;
      if (d > 0.55 && Math.abs(angleDiff(Math.atan2(dy, dx), p.angle)) > 1.1) continue;
      hits++;
      const ux = d > 1e-6 ? dx / d : Math.cos(p.angle);
      const uy = d > 1e-6 ? dy / d : Math.sin(p.angle);
      this.damageZombie(z, dmg, ux, uy, weapon ? ITEMS[weapon].knock || 0.7 : 0.7, weapon ? (ITEMS[weapon].stun || 0.7) * (heavy ? this.perk('heavy', 1) : 1) : 1.3);
    }
    this.swings.push({ x: p.x, y: p.y, angle: p.angle, reach, t: 0, weapon });
    this.noise.emit(p.x, p.y, weapon ? ITEMS[weapon].noise : NOISE.shove, 'strike', { fromPlayer: true });
    if (hits) Sound.play('hit', 1);
  }

  // The nearest one in reach in front of you that has not seen you, with its back to you.
  takedownTarget() {
    const p = this.player;
    let best = null;
    let bd = TAKEDOWN.reach;
    for (const z of this.zombies) {
      if (z.dead || z.seesPlayer || z.grabbing) continue;
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > bd) continue;
      if (d > 0.55 && Math.abs(angleDiff(Math.atan2(dy, dx), p.angle)) > 1.1) continue;
      if (Math.abs(angleDiff(Math.atan2(-dy, -dx), z.angle)) < TAKEDOWN.behind) continue;
      best = z;
      bd = d;
    }
    return best;
  }

  // A hand over its mouth and one stab: it goes down at once, and no other hears a thing.
  takedown(z) {
    const p = this.player;
    if (p.action) this.cancelAction();
    p.attackCd = TAKEDOWN.time;
    p.takedownT = TAKEDOWN.time;
    p.angle = Math.atan2(z.y - p.y, z.x - p.x);
    z.hp = 0;
    z.dead = true;
    z.deadT = 0;
    z.fallAngle = p.angle;
    z.grabbing = false;
    z.bashing = null;
    this.stats.kills++;
    Sound.play('hit', 0.35);
    if (!this.silentTold) {
      this.silentTold = true;
      this.toast('Silent kill. None of them heard it.');
    }
  }

  // What V does with what is in your hand: a long gun's stock, a pistol-whip, or a shove.
  bashKind() {
    const gun = this.player.gunInHand();
    if (gun) return ITEMS[gun].long ? 'butt' : 'whip';
    return 'shove';
  }

  // V: hit them back, up close, without a shot. Quicker than a swing; it stops a reload.
  bash() {
    const p = this.player;
    if (p.dead || p.vehicle || p.bashCd > 0 || p.attackCd > 0) return;
    const kind = this.bashKind();
    const b = BASH[kind];
    p.reload = null;
    if (p.action) this.cancelAction();
    p.bashKind = kind;
    p.bashT = BASH.time;
    p.bashCd = BASH.wait;
    let hits = 0;
    for (const z of this.zombies) {
      if (z.dead) continue;
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > BASH.reach) continue;
      if (d > 0.55 && Math.abs(angleDiff(Math.atan2(dy, dx), p.angle)) > BASH.arc) continue;
      hits++;
      const ux = d > 1e-6 ? dx / d : Math.cos(p.angle);
      const uy = d > 1e-6 ? dy / d : Math.sin(p.angle);
      this.damageZombie(z, b.dmg, ux, uy, b.knock, b.stun);
    }
    this.noise.emit(p.x, p.y, b.noise, 'strike', { fromPlayer: true });
    if (hits) Sound.play('hit', kind === 'shove' ? 0.6 : 0.9);
  }

  damageZombie(z, dmg, ux, uy, push, stun) {
    z.hp -= dmg;
    z.hitDir = Math.atan2(uy, ux); // which way it was hit, and how many times: the drawing staggers it
    z.hitN = (z.hitN || 0) + 1;
    z.stunT = Math.max(z.stunT, stun);
    z.grabbing = false;
    z.bashing = null;
    moveEntity(this.map, z, ux * push, uy * push, ZOMBIE_CFG.radius);
    if (z.hp <= 0 && !z.dead) {
      z.dead = true;
      z.deadT = 0;
      z.fallAngle = Math.atan2(uy, ux);
      this.stats.kills++;
    }
  }

  // ------------------------------------------------------------ guns

  fire(id) {
    const p = this.player;
    const gun = ITEMS[id];
    if (p.dead || p.fireCd > 0 || p.bashT > 0) return; // not in the middle of a bash
    if (p.reload) {
      if (gun.perShell && p.loaded[id] > 0) p.reload = null; // stop loading shells and shoot
      else return;
    }
    if (p.action) this.cancelAction();
    if (p.loaded[id] <= 0) {
      if (p.ammo[gun.ammo] > 0) this.reloadGun(id);
      else {
        p.fireCd = 0.3;
        Sound.play('dry', 1);
        this.toast(`Click. No ${ITEMS[gun.ammo].name.toLowerCase()} left.`);
      }
      return;
    }
    p.loaded[id]--;
    p.fireCd = gun.rate;
    p.recoilT = 0.16;
    if (gun.perShell) p.pumpPending = true;
    this.muzzle = 1;
    const mx = p.x + Math.cos(p.angle) * gun.muzzle;
    const my = p.y + Math.sin(p.angle) * gun.muzzle;
    let hits = 0;
    for (let i = 0; i < gun.pellets; i++) {
      const a = p.angle + (this.rng() - 0.5) * 2 * gun.spread * this.perk('aim', 1);
      const hit = this.traceShot(p.x, p.y, a, gun.range);
      this.shots.push({ x0: mx, y0: my, x1: hit.x, y1: hit.y, angle: a, t: 0, gun: id, first: i === 0,
        what: hit.zombie ? 'zombie' : hit.wall ? 'wall' : null });
      if (hit.zombie) {
        hits++;
        this.damageZombie(hit.zombie, gun.dmg, Math.cos(a), Math.sin(a), 0.22, 0.35);
      }
    }
    this.noise.emit(p.x, p.y, NOISE.gunshot, id === 'shotgun' ? 'shotgun' : 'gunshot', { fromPlayer: true });
    if (hits) Sound.play('hit', 0.6);
  }

  // Where a shot from (x0, y0) at angle a stops: the first zombie, or a wall, door, car or tree.
  // Glass in its way breaks.
  traceShot(x0, y0, a, range) {
    const map = this.map;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    let end = range;
    let wall = false;
    const glass = [];
    let lx = Math.floor(x0);
    let ly = Math.floor(y0);
    for (let d = 0.05; d <= range; d += 0.05) {
      const tx = Math.floor(x0 + ux * d);
      const ty = Math.floor(y0 + uy * d);
      if (tx === lx && ty === ly) continue;
      lx = tx;
      ly = ty;
      const t = map.get(tx, ty);
      // Barriers and sandbags are waist high: shots fly over them.
      let stop = t === T.WALL || t === T.TREE || t === T.JUNGLE || t === T.VEHICLE;
      if (t === T.DOOR || t === T.WINDOW) {
        const o = map.opening(tx, ty);
        if (o.boards > 0 || (o.kind === 'door' && !o.open && !o.broken)) stop = true;
        else if (o.kind === 'window' && !o.broken) glass.push({ o, d });
      }
      if (stop) {
        end = d;
        wall = true;
        break;
      }
    }
    let zombie = null;
    for (const z of this.zombies) {
      if (z.dead) continue;
      const dx = z.x - x0;
      const dy = z.y - y0;
      const along = dx * ux + dy * uy;
      if (along < 0.2 || along > end) continue;
      if (Math.abs(dx * uy - dy * ux) > ZOMBIE_CFG.radius + 0.06) continue;
      end = along;
      zombie = z;
      wall = false;
    }
    for (const g of glass) if (g.d < end) this.breakOpening(g.o);
    return { x: x0 + ux * end, y: y0 + uy * end, zombie, wall };
  }

  reloadGun(id) {
    const p = this.player;
    const gun = ITEMS[id];
    if (p.reload) return;
    if (p.loaded[id] >= gun.mag) {
      this.toast(`The ${gun.name.toLowerCase()} is full.`);
      return;
    }
    if (p.ammo[gun.ammo] <= 0) {
      Sound.play('dry', 1);
      this.toast(`No ${ITEMS[gun.ammo].name.toLowerCase()} left.`);
      return;
    }
    if (p.action) this.cancelAction();
    p.reload = { gun: id, t: 0, dur: gun.reload * this.perk('reload', 1) };
  }

  // A pistol reloads all at once; a shotgun one shell at a time. You can walk while reloading.
  updateReload(dt) {
    const p = this.player;
    const r = p.reload;
    if (!r) return;
    if (p.gunInHand() !== r.gun) {
      p.reload = null;
      return;
    }
    r.t += dt;
    if (r.t < r.dur) return;
    const gun = ITEMS[r.gun];
    const n = gun.perShell ? 1 : Math.min(gun.mag - p.loaded[r.gun], p.ammo[gun.ammo]);
    p.loaded[r.gun] += n;
    p.ammo[gun.ammo] -= n;
    this.noise.emit(p.x, p.y, NOISE.reload, 'reload', { fromPlayer: true });
    if (gun.perShell && p.loaded[r.gun] < gun.mag && p.ammo[gun.ammo] > 0) r.t = 0;
    else p.reload = null;
  }

  throwItem(slot = -1) {
    const p = this.player;
    if (p.vehicle) {
      this.toast('Not while driving.');
      return;
    }
    const isThrow = id => id && ITEMS[id].kind === 'throw';
    if (slot < 0) slot = p.inv.findIndex(isThrow);
    if (slot < 0) {
      this.toast('Nothing to throw. Empty bottles work.');
      return;
    }
    const id = p.inv[slot];
    p.inv[slot] = null;
    // Toward the mouse; on a touch screen toward where you last tapped, or else straight ahead.
    const aimed = !Input.touch || performance.now() < Input.aimUntil;
    const m = this.renderer && aimed ? this.renderer.screenToWorld(Input.mouse.x, Input.mouse.y)
      : { x: p.x + Math.cos(p.angle) * 7, y: p.y + Math.sin(p.angle) * 7 };
    let dx = m.x - p.x;
    let dy = m.y - p.y;
    let d = Math.hypot(dx, dy);
    if (d < 1) {
      dx = Math.cos(p.angle);
      dy = Math.sin(p.angle);
      d = 1;
    }
    const dist = Math.min(d, 9);
    this.projectiles.push({
      id, x: p.x, y: p.y, sx: p.x, sy: p.y,
      ux: dx / d, uy: dy / d, dist, travelled: 0, spin: 0, done: false,
    });
    p.throwT = 0.35;
    Sound.play('throw', 1);
  }

  updateProjectiles(dt) {
    for (const pr of this.projectiles) {
      const step = 13 * dt;
      const nx = pr.x + pr.ux * step;
      const ny = pr.y + pr.uy * step;
      const tx = Math.floor(nx);
      const ty = Math.floor(ny);
      let stop = false;
      if (tx !== Math.floor(pr.x) || ty !== Math.floor(pr.y)) {
        const t = this.map.get(tx, ty);
        if (t === T.WINDOW) {
          const o = this.map.opening(tx, ty);
          if (o.boards > 0) stop = true;
          else if (!o.broken) {
            this.breakOpening(o);
            stop = true;
          }
        } else if (t === T.WALL || t === T.JUNGLE || t === T.TREE || t === T.BARRIER || t === T.VEHICLE) {
          stop = true;
        } else if (t === T.DOOR && this.map.opening(tx, ty).isClosed()) {
          stop = true;
        }
      }
      pr.spin += dt * 14;
      if (stop) {
        this.landProjectile(pr, pr.x, pr.y);
        continue;
      }
      pr.x = nx;
      pr.y = ny;
      pr.travelled += step;
      if (pr.travelled >= pr.dist) this.landProjectile(pr, pr.sx + pr.ux * pr.dist, pr.sy + pr.uy * pr.dist);
    }
    this.projectiles = this.projectiles.filter(pr => !pr.done);
  }

  landProjectile(pr, x, y) {
    pr.done = true;
    if (pr.id === 'bottle') this.noise.emit(x, y, NOISE.shatter, 'shatter');
    else this.fuses.push({ x, y, t: 1.2, bangs: 6, flash: 0, done: false });
  }

  updateFuses(dt) {
    for (const f of this.fuses) {
      f.t -= dt;
      f.flash = Math.max(0, f.flash - dt);
      if (f.t > 0) continue;
      if (f.bangs > 0) {
        f.bangs--;
        f.t = 0.22 + this.rng() * 0.25;
        f.flash = 0.12;
        this.noise.emit(f.x + (this.rng() - 0.5) * 0.4, f.y + (this.rng() - 0.5) * 0.4, NOISE.firecracker, 'bang');
      } else {
        f.done = true;
      }
    }
    this.fuses = this.fuses.filter(f => !f.done);
  }

  breakOpening(o) {
    o.boards = 0;
    o.hp = 0;
    o.broken = true;
    if (o.kind === 'door') o.open = true;
    this.noise.emit(o.x + 0.5, o.y + 0.5, o.kind === 'door' ? NOISE.doorBreak : NOISE.windowBreak, 'break');
    if (o.building === this.home.id) {
      this.toast(o.kind === 'door' ? 'They broke through the door!' : 'A window just gave way!');
    }
  }

  hurtPlayer(amount) {
    const p = this.player;
    if (p.dead || this.demo) return; // the trailer's hero does not get hurt
    p.hp -= amount;
    this.hurtFlash = Math.min(1, this.hurtFlash + amount / 8);
    this.resting = false;
    if (p.action) this.cancelAction();
    if (p.hurtCd <= 0) {
      p.hurtCd = 1.1;
      this.noise.emit(p.x, p.y, NOISE.hurt, 'hurt', { fromPlayer: true });
    }
    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true;
      this.endGame(this.isNight() ? 'They found you in the dark.' : 'They got you.');
    }
  }

  // ------------------------------------------------------------ eating, drinking, clothes

  // Your hunger and thirst climb with the hours; at the top they wear your health down.
  updateNeeds(gameMin) {
    const p = this.player;
    if (p.dead) return;
    const h = gameMin / 60;
    p.hunger = Math.min(100, p.hunger + NEEDS.hunger * h * this.perk('needs', 1));
    p.thirst = Math.min(100, p.thirst + NEEDS.thirst * h * this.perk('needs', 1));
    for (const [need, what] of [['hunger', 'hungry'], ['thirst', 'thirsty']]) {
      const told = need + 'Told';
      if (p[need] >= NEEDS.warn && !p[told]) {
        p[told] = true;
        this.toast(`You are getting ${what}. Open your bag (${Input.touch ? 'BAG' : Keys.label('g')}) to ${need === 'hunger' ? 'eat' : 'drink'}.`);
      } else if (p[need] < NEEDS.warn - 15) p[told] = false;
    }
    let dmg = 0;
    if (p.hunger >= 100) dmg += NEEDS.starve;
    if (p.thirst >= 100) dmg += NEEDS.parched;
    if (!dmg) return;
    p.hp -= dmg * h;
    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true;
      this.endGame(p.thirst >= 100 ? 'You went too long without water.' : 'You went too long without food.');
    }
  }

  // Put on clothes (or a backpack) from the bag. Clothes you found and had on go back in the bag in
  // their place. A smaller backpack than the one you have on only goes on if what you carry still fits.
  wear(i) {
    const p = this.player;
    const id = p.inv[i];
    const it = ITEMS[id];
    if (p.vehicle) {
      this.toast('Not while driving.');
      return;
    }
    const slot = it.wearSlot;
    const old = p.worn[slot];
    const room = this.bagSize({ ...p.worn, [slot]: id });
    if (p.inv.filter(Boolean).length - 1 + (old ? 1 : 0) > room) {
      this.toast(`Your bag would only hold ${room} then. Make room first.`);
      return;
    }
    p.worn[slot] = id;
    p.inv[i] = old;
    this.fitBag();
    Sound.play('search', 0.6);
    let more = old ? ` The ${ITEMS[old].name.toLowerCase()} goes in your bag.` : '';
    if (it.pack || (it.stats && it.stats.pockets) || (old && ITEMS[old].pack)) more += ` Your bag holds ${p.inv.length} now.`;
    this.toast(`You put on the ${it.name.toLowerCase()}.` + more);
  }

  // Swap two bag boxes (dragging one onto the other).
  moveBagItem(i, j) {
    const p = this.player;
    if (!(i >= 0 && j >= 0 && i < p.inv.length && j < p.inv.length) || i === j || !p.inv[i]) return;
    [p.inv[i], p.inv[j]] = [p.inv[j], p.inv[i]];
  }

  // A weapon from its hand slot into the bag (a gun keeps what is loaded in it).
  stowHand(slot) {
    const p = this.player;
    const id = p[slot];
    if (!id) return;
    const i = p.inv.indexOf(null);
    if (i < 0) {
      this.toast('Your bag is full.');
      return;
    }
    if (p.action) this.cancelAction();
    if (p.reload && p.hand === slot) p.reload = null;
    p.inv[i] = id;
    p[slot] = null;
    if (p.hand === slot) p.hand = null;
    Sound.play('search', 0.4);
    this.toast(`You put the ${ITEMS[id].name.toLowerCase()} in your bag.`);
  }

  // Take off something you found and put on: it goes back in the bag, and you have your own on again.
  takeOff(slot) {
    const p = this.player;
    const id = p.worn[slot];
    if (!id) return;
    const room = this.bagSize({ ...p.worn, [slot]: null });
    if (p.inv.filter(Boolean).length + 1 > room) {
      this.toast(room >= p.inv.length ? 'Your bag is full.' : `Make room first: without it, your bag holds ${room}.`);
      return;
    }
    p.worn[slot] = null;
    this.fitBag();
    p.inv[p.inv.indexOf(null)] = id;
    Sound.play('search', 0.6);
    this.toast(`You take off the ${ITEMS[id].name.toLowerCase()}.`);
  }

  // ------------------------------------------------------------ roles, perks, what you wear

  // What your role changes (see ROLES): d when it changes nothing.
  perk(k, d) {
    const v = this.player && this.player.perks ? this.player.perks[k] : undefined;
    return v === undefined ? d : v;
  }

  // Pick a role. Police and military need the die to come up 4 or more; otherwise you get one of
  // the everyday roles at random. What you got is kept in roleRoll for the screen that shows it.
  rollRole(wanted) {
    const want = ROLES[wanted] ? wanted : 'carpenter';
    let got = want;
    let face = 0;
    if (ROLES[want].force) {
      face = 1 + Math.floor(Math.random() * 6);
      if (face < 4) {
        const everyday = Object.keys(ROLES).filter(k => !ROLES[k].force);
        got = everyday[Math.floor(Math.random() * everyday.length)];
      }
    }
    this.roleRoll = { wanted: want, got, face };
    this.applyRole(got);
  }

  // Start as role id: its perks, its health, and its kit (clothes and packs on, guns loaded).
  applyRole(id) {
    const r = ROLES[id];
    const p = this.player;
    if (!r) return;
    p.role = id;
    p.perks = r.perk || {};
    p.maxHp = PLAYER_CFG.maxHp + (p.perks.hp || 0);
    p.hp = p.maxHp;
    for (const k of r.kit) if (ITEMS[k].kind === 'clothes') p.worn[ITEMS[k].wearSlot] = k;
    this.fitBag();
    for (const k of r.kit) {
      const it = ITEMS[k];
      if (it.kind === 'clothes') continue;
      p.addItem(k);
      if (it.kind === 'gun') p.loaded[k] = it.mag;
    }
    for (const [k, n] of Object.entries(r.ammo || {})) p.ammo[k] = (p.ammo[k] || 0) + n;
    p.hand = null; // it is all put away to begin with
    this.outfit = null;
  }

  // How many things the bag holds: six, more with a backpack, pockets, or a mason's back.
  bagSize(worn = this.player.worn) {
    let n = BAG_SIZE + this.perk('bag', 0);
    for (const id of Object.values(worn)) {
      if (!id) continue;
      n += (ITEMS[id].pack || 0) + ((ITEMS[id].stats && ITEMS[id].stats.pockets) || 0);
    }
    return n;
  }

  // Make the bag as big as it should be. Smaller: what you carry moves up into the slots left.
  fitBag() {
    const p = this.player;
    const n = this.bagSize();
    if (p.inv.length < n) {
      while (p.inv.length < n) p.inv.push(null);
    } else if (p.inv.length > n) {
      const items = p.inv.filter(Boolean);
      p.inv = new Array(n).fill(null);
      items.forEach((id, i) => {
        if (i < n) p.inv[i] = id;
        else this.putDown(id, ITEMS[id].kind === 'gun' ? { loaded: 0 } : {});
      });
    }
  }

  // What your clothes keep off you, all added up: scratches and bites (percent), how much they
  // slow you down, and pockets. Your own clothes from the character editor count where nothing
  // you found is on instead.
  defense() {
    const p = this.player;
    const look = PlayerLook.look;
    const own = {
      head: look.hairStyle === 'cap' ? OWN_CLOTHES_STATS.cap : null,
      top: look.jacket && look.jacket !== 'none' ? OWN_CLOTHES_STATS[look.jacket] : null,
      shirt: OWN_CLOTHES_STATS.shirt,
      legs: look.pants === 'long' ? OWN_CLOTHES_STATS.long : null,
      vest: null,
      back: null,
      headgear: null,
      leggear: null,
      wrist: null,
    };
    const d = { scratch: 0, bite: 0, slow: 0, pockets: 0, light: 0 };
    for (const slot of Object.keys(own)) {
      const id = p.worn[slot];
      const st = id ? ITEMS[id].stats : own[slot];
      if (!st) continue;
      for (const k of Object.keys(d)) d[k] += st[k] || 0;
    }
    d.scratch = Math.min(DEFENSE_MAX, d.scratch);
    d.bite = Math.min(DEFENSE_MAX, d.bite);
    return d;
  }

  // A bite from the one holding you (z): it hurts, less through thick clothes.
  bitePlayer(z) {
    const p = this.player;
    if (p.dead || this.demo) return;
    const def = this.defense();
    this.hurtPlayer(ZOMBIE_CFG.bite * (1 - def.bite / 100));
    this.fx.push({ kind: 'blood', x: p.x, y: p.y, angle: Math.atan2(p.y - z.y, p.x - z.x) });
    if (!p.bitTold) {
      p.bitTold = true;
      this.toast(def.bite >= 20 ? 'It bit you. Your clothes took some of it.' : 'It bit you! Thick clothes keep some of a bite off.');
    }
  }

  // What you look like: your character, with any clothes you found on top.
  outfitColors() {
    const p = this.player;
    const key = Object.values(p.worn).join('|');
    if (!this.outfit || this.outfit.base !== PlayerLook.look || this.outfit.key !== key) {
      const look = { ...PlayerLook.look };
      for (const id of Object.values(p.worn)) if (id) Object.assign(look, ITEMS[id].wear);
      const colors = lookColors(look);
      const pack = p.worn.back && ITEMS[p.worn.back];
      colors.pack = pack ? pack.color : null; // a backpack, drawn on your back
      colors.packSize = pack ? pack.pack : 0;
      colors.gear = { head: p.worn.headgear, leg: p.worn.leggear, watch: p.worn.wrist }; // drawn over the rest
      this.outfit = { base: PlayerLook.look, key, colors };
    }
    return this.outfit.colors;
  }

  // The time as you know it: exact with a watch on, only the part of the day without one.
  clockText() {
    return this.player.worn.wrist ? formatClock(this.clock) : this.phaseLabel();
  }

  // Your flashlight's beam: how far (m) and how wide (radians either side). A headlamp does better.
  flashBeam() {
    return this.defense().light ? { range: 17, spread: 0.44 } : { range: 13, spread: 0.34 };
  }

  endGame(reason) {
    if (this.state === 'over') return;
    this.state = 'over';
    this.endReason = reason;
    this.resting = false;
    if (this.day > this.best) {
      this.best = this.day;
      saveBest(this.day);
    }
  }

  // Called for every sound: plays it, and keeps track of noise made near the house.
  onNoise(x, y, radius, source, opts) {
    const dHome = Math.hypot(x - this.homeCenter.x, y - this.homeCenter.y);
    if (source !== 'groan' && dHome < 14) this.homeHeat += radius * (this.isNight() ? 0.2 : 0.5);
    if (this.resting && dHome < 12 && ['bash', 'break', 'bang', 'shatter', 'snarl'].includes(source)) {
      this.resting = false;
      this.toast('Something is at the house.');
    }
    const p = this.player;
    const d = Math.hypot(x - p.x, y - p.y);
    // The dead are heard further than they can hear: you know they are there before you see them.
    const voice = source === 'groan' || source === 'growl' || source === 'snarl';
    let vol = opts.fromPlayer ? 1 : clamp(1 - d / (voice ? 24 : radius + 12), 0, 1);
    if (!opts.fromPlayer && vol > 0 && !hasLineOfSight(this.map, p.x, p.y, x, y)) vol *= 0.6;
    if (vol > 0.02) Sound.play(source, vol, clamp((x - p.x) / 14, -0.8, 0.8), opts.from ? opts.from.tone : undefined);
  }

  toast(text) {
    text = keyify(text); // {e} -> the key you chose
    const last = this.toasts[this.toasts.length - 1];
    if (last && last.text === text) {
      last.t = 0;
      return;
    }
    this.toasts.push({ text, t: 0, life: 4 });
    if (this.toasts.length > 4) this.toasts.shift();
  }
}
