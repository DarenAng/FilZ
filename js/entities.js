'use strict';
// The people in the game: you, and the dead.

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function lerpAngle(a, b, t) { return a + angleDiff(b, a) * t; }

// Push a circle out of any solid tiles it overlaps.
function collideCircle(map, ent, r) {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    const x0 = Math.floor(ent.x - r), x1 = Math.floor(ent.x + r);
    const y0 = Math.floor(ent.y - r), y1 = Math.floor(ent.y + r);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!map.blocksMove(tx, ty)) continue;
        // The solid part of this tile: all of it, or a piece of furniture as it is drawn.
        let bx0 = tx, by0 = ty, bx1 = tx + 1, by1 = ty + 1;
        const body = map.solidRect && map.solidRect(tx, ty);
        if (body) {
          bx0 = Math.max(tx, body.x0);
          by0 = Math.max(ty, body.y0);
          bx1 = Math.min(tx + 1, body.x1);
          by1 = Math.min(ty + 1, body.y1);
          if (bx0 >= bx1 || by0 >= by1) continue;
        }
        const cx = clamp(ent.x, bx0, bx1);
        const cy = clamp(ent.y, by0, by1);
        const ox = ent.x - cx;
        const oy = ent.y - cy;
        const d2 = ox * ox + oy * oy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          ent.x += (ox / d) * (r - d);
          ent.y += (oy / d) * (r - d);
        } else {
          const l = ent.x - bx0, rr = bx1 - ent.x, u = ent.y - by0, dn = by1 - ent.y;
          const m = Math.min(l, rr, u, dn);
          if (m === l) ent.x = bx0 - r;
          else if (m === rr) ent.x = bx1 + r;
          else if (m === u) ent.y = by0 - r;
          else ent.y = by1 + r;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

// Push a circle out of any vehicle body it overlaps, by its real shape (the tiles under a parked
// one only roughly cover it). The car you are driving at speed is left to vehicleContacts, which
// knocks down what it hits.
function collideVehicles(map, ent, r) {
  const vs = map.vehicles;
  if (!vs) return;
  for (const v of vs) {
    if (Math.abs(v.speed || 0) > 1.5) continue;
    const dx = ent.x - v.cx;
    const dy = ent.y - v.cy;
    if (dx * dx + dy * dy > 12) continue;
    const def = VEHICLE_TYPES[v.kind];
    const c = Math.cos(v.angle);
    const s = Math.sin(v.angle);
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    const hl = def.len / 2;
    const hw = def.wid / 2;
    const ex = lx - clamp(lx, -hl, hl);
    const ey = ly - clamp(ly, -hw, hw);
    const d2 = ex * ex + ey * ey;
    if (d2 >= r * r) continue;
    let nx;
    let ny;
    let push;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      nx = ex / d;
      ny = ey / d;
      push = r - d;
    } else if (hl - Math.abs(lx) < hw - Math.abs(ly)) {
      nx = Math.sign(lx) || 1; // inside it: out the short way
      ny = 0;
      push = hl - Math.abs(lx) + r;
    } else {
      nx = 0;
      ny = Math.sign(ly) || 1;
      push = hw - Math.abs(ly) + r;
    }
    ent.x += (nx * c - ny * s) * push;
    ent.y += (nx * s + ny * c) * push;
  }
}

function moveEntity(map, ent, dx, dy, r) {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.2));
  for (let i = 0; i < n; i++) {
    ent.x += dx / n;
    ent.y += dy / n;
    collideVehicles(map, ent, r);
    collideCircle(map, ent, r);
  }
}

// ---------------------------------------------------------------- you

