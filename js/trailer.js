'use strict';
// The trailer on the start screen: short scenes played with the real game beside the start panel
// (your character, the dead, soldiers, a car, the helicopter), with a line of text for each, then
// round again. It plays in the town that is already loaded and changes it freely: pressing Start
// builds a fresh one.

const Trailer = {
  on: false,
  shot: -1,
  t: 0,
  el: null,
  spots: null,
  film: false, // true while it is being saved as a video: the whole frame, no start panel beside it

  // The scenes, in order. Each sets the stage once (setup) and moves things along (step).
  shots: [
    { len: 7, clock: 6 * 60 + 40, day: 1, kicker: 'Day 1 · 06:40', line: 'A quiet morning.', setup: 'morning' },
    { len: 6.5, clock: 11 * 60, day: 1, kicker: 'Day 1 · 11:00', line: 'Soldiers set up checkpoints.', sub: 'They keep ammo crates.', setup: 'checkpoint' },
    { len: 7.5, clock: 14 * 60 + 20, day: 1, kicker: 'Day 1 · 2:20 pm', line: 'Then it reaches town.', setup: 'horde' },
    { len: 7.5, clock: 16 * 60 + 40, day: 1, kicker: 'Day 1 · 4:40 pm', line: 'Gunfire draws more of them.', setup: 'fight' },
    { len: 8, clock: 22 * 60, day: 1, kicker: 'Day 1 · 10:00 pm', line: 'They see you. They hear you.', sub: 'Board up. Keep the light low.', setup: 'night' },
    { len: 7, clock: 19 * 60 + 10, day: 2, kicker: 'Day 2 · 7:10 pm', line: 'Find a way across town.', setup: 'drive' },
    { len: 8.5, clock: 6 * 60 + 50, day: 3, kicker: 'Day 3 · 06:50', line: 'Reach the evacuation camp.', sub: 'Radio for rescue. Fire the flare. Hold on.', setup: 'camp' },
    { len: 5, title: true },
  ],

  // Start (or restart) on the start screen.
  begin(game) {
    if (this.on) return;
    this.on = true;
    this.game = game;
    this.spots = this.findSpots(game);
    this.shot = -1;
    this.t = 0;
    this.makeEl();
    if (!this.film) this.el.classList.remove('hidden');
    this.next();
  },

  // Leaving the start screen: the camera goes back to following you.
  stop() {
    if (!this.on) return;
    this.on = false;
    const g = this.game;
    g.demo = false;
    if (g.renderer) g.renderer.free = null;
    if (this.el) this.el.classList.add('hidden');
  },

  makeEl() {
    if (this.el) return;
    const d = document.createElement('div');
    d.id = 'trailer';
    d.className = 'hidden';
    d.innerHTML = '<div class="tr-fade"></div><div class="tr-cap"><p class="tr-kicker"></p><h2 class="tr-line"></h2><p class="tr-sub"></p></div>'
      + '<div class="tr-title"><b>FilZ</b><span>Get out alive.</span></div><div class="tr-bar"><i></i></div>';
    document.body.appendChild(d);
    this.el = d;
  },

  // Where the scenes happen, found once in the town that is loaded.
  findSpots(game) {
    const map = game.map;
    const road = this.findRoad(map, game.homeCenter);
    const cps = (game.checkpoints || []).slice().sort((a, b) =>
      Math.hypot(a.x - game.homeCenter.x, a.y - game.homeCenter.y) - Math.hypot(b.x - game.homeCenter.x, b.y - game.homeCenter.y));
    const cars = map.vehicles.filter(v => v.hp > 0);
    const car = cars.find(v => v.kind === 'jeepney') || cars.find(v => v.kind === 'car') || cars[0] || null;
    return { road, cp: cps[0] || null, car, carHome: car ? { cx: car.cx, cy: car.cy, angle: car.angle } : null };
  },

  // A long straight street, at least three tiles wide, not too far from home.
  findRoad(map, near) {
    const S = map.w;
    const isRoad = (x, y) => {
      const t = map.get(x, y);
      return t === T.ROAD || t === T.VEHICLE;
    };
    let best = null;
    const consider = (x0, y0, dx, dy, len) => {
      if (len < 50) return;
      const mx = x0 + (dx * len) / 2;
      const my = y0 + (dy * len) / 2;
      const d = Math.hypot(mx - near.x, my - near.y);
      const score = Math.min(len, 140) - d * 0.12;
      if (!best || score > best.score) best = { x0: x0 + 0.5, y0: y0 + 0.5, dx, dy, len: Math.min(len, 140), score };
    };
    for (let y = 2; y < S - 2; y += 1) {
      let run = 0;
      for (let x = 0; x <= S; x++) {
        if (x < S && isRoad(x, y) && isRoad(x, y - 1) && isRoad(x, y + 1)) run++;
        else {
          consider(x - run, y, 1, 0, run);
          run = 0;
        }
      }
    }
    for (let x = 2; x < S - 2; x += 1) {
      let run = 0;
      for (let y = 0; y <= S; y++) {
        if (y < S && isRoad(x, y) && isRoad(x - 1, y) && isRoad(x + 1, y)) run++;
        else {
          consider(x, y - run, 0, 1, run);
          run = 0;
        }
      }
    }
    return best;
  },

  next() {
    this.shot = (this.shot + 1) % this.shots.length;
    this.t = 0;
    const s = this.shots[this.shot];
    const g = this.game;
    g.demo = true;
    // A clean stage: nobody from the last scene, nothing in hand, on foot.
    g.zombies = [];
    g.shots = [];
    g.swings = [];
    g.projectiles = [];
    g.fx = [];
    g.toasts = [];
    const p = g.player;
    if (p.vehicle) this.parkCar();
    p.vehicle = null;
    p.hp = PLAYER_CFG.maxHp;
    p.dead = false;
    p.flashlight = false;
    p.hand = null;
    p.aiming = false;
    p.moving = false;
    p.mode = 'walk';
    p.reload = null;
    if (g.camp) g.camp.heli = null;
    if (!s.title) {
      g.clock = s.clock;
      g.day = s.day;
      const ok = this.setups[s.setup].call(this, g, s);
      if (ok === false) return this.next(); // this town has no place for it
    }
    this.caption(s);
  },

  caption(s) {
    const el = this.el;
    el.classList.toggle('title', !!s.title);
    el.querySelector('.tr-kicker').textContent = s.kicker || '';
    el.querySelector('.tr-line').textContent = s.line || '';
    el.querySelector('.tr-sub').textContent = s.sub || '';
    el.querySelector('.tr-cap').classList.remove('in');
    // Let the text come in a moment after the picture.
    clearTimeout(this.capT);
    this.capT = setTimeout(() => el.querySelector('.tr-cap').classList.add('in'), 500);
  },

  // Every frame on the start screen.
  tick(dt) {
    if (!this.on) return;
    const s = this.shots[this.shot];
    this.t += dt;
    const g = this.game;
    if (!s.title) {
      const step = this.steps[s.setup];
      if (step) step.call(this, g, dt, this.t / s.len);
      this.world(g, dt);
    }
    // Fade in and out of black between scenes.
    const fadeIn = clamp(1 - this.t / 0.6, 0, 1);
    const fadeOut = clamp(1 - (s.len - this.t) / 0.6, 0, 1);
    this.el.querySelector('.tr-fade').style.opacity = s.title ? 1 : Math.max(fadeIn, fadeOut).toFixed(3);
    this.el.querySelector('.tr-bar i').style.width = ((this.shot + Math.min(1, this.t / s.len)) / this.shots.length * 100).toFixed(2) + '%';
    // The words leave with the picture, so the next scene's words never flash up at the cut.
    if (!s.title && s.len - this.t < 0.7) this.el.querySelector('.tr-cap').classList.remove('in');
    if (this.t >= s.len) this.next();
  },

  // The world goes on around the scene: the dead walk, soldiers fight, shots fly.
  world(g, dt) {
    const p = g.player;
    p.fireCd = Math.max(0, p.fireCd - dt);
    p.attackCd = Math.max(0, p.attackCd - dt);
    p.recoilT = Math.max(0, (p.recoilT || 0) - dt);
    for (const z of g.zombies) z.update(dt, g);
    g.separate();
    if (g.soldiers) g.updateSoldiers(dt);
    g.vehicleContacts(dt);
    for (const s of g.swings) s.t += dt;
    g.swings = g.swings.filter(s => s.t < 0.18);
    for (const s of g.shots) s.t += dt;
    g.shots = g.shots.filter(s => s.t < 0.5);
    g.muzzle = Math.max(0, g.muzzle - dt * 10);
    g.zombies = g.zombies.filter(z => !z.dead || z.deadT < 30);
    g.toasts = [];
    g.hurtFlash = 0;
  },

  // Point the camera at (x, y), shifted so it sits in the middle of the part beside the panel.
  look(x, y, zoom, snap) {
    const r = this.game.renderer;
    const panel = this.film ? null : document.querySelector('.overlay.side .start-card');
    const pw = panel && window.innerWidth > 700 ? panel.getBoundingClientRect().width : 0;
    const s = TILE * r.baseZoom * zoom;
    const off = pw / 2 / s;
    const lift = (r.cssH * 0.09) / s; // a little above the middle: the words are below
    r.free = { x: x - off, y: y + lift, zoom, snap: !!snap };
  },

  // Walk someone (you) toward (tx, ty) at a walking pace; true once there.
  walk(p, tx, ty, speed, dt) {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.2) {
      p.moving = false;
      return true;
    }
    p.moving = true;
    p.angle = Math.atan2(dy, dx);
    const m = Math.min(d, speed * dt);
    moveEntity(this.game.map, p, (dx / d) * m, (dy / d) * m, PLAYER_CFG.radius);
    p.walkPhase += speed * dt * 3.5;
    return false;
  },

  // Some of the dead around (x, y), between r0 and r1 away, outdoors.
  crowd(g, x, y, n, r0, r1, night) {
    const out = [];
    for (let tries = 0; out.length < n && tries < n * 30; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = r0 + Math.random() * (r1 - r0);
      const zx = x + Math.cos(a) * r;
      const zy = y + Math.sin(a) * r;
      if (!g.map.isOutdoorWalkable(Math.floor(zx), Math.floor(zy))) continue;
      const z = g.spawnZombie({ x: zx, y: zy }, night);
      if (z) out.push(z);
    }
    return out;
  },

  // Floor inside building b, as near its middle as there is.
  floorNear(g, b) {
    const map = g.map;
    let best = b.spawn;
    let bd = Infinity;
    for (let y = b.y0; y <= b.y1; y++) {
      for (let x = b.x0; x <= b.x1; x++) {
        const t = map.get(x, y);
        if (map.bld[map.idx(x, y)] !== b.id || map.blocksMove(x, y) || t === T.DOOR || t === T.WINDOW) continue;
        const d = Math.hypot(x + 0.5 - b.cx, y + 0.5 - b.cy);
        if (d < bd) { bd = d; best = { x: x + 0.5, y: y + 0.5 }; }
      }
    }
    return best;
  },

  // A zoom no closer than most, at which building b fits beside the panel with room around it.
  fit(b, most) {
    const r = this.game.renderer;
    const w = Math.max(200, r.cssW - (!this.film && window.innerWidth > 700 ? 440 : 0));
    const h = r.cssH * 0.62;
    const need = Math.max((b.x1 - b.x0 + 8) * TILE / w, (b.y1 - b.y0 + 8) * TILE / h);
    return Math.min(most, 1 / (need * r.baseZoom));
  },

  // Where to drive down street r: the first lane (across the street) and start with the longest
  // clear run ahead, at least 40 m, up to 90.
  freeLane(g, r, v) {
    let best = null;
    for (const off of [0, 1, -1, 2, -2, 3, -3]) {
      for (let k = 2; k < Math.min(30, r.len - 40); k += 2) {
        const x = r.x0 + r.dx * k - r.dy * off;
        const y = r.y0 + r.dy * k + r.dx * off;
        let free = 0;
        while (free < 90 && k + free < r.len - 2 && g.vehicleFree(v, x + r.dx * free, y + r.dy * free, v.angle)) free += 1;
        if (free >= 40 && (!best || free > best.free)) best = { x, y, free };
        if (best && best.free >= 90) return best;
      }
    }
    return best;
  },

  parkCar() {
    const sp = this.spots;
    const v = sp.car;
    if (!v || !sp.carHome) return;
    v.cx = sp.carHome.cx;
    v.cy = sp.carHome.cy;
    v.angle = sp.carHome.angle;
    v.speed = 0;
    v.running = false;
    parkVehicle(this.game.map, v);
  },

  setups: {
    morning(g) {
      const p = g.player;
      const d = g.home.doors[0];
      p.x = g.homeDoorFront.x;
      p.y = g.homeDoorFront.y;
      this.dir = { x: d.nx || 0, y: d.ny || 1 };
      p.angle = Math.atan2(this.dir.y, this.dir.x);
      this.goal = { x: p.x + this.dir.x * 9, y: p.y + this.dir.y * 9 };
      this.look((g.home.cx + p.x) / 2, (g.home.cy + p.y) / 2, 1.0, true);
    },
    checkpoint(g) {
      const cp = this.spots.cp;
      if (!cp) return false;
      const p = g.player;
      p.x = cp.x + Math.cos(cp.angle + 1) * 6;
      p.y = cp.y + Math.sin(cp.angle + 1) * 6;
      if (!g.map.isOutdoorWalkable(Math.floor(p.x), Math.floor(p.y))) { p.x = cp.x; p.y = cp.y + 1; }
      this.goal = { x: cp.x + 1.5, y: cp.y + 1.5 };
      this.look(cp.x, cp.y, 1.25, true);
    },
    horde(g) {
      const r = this.spots.road;
      if (!r) return false;
      const p = g.player;
      // You near one end of the street, the dead coming up it from the other.
      const L = Math.min(r.len, 70);
      p.x = r.x0 + r.dx * (L * 0.5);
      p.y = r.y0 + r.dy * (L * 0.5);
      p.angle = Math.atan2(-r.dy, -r.dx);
      this.back = { x: r.x0 + r.dx * L, y: r.y0 + r.dy * L };
      const cx = r.x0 + r.dx * (L * 0.28);
      const cy = r.y0 + r.dy * (L * 0.28);
      const zs = this.crowd(g, cx, cy, 16, 0, 7, false);
      for (const z of zs) {
        z.forcePath = true;
        z.hear(p.x, p.y, 'call');
      }
      this.cam = { x: (cx + p.x) / 2, y: (cy + p.y) / 2 };
      this.look(this.cam.x, this.cam.y, 0.72, true);
    },
    fight(g) {
      const cp = this.spots.cp;
      if (!cp) return false;
      const p = g.player;
      p.x = cp.x;
      p.y = cp.y;
      p.secondary = 'pistol';
      p.hand = 'secondary';
      p.loaded.pistol = 99;
      p.aiming = true;
      for (const so of g.soldiers) {
        if (so.group === cp && !so.dead) so.hp = SOLDIER.hp;
      }
      const zs = this.crowd(g, cp.x, cp.y, 14, 15, 24, false);
      for (const z of zs) {
        z.forcePath = true;
        z.hear(cp.x, cp.y, 'call');
      }
      this.look(cp.x, cp.y, 1.0, true);
    },
    night(g) {
      const p = g.player;
      const h = g.home;
      // In the middle of the house if there is floor there (so the whole of it shows), else in bed.
      const mid = this.floorNear(g, h);
      p.x = mid.x;
      p.y = mid.y;
      p.flashlight = true;
      p.melee = 'machete';
      p.hand = 'melee';
      const d = h.doors[0];
      p.angle = Math.atan2(d.y + 0.5 - p.y, d.x + 0.5 - p.x);
      const half = Math.max(h.x1 - h.x0, h.y1 - h.y0) / 2;
      const zs = this.crowd(g, h.cx, h.cy, 9, half + 2, half + 7, true);
      for (const z of zs) {
        z.forcePath = true;
        z.hear(p.x, p.y, 'call');
      }
      this.look(h.cx, h.cy, this.fit(h, 1.25), true);
    },
    drive(g) {
      const r = this.spots.road;
      const v = this.spots.car;
      if (!r || !v) return false;
      const p = g.player;
      unparkVehicle(g.map, v);
      g.mapStamp++;
      v.angle = Math.atan2(r.dy, r.dx);
      // A lane with no parked vehicles in the way (it stops short of any it cannot get past).
      const lane = this.freeLane(g, r, v);
      if (!lane) {
        parkVehicle(g.map, v);
        return false;
      }
      this.lane = lane;
      v.cx = lane.x;
      v.cy = lane.y;
      v.speed = 11;
      v.running = true;
      v.fuel = Math.max(v.fuel, 0.6);
      v.hp = VEHICLE_TYPES[v.kind].hp;
      p.vehicle = v;
      p.x = v.cx;
      p.y = v.cy;
      // A few of them in the road ahead.
      for (let i = 0; i < 6; i++) {
        const k = Math.min(lane.free - 4, 18 + i * 8 + Math.random() * 4);
        const side = (Math.random() - 0.5) * 2.4;
        const zx = lane.x + r.dx * k - r.dy * side;
        const zy = lane.y + r.dy * k + r.dx * side;
        const z = g.spawnZombie({ x: zx, y: zy }, true);
        if (z) z.hear(zx - r.dx * 5, zy - r.dy * 5, 'call');
      }
      this.look(v.cx + r.dx * 8, v.cy + r.dy * 8, 0.85, true);
    },
    camp(g) {
      const c = g.camp;
      if (!c) return false;
      const p = g.player;
      const heart = g.campHeart();
      p.x = heart.x;
      p.y = heart.y;
      p.primary = 'shotgun';
      p.hand = 'primary';
      p.loaded.shotgun = 99;
      for (const so of g.soldiers) {
        if (so.group !== c && so.group !== 'camp') continue;
        if (!so.dead) so.hp = SOLDIER.hp;
      }
      c.heli = { t: CAMP.heliTime - 8, landed: false, thumpT: 0 };
      const zs = this.crowd(g, c.x, c.y, 10, CAMP.radius + 6, CAMP.radius + 16, false);
      for (const z of zs) {
        z.forcePath = true;
        z.hear(heart.x, heart.y, 'camp');
      }
      this.look(c.x, c.y, 0.72, true);
    },
  },

  steps: {
    morning(g, dt, k) {
      const p = g.player;
      this.walk(p, this.goal.x, this.goal.y, 1.3, dt);
      this.look((g.home.cx + p.x) / 2, (g.home.cy + p.y) / 2, 1.0 - k * 0.12);
    },
    checkpoint(g, dt, k) {
      const p = g.player;
      this.walk(p, this.goal.x, this.goal.y, 1.2, dt);
      const cp = this.spots.cp;
      this.look(cp.x, cp.y, 1.25 - k * 0.1);
    },
    horde(g, dt, k) {
      const p = g.player;
      // Backing away up the street, still facing them.
      if (k > 0.25) {
        const ang = p.angle;
        this.walk(p, this.back.x, this.back.y, 1.0, dt);
        p.angle = ang;
      }
      this.look(this.cam.x + (p.x - this.cam.x) * k * 0.5, this.cam.y + (p.y - this.cam.y) * k * 0.5, 0.72 + k * 0.15);
    },
    fight(g, dt, k) {
      const p = g.player;
      // Turn to the nearest one coming and shoot when it is close enough.
      let near = null;
      let nd = 14;
      for (const z of g.zombies) {
        if (z.dead) continue;
        const d = Math.hypot(z.x - p.x, z.y - p.y);
        if (d < nd) { nd = d; near = z; }
      }
      if (near) {
        p.angle = Math.atan2(near.y - p.y, near.x - p.x);
        if (p.fireCd <= 0 && Math.random() < dt * 2.2) g.fire('pistol');
      }
      const cp = this.spots.cp;
      this.look(cp.x, cp.y, 1.0 + k * 0.15);
    },
    night(g, dt, k) {
      const p = g.player;
      // Sweeping the flashlight over the windows.
      const d = g.home.doors[0];
      const base = Math.atan2(d.y + 0.5 - p.y, d.x + 0.5 - p.x);
      p.angle = base + Math.sin(this.t * 0.9) * 1.1;
      // Swing at anything that gets in.
      for (const z of g.zombies) {
        if (!z.dead && Math.hypot(z.x - p.x, z.y - p.y) < 1.4) {
          p.angle = Math.atan2(z.y - p.y, z.x - p.x);
          g.attack();
        }
      }
      this.look(g.home.cx, g.home.cy, this.fit(g.home, 1.25) * (1 + k * 0.1));
    },
    drive(g, dt, k) {
      const v = g.player.vehicle;
      if (!v) return;
      const r = this.spots.road;
      const lane = this.lane;
      const along = (v.cx - lane.x) * r.dx + (v.cy - lane.y) * r.dy;
      if (along > lane.free - 14) v.speed = Math.max(0, v.speed - 14 * dt); // brake before the end
      const nx = v.cx + Math.cos(v.angle) * v.speed * dt;
      const ny = v.cy + Math.sin(v.angle) * v.speed * dt;
      if (g.vehicleFree(v, nx, ny, v.angle)) {
        v.cx = nx;
        v.cy = ny;
      } else v.speed = 0; // something in the way: it stops, it does not drive through
      g.player.x = v.cx;
      g.player.y = v.cy;
      g.player.angle = v.angle;
      this.look(v.cx + r.dx * 7, v.cy + r.dy * 7, 0.85);
    },
    camp(g, dt, k) {
      const c = g.camp;
      const p = g.player;
      if (c.heli) {
        c.heli.t += dt;
        if (!c.heli.landed && c.heli.t >= CAMP.heliTime) c.heli.landed = true;
      }
      let near = null;
      let nd = 12;
      for (const z of g.zombies) {
        if (z.dead) continue;
        const d = Math.hypot(z.x - p.x, z.y - p.y);
        if (d < nd) { nd = d; near = z; }
      }
      if (near) {
        p.angle = Math.atan2(near.y - p.y, near.x - p.x);
        if (p.fireCd <= 0 && Math.random() < dt * 1.2) g.fire('shotgun');
      }
      this.look(c.x, c.y, 0.72 + k * 0.14);
    },
  },
};
