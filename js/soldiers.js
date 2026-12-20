'use strict';
// Soldiers: at the evacuation camp and at checkpoints around town. They walk about their post,
// back off and shoot when the dead come close, and the dead go for them too. A soldier who
// falls gets back up as one of them. Methods of Game, mixed in at the bottom.

const SOLDIER = {
  hp: 100,
  speed: 1.4,        // walking about the post
  retreat: 2.1,      // backing away from one that is too close
  range: 16,         // they shoot what comes this close
  fire: [1.9, 2.6],  // seconds between shots, each
  hit: 0.65,
  hitClose: 0.9,     // under 4 m
  damage: 2,         // most of the dead take two hits
  bite: 16,          // hp a second from each one on him
  spot: 10,          // the dead notice a soldier this far off
  riseAfter: 8,      // seconds before a fallen soldier gets back up
};

// Checkpoints sit across a straight stretch of a wide street: two rows of concrete barriers, each
// with a gap at the other side (you zig-zag through), sandbag bunkers beside the street, a vehicle.
// Police ones in the town centre, near the police station; army ones further out.
const CHECKPOINT = {
  police: 3,
  army: 5,
  officers: 2,         // at a police checkpoint
  soldiers: 3,         // at an army one
  policeWithin: 240,   // police checkpoints this close to the police station, army ones beyond
  minFromHome: 110,
  minFromCamp: 120,
  apart: 130,
  minWidth: 6,         // only streets this wide
  straight: 10,        // metres of straight street each way from the middle
  row: 3,              // the barrier rows, this far each way along the street
  gap: 3,              // the opening in each row
  layout: 2,           // saves from before this layout keep their checkpoint data out
  crateEvery: 60,
  spawnEvery: [7, 12],     // while you are near: more of the dead, drawn by the guns
  spawnFrom: [26, 38],
  crowd: day => 5 + day * 2, // ...until this many are around it
};

function makeSoldier(x, y, angle, group, rng) {
  return {
    x, y, angle, post: { x, y, angle }, group,
    hp: SOLDIER.hp, dead: false, deadT: 0, fallAngle: 0, risen: false,
    fireT: rng() * 1.5, shotT: 0, hurtT: 0, goal: null, wanderT: 2 + rng() * 5, moving: false,
  };
}