class Player {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.angle = -Math.PI / 2;
    this.hp = PLAYER_CFG.maxHp;
    this.dead = false;
    this.sneak = false;
    this.mode = 'walk';
    this.moving = false;
    this.inv = new Array(BAG_SIZE).fill(null); // the bag: open it with G to use what is in it
    this.primary = null;    // key 1: a long gun (shotgun)
    this.secondary = null;  // key 2: a sidearm (pistol)
    this.melee = null;      // key 3: a blade or a club (machete, fire axe, pipe, knife)
    this.hand = null;       // which of the three you hold: 'primary', 'secondary', 'melee', or null for bare hands
    this.vehicle = null;    // the vehicle you are driving
    this.hunger = NEEDS.start; // 0 is full, 100 is starving
    this.thirst = NEEDS.start;
    // Clothes (and a backpack, a watch, head and leg gear) you found and put on.
    this.worn = { head: null, headgear: null, top: null, vest: null, shirt: null, legs: null, leggear: null, back: null, wrist: null };
    this.maxHp = PLAYER_CFG.maxHp;
    this.role = null;  // who you were before (see ROLES)
    this.perks = {};   // what your role changes
    this.flashlight = false;
    this.stepT = 0;
    this.attackCd = 0;
    this.hurtCd = 0;
    this.action = null;
    this.walkPhase = 0;
    this.ammo = { rounds: 0, shells: 0 };     // spare ammo, in your pockets
    this.loaded = { pistol: 0, shotgun: 0 };  // in the gun
    this.reload = null;
    this.fireCd = 0;
    this.recoilT = 0;
    this.throwT = 0;
    this.bashT = 0;        // a bash playing (see BASH)
    this.bashCd = 0;       // until the next bash
    this.bashKind = null;  // 'butt', 'whip' or 'shove'
    this.takedownT = 0;    // a silent knife kill playing
  }

  // Only the weapon from one of the three hand slots is ever in your hand. Not while driving.
  held() {
    if (this.vehicle || !this.hand) return null;
    return this[this.hand];
  }

  gunInHand() {
    const id = this.held();
    return id && ITEMS[id].kind === 'gun' ? id : null;
  }

  meleeInHand() {
    const id = this.held();
    return id && ITEMS[id].kind === 'weapon' ? id : null;
  }

  owns(id) { return this.primary === id || this.secondary === id || this.melee === id || this.inv.includes(id); }

  // A weapon goes to its hand slot if that is free (and into your hand if you hold nothing);
  // anything else, and a spare weapon, goes in the bag.
  addItem(id) {
    const slot = ITEMS[id].slot;
    if (slot && !this[slot]) {
      this[slot] = id;
      if (!this.hand) this.hand = slot;
      return true;
    }
    const i = this.inv.indexOf(null);
    if (i < 0) return false;
    this.inv[i] = id;
    return true;
  }

  // A weapon from the bag into its hand slot; whatever was there goes in the bag in its place.
  swapIn(i) {
    const id = this.inv[i];
    const slot = ITEMS[id].slot;
    this.inv[i] = this[slot];
    this[slot] = id;
    this.hand = slot;
  }

  has(pred) { return this.inv.some(id => id && pred(id)); }

  // Take the first matching item out of the bag.
  takeFirst(pred) {
    const i = this.inv.findIndex(id => id && pred(id));
    if (i < 0) return null;
    const id = this.inv[i];
    this.inv[i] = null;
    return id;
  }

}

// ---------------------------------------------------------------- the dead

class Zombie {
  constructor(x, y, rng, night = false) {
    this.x = x;
    this.y = y;
    this.angle = rng() * Math.PI * 2;
    this.hp = ZOMBIE_CFG.hp;
    this.dead = false;
    this.deadT = 0;
    this.fallAngle = 0;
    this.night = night;
    this.tone = Math.random();      // how deep its voice is (not from rng: the town stays the same)
    this.state = 'wander';          // wander | investigate | linger
    this.anchor = { x, y };
    this.target = null;
    this.path = null;
    this.direct = false;
    this.needPath = false;
    this.forcePath = false;
    this.repathT = 0;
    this.wanderT = rng() * 3;
    this.wanderGoal = null;
    this.lingerT = 0;
    this.stunT = 0;
    this.alertT = 0;
    this.groanT = 3 + rng() * 10;
    this.snarlT = 0;
    this.bashing = null;
    this.bashT = 0;
    this.bashAnim = 0;
    this.grabbing = false;
    this.walkPhase = rng() * 10;
    this.stuckT = 0;
    this.stuckCount = 0;
    this.lastX = x;
    this.lastY = y;
    this.visitedHome = false;
    this.tone = rng();
    this.aware = 0;          // 0..1: how sure it is that it sees you
    this.seesPlayer = false; // chasing you by sight
    this.lookT = rng() * 0.12;
    this.los = false;
  }

