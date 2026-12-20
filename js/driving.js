'use strict';
// Driving: get in a jeepney, tricycle or car and go. Engines are loud; zombies are soft.
// These are methods of Game (mixed in at the bottom), kept here so game.js stays readable.

// Distance from a point to the outside of a vehicle's body (0 if inside).
function vehicleDist(v, x, y) {
  const def = VEHICLE_TYPES[v.kind];
  const c = Math.cos(v.angle);
  const s = Math.sin(v.angle);
  const dx = x - v.cx;
  const dy = y - v.cy;
  const lx = Math.abs(dx * c + dy * s) - def.len / 2;
  const ly = Math.abs(-dx * s + dy * c) - def.wid / 2;
  return Math.hypot(Math.max(lx, 0), Math.max(ly, 0));
}

const Driving = {
  // The parked vehicle you are standing next to, if any.
  vehicleNear(x, y, reach) {
    let best = null;
    let bestD = reach;
    for (const v of this.map.vehicles) {
      if (v === this.player.vehicle) continue;
      const d = vehicleDist(v, x, y);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  },

  enterVehicle(v) {
    const p = this.player;
    const def = VEHICLE_TYPES[v.kind];
    if (v.hp <= 0) {
      this.toast(`This ${def.name} is wrecked.`);
      return;
    }
    if (p.action) this.cancelAction();
    p.reload = null;
    unparkVehicle(this.map, v);
    p.vehicle = v;
    p.x = v.cx;
    p.y = v.cy;
    v.speed = 0;
    v.steer = 0;
    Sound.play('cardoor', 1);
    if (v.fuel <= 0) {
      v.running = false;
      this.toast(`The ${def.name} has no fuel. A gas can from your bag will fill it.`);
      return;
    }
    v.running = true;
    this.noise.emit(v.cx, v.cy, NOISE.engineStart, 'start', { fromPlayer: true });
    this.toast(`You start the ${def.name}. Fuel ${Math.round(v.fuel * 100)}%. W/S drive, A/D steer, Space horn, E get out.`);
  },

  exitVehicle() {
    const p = this.player;
    const v = p.vehicle;
    if (Math.abs(v.speed) > 2) {
      this.toast('Slow down first.');
      return;
    }
    const def = VEHICLE_TYPES[v.kind];
    const c = Math.cos(v.angle);
    const s = Math.sin(v.angle);
    const side = def.wid / 2 + 0.45;
    const end = def.len / 2 + 0.45;
    // The driver's door (left) first, then the right, then the ends.
    const spots = [[0.2, -side], [0.2, side], [-0.6, -side], [-0.6, side], [-end, 0], [end, 0]];
    for (const [lx, ly] of spots) {
      const x = v.cx + lx * c - ly * s;
      const y = v.cy + lx * s + ly * c;
      if (!this.spotFree(x, y)) continue;
      v.speed = 0;
      v.steer = 0;
      v.running = false;
      v.braking = false;
      p.vehicle = null;
      p.x = x;
      p.y = y;
      parkVehicle(this.map, v);
      Sound.play('cardoor', 1);
      return;
    }
    this.toast('No room to get out here.');
  },

  spotFree(x, y) {
    const r = PLAYER_CFG.radius;
    for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      if (this.map.blocksMove(Math.floor(x + dx), Math.floor(y + dy))) return false;
    }
    return true;
  },

  // Vehicles stay on open ground: roads, yards, fields. Not through walls, trees, water or parked cars.
  blocksVehicle(tx, ty) {
    const t = this.map.get(tx, ty);
    if (!GROUND.has(t)) return true;
    return this.map.bld[this.map.idx(tx, ty)] >= 0;
  },

  vehicleFree(v, cx, cy, ang) {
    const def = VEHICLE_TYPES[v.kind];
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const hl = def.len / 2;
    const hw = def.wid / 2;
    const nl = Math.ceil(def.len / 0.4);
    const nw = Math.ceil(def.wid / 0.4);
    const hit = (lx, ly) => this.blocksVehicle(Math.floor(cx + lx * c - ly * s), Math.floor(cy + lx * s + ly * c));
    for (let i = 0; i <= nl; i++) {
      const lx = -hl + (i / nl) * def.len;
      if (hit(lx, -hw) || hit(lx, hw)) return false;
    }
    for (let j = 1; j < nw; j++) {
      const ly = -hw + (j / nw) * def.wid;
      if (hit(-hl, ly) || hit(hl, ly)) return false;
    }
    return true;
  },

  updateDriving(dt) {
    const p = this.player;
    const v = p.vehicle;
    const def = VEHICLE_TYPES[v.kind];
    const map = this.map;
    const up = Input.down('w') || Input.down('arrowup');
    const down = Input.down('s') || Input.down('arrowdown');
    const left = Input.down('a') || Input.down('arrowleft');
    const right = Input.down('d') || Input.down('arrowright');
    const on = v.running && v.fuel > 0 && v.hp > 0;
    const grip = DRIVE_GRIP[map.get(Math.floor(v.cx), Math.floor(v.cy))] ?? 0.5;
    const top = def.maxSpeed * grip * this.perk('carSpeed', 1);
    let throttle = (up ? 1 : 0) - (down ? 1 : 0);
    let want = (right ? 1 : 0) - (left ? 1 : 0);
    // The touch stick: point where you want to go. Behind you means brake, then back up that way.
    const st = Input.stick;
    if (st && st.active && st.mag > 0.2) {
      const goal = Math.atan2(st.y, st.x);
      const diff = angleDiff(goal, v.angle);
      if (Math.abs(diff) < 1.9) {
        throttle = Math.min(1, st.mag * 1.15);
        want = clamp(diff * 2.2, -1, 1);
      } else {
        throttle = -Math.min(1, st.mag * 1.15);
        want = -clamp(angleDiff(goal, v.angle + Math.PI) * 2.2, -1, 1);
      }
    }

    // Throttle, brake, reverse; let go and it rolls to a stop.
    if (throttle > 0 && on) v.speed += (v.speed < 0 ? def.brake : def.accel * throttle) * dt;
    else if (throttle < 0 && v.speed > 0.2) v.speed -= def.brake * -throttle * dt;
    else if (throttle < 0 && on) v.speed -= def.accel * 0.6 * -throttle * dt;
    else v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (on ? 2 : 3.5) * dt);
    v.braking = throttle < 0 && v.speed > 0.2;
    if (v.speed > top) v.speed = Math.max(top, v.speed - 8 * dt); // bogged down off the road
    v.speed = Math.max(v.speed, -def.maxSpeed * 0.35);

    // Steering: tight when slow, gentler when fast, backwards in reverse.
    v.steer += (want - v.steer) * Math.min(1, dt * 8);
    const sp = Math.abs(v.speed);
    const turn = v.steer * def.turn * Math.min(1, sp / 3) / (1 + sp * 0.04) * Math.sign(v.speed);
    const na = v.angle + turn * dt;
    const nx = v.cx + Math.cos(na) * v.speed * dt;
    const ny = v.cy + Math.sin(na) * v.speed * dt;
    if (this.vehicleFree(v, nx, ny, na)) {
      v.cx = nx;
      v.cy = ny;
      v.angle = na;
    } else {
      const dx = Math.cos(v.angle) * v.speed * dt;
      const dy = Math.sin(v.angle) * v.speed * dt;
      const step = Math.hypot(dx, dy);
      if (this.vehicleFree(v, v.cx + dx, v.cy + dy, v.angle)) {
        v.cx += dx; // it can go straight on, just not turn here
        v.cy += dy;
      } else if (Math.abs(dx) > step * 0.5 && this.vehicleFree(v, v.cx + dx, v.cy, v.angle)) {
        this.scrape(v, sp, dt); // a glancing hit: slide along the wall
        v.cx += dx;
      } else if (Math.abs(dy) > step * 0.5 && this.vehicleFree(v, v.cx, v.cy + dy, v.angle)) {
        this.scrape(v, sp, dt);
        v.cy += dy;
      } else {
        this.crash(v, sp); // head on
      }
    }

    // Fuel.
    if (on) {
      v.fuel = Math.max(0, v.fuel - (sp * dt + dt * 0.3) * def.fuelUse * this.perk('fuel', 1));
      if (v.fuel === 0) {
        v.running = false;
        this.toast(`The ${def.name} sputters and dies. Out of fuel.`);
      }
    }

    // The engine is heard all around, louder the harder you drive.
    v.noiseT -= dt;
    if (on && v.noiseT <= 0) {
      v.noiseT = 0.7;
      this.noise.emit(v.cx, v.cy, NOISE.engine + sp * NOISE.enginePerSpeed, 'engine', { fromPlayer: true });
    }
    this.hornT = Math.max(0, (this.hornT || 0) - dt);
    p.x = v.cx;
    p.y = v.cy;
    p.angle = v.angle;
  },

  scrape(v, sp, dt) {
    v.speed *= Math.exp(-dt * 2.5);
    if (sp > 3) v.hp -= sp * 0.4 * dt * this.perk('carHurt', 1);
    v.scrapeT = (v.scrapeT || 0) - dt;
    if (sp > 3 && v.scrapeT <= 0) {
      v.scrapeT = 0.5;
      this.noise.emit(v.cx, v.cy, NOISE.carhit, 'carhit', { fromPlayer: true });
    }
    if (v.hp <= 0 && v.running) this.wreck(v);
  },

  crash(v, sp) {
    const def = VEHICLE_TYPES[v.kind];
    v.speed = -v.speed * 0.25;
    if (sp < 2.5) return;
    v.hp -= (sp - 3) * 5.5 * this.perk('carHurt', 1);
    const fx = v.cx + Math.cos(v.angle) * def.len / 2 * Math.sign(-v.speed || 1);
    const fy = v.cy + Math.sin(v.angle) * def.len / 2 * Math.sign(-v.speed || 1);
    this.noise.emit(fx, fy, NOISE.crash, 'crash', { fromPlayer: true });
    this.fx.push({ kind: 'crash', x: fx, y: fy, power: sp });
    if (def.open) this.hurtPlayer((sp - 2.5) * 3); // nothing between you and the wall
    if (v.hp <= 0) this.wreck(v);
  },

  wreck(v) {
    v.hp = 0;
    v.running = false;
    this.toast(`The ${VEHICLE_TYPES[v.kind].name} is wrecked. Get out ({e}).`);
  },

  honk() {
    const v = this.player.vehicle;
    if (this.hornT > 0 || v.hp <= 0) return;
    this.hornT = 0.5;
    this.noise.emit(v.cx, v.cy, NOISE.horn, 'horn', { fromPlayer: true });
  },

  // Zombies against the vehicle you are driving: fast, they go under; slow, they pound on it.
  vehicleContacts(dt) {
    for (const z of this.zombies) if (z.carHitT > 0) z.carHitT -= dt;
    const v = this.player.vehicle;
    if (!v) return;
    const def = VEHICLE_TYPES[v.kind];
    const c = Math.cos(v.angle);
    const s = Math.sin(v.angle);
    const hl = def.len / 2 + ZOMBIE_CFG.radius;
    const hw = def.wid / 2 + ZOMBIE_CFG.radius;
    const sp = Math.abs(v.speed);
    let pounding = 0;
    for (const z of this.zombies) {
      if (z.dead) continue;
      const dx = z.x - v.cx;
      const dy = z.y - v.cy;
      if (dx * dx + dy * dy > (hl + 1.5) ** 2) continue;
      const lx = dx * c + dy * s;
      const ly = -dx * s + dy * c;
      if (Math.abs(lx) >= hl + 0.15 || Math.abs(ly) >= hw + 0.15) continue;
      // Touching it while it is slow: they pound on it.
      if (sp < 1.5 && z.stunT <= 0) {
        pounding++;
        if (z.bashAnim <= 0 && Math.random() < dt * 1.5) z.bashAnim = 0.25;
        z.angle = Math.atan2(v.cy - z.y, v.cx - z.x);
      }
      const inside = Math.abs(lx) < hl && Math.abs(ly) < hw;
      if (!inside) continue;
      if (sp > 2.5 && !(z.carHitT > 0)) {
        const dmg = sp > 7 ? 3 : sp > 4.5 ? 2 : 1;
        const dir = Math.sign(v.speed) || 1;
        const side = ly >= 0 ? 1 : -1;
        let ux = c * dir - s * side * 0.6;
        let uy = s * dir + c * side * 0.6;
        const n = Math.hypot(ux, uy);
        ux /= n;
        uy /= n;
        z.carHitT = 0.6;
        this.damageZombie(z, dmg, ux, uy, 0.9 + sp * 0.08, 1.8);
        v.speed *= 0.86;
        v.hp -= 3 * this.perk('carHurt', 1);
        this.noise.emit(z.x, z.y, NOISE.carhit, 'carhit', { fromPlayer: true });
        this.fx.push({ kind: 'blood', x: z.x, y: z.y, angle: Math.atan2(uy, ux) });
        if (v.hp <= 0) this.wreck(v);
        if (z.dead) continue;
      }
      // Push it out of the body, the short way.
      const penX = hl - Math.abs(lx);
      const penY = hw - Math.abs(ly);
      const px = penX < penY ? Math.sign(lx) * penX : 0;
      const py = penX < penY ? 0 : Math.sign(ly) * penY;
      moveEntity(this.map, z, px * c - py * s, px * s + py * c, ZOMBIE_CFG.radius);
    }
    // Soldiers are pushed aside too, not driven through.
    for (const so of this.soldiers || []) {
      if (so.dead) continue;
      const dx = so.x - v.cx;
      const dy = so.y - v.cy;
      if (dx * dx + dy * dy > (hl + 1.5) ** 2) continue;
      const lx = dx * c + dy * s;
      const ly = -dx * s + dy * c;
      const shl = def.len / 2 + 0.3;
      const shw = def.wid / 2 + 0.3;
      if (Math.abs(lx) >= shl || Math.abs(ly) >= shw) continue;
      const penX = shl - Math.abs(lx);
      const penY = shw - Math.abs(ly);
      const px = penX < penY ? Math.sign(lx) * penX : 0;
      const py = penX < penY ? 0 : Math.sign(ly) * penY;
      moveEntity(this.map, so, px * c - py * s, px * s + py * c, 0.3);
      if (sp > 4) v.speed *= 0.9;
    }
    if (pounding) {
      v.hp -= pounding * 3 * dt * this.perk('carHurt', 1);
      // A tricycle is open at the sides, and a wreck has no glass left: they reach right in.
      if (def.open || v.hp <= 0) this.hurtPlayer(pounding * ZOMBIE_CFG.grabDps * 0.5 * dt);
      v.bangT = (v.bangT || 0) - dt;
      if (v.bangT <= 0) {
        v.bangT = 0.9;
        this.noise.emit(v.cx, v.cy, NOISE.bashDoor, 'bash');
      }
      if (v.hp <= 0 && v.running) this.wreck(v);
    }
  },

  // A gas can, poured into the vehicle you are in or standing next to.
  refuel(it) {
    const p = this.player;
    const v = p.vehicle || this.vehicleNear(p.x, p.y, 1.5);
    if (!v) {
      this.toast('Stand next to a vehicle to pour it in.');
      return false;
    }
    const def = VEHICLE_TYPES[v.kind];
    if (v.fuel >= 0.98) {
      this.toast(`The ${def.name}'s tank is full.`);
      return false;
    }
    v.fuel = Math.min(1, v.fuel + it.fuel);
    Sound.play('search', 1);
    this.toast(`You pour in the gas. Fuel ${Math.round(v.fuel * 100)}%.`);
    if (p.vehicle === v && !v.running && v.hp > 0) {
      v.running = true;
      this.noise.emit(v.cx, v.cy, NOISE.engineStart, 'start', { fromPlayer: true });
    }
    return true;
  },
};

Object.assign(Game.prototype, Driving);
