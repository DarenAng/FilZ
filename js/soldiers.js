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

const CHECKPOINT = {
  count: 5,
  soldiers: 3,
  minFromHome: 110,
  minFromCamp: 120,
  apart: 160,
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

  // Checkpoints on the streets: a ring of sandbags, a few soldiers, an ammo crate.
  placeCheckpoints() {
    const m = this.map;
    const S = m.w;
    const home = this.homeCenter;
    const camp = this.camp;
    this.checkpoints = [];
    for (let i = 0; i < 8000 && this.checkpoints.length < CHECKPOINT.count; i++) {
      const x = 40 + Math.floor(this.rng() * (S - 80));
      const y = 40 + Math.floor(this.rng() * (S - 80));
      if (m.get(x, y) !== T.ROAD) continue;
      if (Math.hypot(x - home.x, y - home.y) < CHECKPOINT.minFromHome) continue;
      if (camp && Math.hypot(x - camp.x, y - camp.y) < CHECKPOINT.minFromCamp) continue;
      if (this.checkpoints.some(k => Math.hypot(k.x - x, k.y - y) < CHECKPOINT.apart)) continue;
      // Room around it: mostly open ground.
      let open = 0;
      let total = 0;
      for (let dy = -5; dy <= 5; dy++) {
        for (let dx = -5; dx <= 5; dx++) {
          if (dx * dx + dy * dy > 25) continue;
          total++;
          if (m.isOutdoorWalkable(x + dx, y + dy)) open++;
        }
      }
      if (open / total < 0.7) continue;
      const cp = { x: x + 0.5, y: y + 0.5, angle: this.rng() * Math.PI * 2, spawnT: 4, walls: [] };
      cp.crate = { x: cp.x, y: cp.y, angle: cp.angle, t: 0, every: CHECKPOINT.crateEvery, rounds: 6, shells: 3 };
      cp.place = this.campPlace(cp);
      for (let k = 0; k < CHECKPOINT.soldiers; k++) {
        const a = cp.angle + (k / CHECKPOINT.soldiers) * Math.PI * 2;
        this.addSoldier(cp.x + Math.cos(a) * 3, cp.y + Math.sin(a) * 3, a, cp);
        cp.walls.push(a);
      }
      this.checkpoints.push(cp);
    }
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
            z.uniform = true;
            s.risen = true;
            if (Math.hypot(s.x - p.x, s.y - p.y) < 25) this.toast('The fallen soldier is getting back up.');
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
        const keep = home === this.camp ? CAMP.radius - 1.5 : 3.6;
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
    this.putDown('shells', { n: 2 + Math.floor(this.rng() * 3) }, s); // what was in his pockets
    const p = this.player;
    if (Math.hypot(s.x - p.x, s.y - p.y) < 30) this.toast('A soldier went down.');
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