  hear(x, y, source) {
    if (this.dead || source === 'groan' || this.seesPlayer) return;
    const moved = !this.target || Math.hypot(this.target.x - x, this.target.y - y) > 1.5;
    if (this.state !== 'investigate') this.alertT = 0.9;
    this.target = { x, y };
    this.state = 'investigate';
    this.lingerT = 0;
    if (moved) this.needPath = true;
  }

  update(dt, game) {
    if (this.dead) {
      this.deadT += dt;
      return;
    }
    const p = game.player;
    this.alertT = Math.max(0, this.alertT - dt);
    this.bashAnim = Math.max(0, this.bashAnim - dt);
    // Moaning as they wander; growling, more often, once they are after something.
    this.groanT -= dt;
    if (this.groanT <= 0) {
      const hunting = this.seesPlayer || this.state === 'investigate';
      this.groanT = hunting ? 2.5 + game.rng() * 3 : 5 + game.rng() * 8;
      game.noise.emit(this.x, this.y, hunting ? NOISE.growl : NOISE.groan, hunting ? 'growl' : 'groan', { silent: true, from: this });
    }
    if (this.stunT > 0) {
      this.stunT -= dt;
      this.grabbing = false;
      this.bashing = null;
      return;
    }

    // Anything they bump into, they grab.
    // (Behind a vehicle's doors you are out of reach: they pound on the body instead.)
    if (!p.dead && !p.vehicle && Math.hypot(p.x - this.x, p.y - this.y) < ZOMBIE_CFG.radius + PLAYER_CFG.radius + 0.1) {
      this.grabbing = true;
      this.bashing = null;
      this.angle = Math.atan2(p.y - this.y, p.x - this.x);
      this.target = { x: p.x, y: p.y };
      this.state = 'investigate';
      // Nails while it holds you, and now and then a bite. Thick clothes keep some of both off.
      game.hurtPlayer(ZOMBIE_CFG.scratch * (1 - game.defense().scratch / 100) * dt);
      if (this.biteT === undefined) this.biteT = 0.5 + game.rng() * 0.8;
      this.biteT -= dt;
      if (this.biteT <= 0) {
        const [a, b] = ZOMBIE_CFG.biteEvery;
        this.biteT = a + game.rng() * (b - a);
        game.bitePlayer(this);
      }
      this.snarl(dt, game);
      return;
    }
    this.grabbing = false;
    this.biteT = undefined;

    this.look(dt, game);
    const boost = this.night || game.isNight() ? ZOMBIE_CFG.nightBoost : 1;
    if (this.bashing) this.updateBash(dt, game, boost);
    else if (this.state === 'investigate') this.updateInvestigate(dt, game, ZOMBIE_CFG.chaseSpeed * boost);
    else if (this.state === 'linger') this.updateLinger(dt, game);
    else this.updateWander(dt, game, ZOMBIE_CFG.wanderSpeed * boost);

    this.checkStuck(dt, game);
  }

  // How far it can spot you right now: shorter at night, and when you sneak.
  sightRange(game) {
    const S = ZOMBIE_SIGHT;
    let base = S[game.phase()];
    // A flashlight in the dark gives you away from farther off.
    const p = game.player;
    if (p.flashlight && !p.vehicle && game.phase() !== 'day') base = Math.max(base, S.lit);
    base *= game.perk('seen', 1); // a scout ranger is hard to spot
    if (this.seesPlayer) return base * S.keep;
    return base * (game.player.mode === 'sneak' ? S.sneak : 1);
  }