const Soldiers = {
  // A post on open ground near (x, y), if there is one.
  soldierSpot(x, y) {
    const m = this.map;
    for (let r = 0; r <= 2.5; r += 0.5) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (m.isOutdoorWalkable(Math.floor(px), Math.floor(py))) return { x: px, y: py };
        if (r === 0) break;
      }
    }
    return null;
  },

  addSoldier(x, y, angle, group) {
    const at = this.soldierSpot(x, y);
    if (!at) return null;
    const s = makeSoldier(at.x, at.y, angle, group, this.rng);
    this.soldiers.push(s);
    return s;
  },

  // Police checkpoints first (near the police station), then army ones further out. Fewer good
  // spots than wanted means fewer checkpoints.
  placeCheckpoints() {
    const m = this.map;
    const home = this.homeCenter;
    const camp = this.camp;
    this.checkpoints = [];
    m.cpTiles = new Set();
    const station = m.buildings.find(b => b.signText === 'POLICE');
    const centre = station ? { x: station.cx, y: station.cy } : { x: m.w / 2, y: m.h / 2 };
    const spots = this.checkpointSpots();
    const free = c =>
      Math.hypot(c.x - home.x, c.y - home.y) >= CHECKPOINT.minFromHome &&
      !(camp && Math.hypot(c.x - camp.x, c.y - camp.y) < CHECKPOINT.minFromCamp) &&
      !this.checkpoints.some(k => Math.hypot(k.x - c.x, k.y - c.y) < CHECKPOINT.apart);
    for (const kind of ['police', 'army']) {
      let placed = 0;
      for (const c of spots) {
        if (placed >= CHECKPOINT[kind]) break;
        const inCentre = Math.hypot(c.x - centre.x, c.y - centre.y) <= CHECKPOINT.policeWithin;
        if (inCentre !== (kind === 'police') || !free(c)) continue;
        if (this.buildCheckpoint(c, kind)) placed++;
      }
    }
  },

  // Every straight stretch of a wide paved street, every 4 m, far enough from its corners, in a
  // shuffled order (the run's seed decides).
  checkpointSpots() {
    const m = this.map;
    const out = [];
    m.roads.forEach((r, ri) => {
      if (r.surface !== 1 || r.width < CHECKPOINT.minWidth) return;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const [ax, ay] = r.pts[i];
        const [bx, by] = r.pts[i + 1];
        const L = Math.hypot(bx - ax, by - ay);
        const angle = Math.atan2(by - ay, bx - ax);
        for (let t = CHECKPOINT.straight; t <= L - CHECKPOINT.straight; t += 4) {
          out.push({ x: ax + ((bx - ax) * t) / L, y: ay + ((by - ay) * t) / L, angle, hw: r.width / 2, road: ri });
        }
      }
    });
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  },

  // Builds a checkpoint at spot c, or returns null (and changes nothing) if it does not fit.
  buildCheckpoint(c, kind) {
    const m = this.map;
    const ux = Math.cos(c.angle);
    const uy = Math.sin(c.angle);
    const hw = c.hw;
    const at = (f, s) => ({ x: c.x + ux * f - uy * s, y: c.y + uy * f + ux * s });
    const keyAt = (f, s) => {
      const q = at(f, s);
      const x = Math.floor(q.x);
      const y = Math.floor(q.y);
      return m.inside(x, y) ? m.idx(x, y) : -1;
    };
    const open = k => k >= 0 && GROUND.has(m.tiles[k]) && m.bld[k] < 0;
    // The tiles under a straight piece from (f0, s0) to (f1, s1), a little over half a metre thick.
    const tilesOf = (f0, s0, f1, s1) => {
      const out = new Set();
      const n = Math.max(1, Math.ceil(Math.hypot(f1 - f0, s1 - s0) / 0.1));
      for (let i = 0; i <= n; i++) {
        const f = f0 + ((f1 - f0) * i) / n;
        const s = s0 + ((s1 - s0) * i) / n;
        for (const [df, ds] of [[0, 0], [-0.25, 0], [0.25, 0]]) out.add(keyAt(f + (f1 === f0 ? df : 0), s + (f1 === f0 ? 0 : ds)));
      }
      return out;
    };

    // No other street joining here: the edges beside it are not another street's.
    for (let f = -CHECKPOINT.row - 3; f <= CHECKPOINT.row + 3; f++) {
      for (const s of [-hw - 0.75, hw + 0.75]) {
        const k = keyAt(f, s);
        if (k < 0 || (m.tiles[k] === T.ROAD && m.roadAt[k] >= 0 && m.roadAt[k] !== c.road)) return null;
      }
    }

    const pieces = [];
    const solid = new Set();
    // keep: tiles that must stay open (a row's gap), whatever the rounding to tiles does.
    const add = (pkind, f0, s0, f1, s1, need, keep) => {
      const ts = tilesOf(f0, s0, f1, s1);
      if (keep) for (const k of keep) ts.delete(k);
      for (const k of ts) {
        if (!open(k)) {
          if (need) return false;
          ts.delete(k);
        }
      }
      for (const k of ts) solid.add(k);
      const a = at(f0, s0);
      const b = at(f1, s1);
      pieces.push({ kind: pkind, x0: a.x, y0: a.y, x1: b.x, y1: b.y });
      return true;
    };
    // Two rows of barriers across the street, the gap at opposite sides. Each closed end goes a
    // metre onto the open ground beside the street when there is some.
    const R = CHECKPOINT.row;
    const G = CHECKPOINT.gap;
    if (!add('barrier', -R, -hw, -R, hw - G, true, tilesOf(-R, hw - G + 0.6, -R, hw))) return null;
    if (!add('barrier', R, -hw + G, R, hw, true, tilesOf(R, -hw, R, -hw + G - 0.6))) return null;
    if ([...tilesOf(-R, -hw - 1, -R, -hw - 0.3)].every(open)) add('barrier', -R, -hw - 1, -R, -hw - 0.3, true);
    if ([...tilesOf(R, hw + 0.3, R, hw + 1)].every(open)) add('barrier', R, hw + 0.3, R, hw + 1, true);

    // The vehicle at the curb beyond a row, on the side away from that row's gap.
    const vkind = kind === 'police' ? 'police' : 'truck';
    const def = VEHICLE_TYPES[vkind];
    let v = null;
    for (const side of [1, -1]) {
      const q = at(side * (R + 1.2 + def.len / 2), side * (hw - def.wid / 2 - 0.4));
      const tryV = { kind: vkind, cx: q.x, cy: q.y, angle: c.angle + (side > 0 ? 0 : Math.PI) };
      const under = vehicleTiles(tryV).map(([x, y]) => (m.inside(x, y) ? m.idx(x, y) : -1));
      if (under.every(k => open(k) && !solid.has(k))) {
        v = tryV;
        break;
      }
    }
    if (!v) return null;

    // Sandbag bunkers beside the street, open towards it: only where all of one fits on open ground
    // (a shallower one where the sidewalk is narrow). Its walls may meet a barrier row's end.
    const bunkers = {};
    for (const side of [1, -1]) {
      for (const [din, dout] of [[0.9, 2.2], [0.7, 1.7]]) {
        const inner = side * (hw + din);
        const outer = side * (hw + dout);
        const walls = [[-1.8, outer, 1.8, outer], [-1.8, inner, -1.8, outer], [1.8, inner, 1.8, outer]];
        const ts = walls.flatMap(([f0, s0, f1, s1]) => [...tilesOf(f0, s0, f1, s1)]);
        const room = [...tilesOf(-1.2, (inner + outer) / 2, 1.2, (inner + outer) / 2)];
        if (!ts.every(k => open(k)) || !room.every(k => open(k) && !solid.has(k))) continue;
        for (const [f0, s0, f1, s1] of walls) add('sandbag', f0, s0, f1, s1, true);
        bunkers[side] = side * (hw + (din + dout) / 2);
        break;
      }
    }

    // It fits: make it so.
    const cp = { kind, x: c.x, y: c.y, angle: c.angle, hw, pieces, tiles: [...solid].sort((a, b) => a - b), spawnT: 4 };
    for (const k of cp.tiles) {
      m.under[k] = m.tiles[k];
      m.tiles[k] = T.BARRIER;
      m.cpTiles.add(k);
    }
    const police = kind === 'police';
    v = Object.assign(v, {
      id: m.vehicles.length, color: police ? '#eef0ee' : '#4f5b3c', accent: police ? '#1f4fa8' : '#3b4530',
      speed: 0, steer: 0, running: false, braking: false, noiseT: 0, hp: def.hp,
      fuel: 0.35 + this.rng() * 0.35, tiles: null, checkpoint: true,
    });
    m.vehicles.push(v);
    parkVehicle(m, v);
    cp.vehicle = v;
    cp.crate = police
      ? { x: c.x, y: c.y, angle: c.angle, t: 0, every: CHECKPOINT.crateEvery, rounds: 8, shells: 0 }
      : { x: c.x, y: c.y, angle: c.angle, t: 0, every: CHECKPOINT.crateEvery, rounds: 6, shells: 3 };
    cp.place = this.campPlace(cp);
    // Who stands where: in the bunkers (or at the curb without one), and by the crate.
    const post = side => (bunkers[side] ? at(0, bunkers[side]) : at(0, side * (hw - 1.2)));
    const posts = police
      ? [[post(-1), c.angle + Math.PI], [at(1.6, 0.6), c.angle]]
      : [[post(1), c.angle], [post(-1), c.angle + Math.PI], [at(1.6, 0), c.angle]];
    for (const [q, a] of posts) {
      const s = this.addSoldier(q.x, q.y, a, cp);
      if (s) s.police = police;
    }
    this.checkpoints.push(cp);
    return cp;
  },

  // Every crate you can take ammo from right now.
  crates() {
    const out = this.checkpoints.map(k => k.crate);
    if (this.camp && this.camp.hold) out.push(this.camp.crate);
    return out;
  },

  updateSoldiers(dt) {
    const p = this.player;
    const map = this.map;
    for (const s of this.soldiers) {
      if (s.dead) {
        s.deadT += dt;
        // The ones that fall do not stay down.
        if (!s.risen && s.deadT > SOLDIER.riseAfter && Math.hypot(s.x - p.x, s.y - p.y) < 70) {
          const z = this.spawnZombie({ x: s.x, y: s.y }, this.isNight());
          if (z) {
            z.uniform = s.police ? 'police' : true;
            s.risen = true;
            if (Math.hypot(s.x - p.x, s.y - p.y) < 25) this.toast(`The fallen ${s.police ? 'officer' : 'soldier'} is getting back up.`);
          }
        }
        continue;
      }
      if (Math.hypot(s.x - p.x, s.y - p.y) > 110) continue; // far away: frozen, like the rest of town
      s.fireT -= dt;
      s.shotT = Math.max(0, s.shotT - dt);
      s.hurtT = Math.max(0, s.hurtT - dt);
      s.moving = false;

      let target = null;
      let td = SOLDIER.range;
      for (const z of this.zombies) {
        if (z.dead) continue;
        const d = Math.hypot(z.x - s.x, z.y - s.y);
        if (d < td) {
          td = d;
          target = z;
        }
      }
      if (target && !hasLineOfSight(map, s.x, s.y, target.x, target.y)) target = null;

      if (target) {
        const a = Math.atan2(target.y - s.y, target.x - s.x);
        s.angle = a;
        s.goal = null;
        if (td < 1.8) {
          // Too close: back off while shooting.
          moveEntity(map, s, -Math.cos(a) * SOLDIER.retreat * dt, -Math.sin(a) * SOLDIER.retreat * dt, 0.3);
          s.moving = true;
        }
        if (s.fireT <= 0) this.soldierShoot(s, target, td);
        continue;
      }

      // Nothing in sight: a few steps about the post, and back to it.
      s.wanderT -= dt;
      if (s.wanderT <= 0) {
        s.wanderT = 3 + this.rng() * 4;
        const a = this.rng() * Math.PI * 2;
        const r = 2 + this.rng() * 4;
        const gx = s.post.x + Math.cos(a) * r;
        const gy = s.post.y + Math.sin(a) * r;
        // Inside the sandbags, or inside the camp's fence.
        const home = s.group;
        const keep = home === this.camp ? CAMP.radius - 1.5 : Math.max(3.6, home.hw + 1);
        const inside = Math.hypot(gx - home.x, gy - home.y) < keep;
        s.goal = inside && map.isOutdoorWalkable(Math.floor(gx), Math.floor(gy)) ? { x: gx, y: gy } : null;
      }
      const goal = s.goal || (Math.hypot(s.post.x - s.x, s.post.y - s.y) > 0.4 ? s.post : null);
      if (goal) {
        const d = Math.hypot(goal.x - s.x, goal.y - s.y);
        if (d < 0.25) {
          s.goal = null;
        } else {
          const a = Math.atan2(goal.y - s.y, goal.x - s.x);
          s.angle = a;
          const x0 = s.x;
          const y0 = s.y;
          moveEntity(map, s, Math.cos(a) * SOLDIER.speed * dt, Math.sin(a) * SOLDIER.speed * dt, 0.3);
          s.moving = true;
          if (Math.hypot(s.x - x0, s.y - y0) < 0.001) s.goal = null; // walked into something
        }
      } else {
        s.angle += angleDiff(s.post.angle, s.angle) * Math.min(1, dt * 3); // back to watching the street
      }
    }

    // The dead go for soldiers they can see, and bite the ones they reach.
    for (const z of this.zombies) {
      if (z.dead || z.seesPlayer || z.grabbing) continue;
      const prey = z.prey;
      if (prey && !prey.dead && z.stunT <= 0) {
        const d = Math.hypot(prey.x - z.x, prey.y - z.y);
        if (d < 0.8) {
          prey.hp -= SOLDIER.bite * dt;
          prey.hurtT = 0.25;
          z.angle = Math.atan2(prey.y - z.y, prey.x - z.x);
          if (prey.hp <= 0) this.soldierDown(prey);
        }
      }
      z.preyT = (z.preyT || 0) - dt;
      if (z.preyT > 0) continue;
      z.preyT = 0.5 + this.rng() * 0.3;
      let best = null;
      let bd = SOLDIER.spot;
      for (const s of this.soldiers) {
        if (s.dead) continue;
        const d = Math.hypot(s.x - z.x, s.y - z.y);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      if (best && hasLineOfSight(map, z.x, z.y, best.x, best.y)) {
        z.prey = best;
        z.hear(best.x, best.y, 'soldier');
      } else if (prey && prey.dead) {
        z.prey = null;
      }
    }
  },

  soldierShoot(s, z, d) {
    s.fireT = SOLDIER.fire[0] + this.rng() * (SOLDIER.fire[1] - SOLDIER.fire[0]);
    s.shotT = 0.16;
    const a = s.angle;
    const hit = this.rng() < (d < 4 ? SOLDIER.hitClose : SOLDIER.hit);
    this.shots.push({
      x0: s.x + Math.cos(a) * 0.55, y0: s.y + Math.sin(a) * 0.55,
      x1: hit ? z.x : z.x + (this.rng() - 0.5) * 3, y1: hit ? z.y : z.y + (this.rng() - 0.5) * 3,
      angle: a, t: 0, gun: 'pistol', first: false, what: hit ? 'zombie' : null,
    });
    if (hit) {
      const kills = this.stats.kills;
      this.damageZombie(z, SOLDIER.damage, Math.cos(a), Math.sin(a), 0.4, 1);
      this.stats.kills = kills; // theirs, not yours
    }
    this.noise.emit(s.x, s.y, NOISE.gunshot, 'gunshot');
  },

  soldierDown(s) {
    s.dead = true;
    s.deadT = 0;
    s.hp = 0;
    s.fallAngle = s.angle + Math.PI;
    // What was in their pockets.
    if (s.police) this.putDown('rounds', { n: 4 + Math.floor(this.rng() * 5) }, s);
    else this.putDown('shells', { n: 2 + Math.floor(this.rng() * 3) }, s);
    const p = this.player;
    if (Math.hypot(s.x - p.x, s.y - p.y) < 30) this.toast(s.police ? 'A police officer went down.' : 'A soldier went down.');
  },

  // Guns draw the dead: while you are near a manned checkpoint, more of them keep coming.
  updateCheckpoints(dt) {
    if (!this.outbreak) return;
    const p = this.player;
    const m = this.map;
    for (const cp of this.checkpoints) {
      if (!this.soldiers.some(s => s.group === cp && !s.dead)) continue;
      if (Math.hypot(cp.x - p.x, cp.y - p.y) > 90) continue;
      cp.spawnT -= dt;
      if (cp.spawnT > 0) continue;
      cp.spawnT = CHECKPOINT.spawnEvery[0] + this.rng() * (CHECKPOINT.spawnEvery[1] - CHECKPOINT.spawnEvery[0]);
      const near = this.zombies.filter(z => !z.dead && Math.hypot(z.x - cp.x, z.y - cp.y) < 35).length;
      if (near >= CHECKPOINT.crowd(this.day)) continue;
      const n = 2 + Math.floor(this.rng() * 2);
      const a0 = this.rng() * Math.PI * 2;
      let sent = 0;
      for (let i = 0; i < 24 && sent < n; i++) {
        const a = a0 + (this.rng() - 0.5) * 1.2;
        const r = CHECKPOINT.spawnFrom[0] + this.rng() * (CHECKPOINT.spawnFrom[1] - CHECKPOINT.spawnFrom[0]);
        const tx = Math.floor(cp.x + Math.cos(a) * r);
        const ty = Math.floor(cp.y + Math.sin(a) * r);
        if (!m.inside(tx, ty) || !m.isOutdoorWalkable(tx, ty)) continue;
        if (Math.hypot(tx - p.x, ty - p.y) < 18) continue; // not right beside you
        const z = this.spawnZombie({ x: tx + 0.5, y: ty + 0.5 }, this.isNight());
        if (!z) break;
        z.hear(cp.x + (this.rng() - 0.5) * 4, cp.y + (this.rng() - 0.5) * 4, 'soldier');
        sent++;
      }
    }
  },
};

Object.assign(Game.prototype, Soldiers);