  // It watches the way it faces. Spotting you takes a moment, quicker when you are close
  // or running; duck out of sight in time and it loses interest.
  look(dt, game) {
    const p = game.player;
    if (p.dead) {
      this.aware = 0;
      this.seesPlayer = false;
      return;
    }
    const S = ZOMBIE_SIGHT;
    const range = this.sightRange(game);
    const dx = p.x - this.x;
    const dy = p.y - this.y;
    const d = Math.hypot(dx, dy);
    let inView = d <= range;
    if (inView && !this.seesPlayer && d > S.near) {
      let off = Math.atan2(dy, dx) - this.angle;
      off = Math.atan2(Math.sin(off), Math.cos(off));
      inView = Math.abs(off) <= (S.fov * Math.PI) / 360;
    }
    if (inView) {
      this.lookT -= dt;
      if (this.lookT <= 0) {
        this.lookT = 0.12;
        this.los = hasLineOfSight(game.map, this.x, this.y, p.x, p.y);
      }
    } else {
      this.los = false;
      this.lookT = 0;
    }
    const seen = inView && this.los;

    if (seen) {
      const close = 1 - d / Math.max(range, 0.01);
      const rate = ((0.5 + 2.5 * close) * (p.mode === 'run' ? 1.6 : 1)) / S.notice;
      this.aware = Math.min(1, this.aware + dt * rate);
      if (!this.seesPlayer && this.aware > 0.3 && !this.bashing) {
        this.angle = lerpAngle(this.angle, Math.atan2(dy, dx), Math.min(1, dt * 3)); // "huh?"
      }
    } else {
      this.aware = Math.max(0, this.aware - dt * 0.35);
    }

    if (seen && this.aware >= 1) {
      if (!this.seesPlayer) {
        this.seesPlayer = true;
        this.alertT = 1.2;
        this.snarlT = 0;
        this.snarl(0, game); // the snarl carries, and the ones nearby come too
      }
      const moved = !this.target || Math.hypot(this.target.x - p.x, this.target.y - p.y) > 1;
      this.target = { x: p.x, y: p.y };
      this.state = 'investigate';
      this.lingerT = 0;
      this.bashing = null;
      if (moved) this.needPath = true;
    } else if (this.seesPlayer && !seen) {
      this.seesPlayer = false; // it goes on to where it last saw you
      this.needPath = true;
    }
  }

  snarl(dt, game) {
    this.snarlT -= dt;
    if (this.snarlT <= 0) {
      this.snarlT = 1.5;
      game.noise.emit(this.x, this.y, NOISE.snarl, 'snarl', { from: this });
    }
  }

  steer(dt, game, tx, ty, speed) {
    const dx = tx - this.x;
    const dy = ty - this.y;
    const d = Math.hypot(dx, dy) || 1;
    this.angle = lerpAngle(this.angle, Math.atan2(dy, dx), Math.min(1, dt * 7));
    const terrain = TERRAIN_SPEED[game.map.get(Math.floor(this.x), Math.floor(this.y))] || 1;
    const step = Math.min(d, speed * terrain * dt);
    moveEntity(game.map, this, (dx / d) * step, (dy / d) * step, ZOMBIE_CFG.radius);
    this.walkPhase += step * 5;
  }

  planRoute(game) {
    const map = game.map;
    const t = this.target;
    this.needPath = false;
    this.repathT = 0.5;
    const d = Math.hypot(t.x - this.x, t.y - this.y);
    if (!this.forcePath && d < 14 && isClearWalk(map, this.x, this.y, t.x, t.y, ZOMBIE_CFG.radius * 0.9)) {
      this.direct = true;
      this.path = null;
      return true;
    }
    this.forcePath = false;
    this.direct = false;
    this.path = Path.find(map, this.x, this.y, t.x, t.y, d > 14 ? 16000 : 6000);
    return !!this.path;
  }

  arrive(game) {
    this.state = 'linger';
    this.lingerT = 3 + game.rng() * 4;
    this.path = null;
    this.direct = false;
    this.needPath = false;
    this.anchor = { x: this.x, y: this.y };
  }

  updateInvestigate(dt, game, speed) {
    const map = game.map;
    const t = this.target;
    if (Math.hypot(t.x - this.x, t.y - this.y) < 0.45) {
      this.arrive(game);
      return;
    }
    this.repathT -= dt;
    const noRoute = !this.direct && !this.path;
    if ((this.needPath && this.repathT <= 0) || noRoute) {
      if (!this.planRoute(game)) {
        this.arrive(game);
        return;
      }
    }

    if (this.direct) {
      this.steer(dt, game, t.x, t.y, speed);
      return;
    }
    if (!this.path.length) {
      this.direct = true;
      return;
    }
    const n = this.path[0];
    const cx = n.x + 0.5;
    const cy = n.y + 0.5;
    const tile = map.get(n.x, n.y);
    if ((tile === T.DOOR || tile === T.WINDOW) && map.opening(n.x, n.y).isClosed()) {
      if (Math.hypot(cx - this.x, cy - this.y) < 0.95) {
        this.bashing = map.opening(n.x, n.y);
        this.bashT = 0.2;
        return;
      }
    } else if (Math.hypot(cx - this.x, cy - this.y) < 0.3) {
      this.path.shift();
      return;
    }
    this.steer(dt, game, cx, cy, speed);
  }

  updateBash(dt, game, boost) {
    const o = this.bashing;
    if (!o.isClosed()) {
      this.bashing = null;
      return;
    }
    this.angle = Math.atan2(o.y + 0.5 - this.y, o.x + 0.5 - this.x);
    o.hp -= dt * boost;
    this.bashT -= dt;
    if (this.bashT <= 0) {
      this.bashT = 0.9 + game.rng() * 0.3;
      this.bashAnim = 0.25;
      game.noise.emit(o.x + 0.5, o.y + 0.5, o.kind === 'door' ? NOISE.bashDoor : NOISE.bashWindow, 'bash', { from: this });
    }
    if (o.hp <= 0) {
      game.breakOpening(o);
      this.bashing = null;
    }
  }

  updateLinger(dt, game) {
    this.lingerT -= dt;
    this.angle += Math.sin(this.walkPhase + game.playTime) * dt * 0.6;
    if (this.lingerT <= 0) {
      this.state = 'wander';
      this.anchor = { x: this.x, y: this.y };
      this.wanderT = 0;
    }
  }

  updateWander(dt, game, speed) {
    this.wanderT -= dt;
    if (this.wanderGoal) {
      const d = Math.hypot(this.wanderGoal.x - this.x, this.wanderGoal.y - this.y);
      if (d < 0.3) this.wanderGoal = null;
      else this.steer(dt, game, this.wanderGoal.x, this.wanderGoal.y, speed);
    }
    if (this.wanderT <= 0) {
      this.wanderT = 3 + game.rng() * 5;
      for (let i = 0; i < 4; i++) {
        const a = game.rng() * Math.PI * 2;
        const r = 1 + game.rng() * 3.5;
        const gx = this.anchor.x + Math.cos(a) * r;
        const gy = this.anchor.y + Math.sin(a) * r;
        if (!game.map.blocksMove(Math.floor(gx), Math.floor(gy)) &&
            isClearWalk(game.map, this.x, this.y, gx, gy, ZOMBIE_CFG.radius)) {
          this.wanderGoal = { x: gx, y: gy };
          break;
        }
      }
    }
  }

  checkStuck(dt, game) {
    this.stuckT += dt;
    if (this.stuckT < 1.2) return;
    const moved = Math.hypot(this.x - this.lastX, this.y - this.lastY);
    if (this.state === 'investigate' && !this.bashing && moved < 0.15) {
      this.stuckCount++;
      if (this.stuckCount >= 3) {
        this.stuckCount = 0;
        this.arrive(game);
      } else {
        this.forcePath = true;
        this.needPath = true;
        this.repathT = 0;
        this.direct = false;
        this.path = null;
      }
    } else if (this.state !== 'investigate' || moved >= 0.15) {
      this.stuckCount = 0;
    }
    if (this.state === 'wander' && moved < 0.05 && this.wanderGoal) this.wanderGoal = null;
    this.lastX = this.x;
    this.lastY = this.y;
    this.stuckT = 0;
  }
}
