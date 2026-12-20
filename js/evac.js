'use strict';
// The quiet morning before the outbreak, and the evacuation camp (the way out).
// These are methods of Game, mixed in at the bottom.

const OUTBREAK_AT = 14 * 60; // Day 1, 2 pm. Until then the town is quiet: get ready.
const CAMP = {
  radius: 10,       // the fence
  minFromHome: 450, // never closer than this to where you start
  farShare: 0.75,   // and only among the spots at least 75% as far as the farthest good one
  holdSec: 300,     // real seconds you hold the camp, from the flare going up, until the helicopter (five minutes)
  callSec: 3,       // how long the radio call takes
  flareSec: 30,     // how long the flare burns in the sky
  waveEvery: 16,
  crateEvery: 25,   // the soldiers refill the ammo crate this often
  waveFrom: [32, 42], // how far out each wave starts
  heliTime: 9,      // seconds from the first sound of the rotors to touchdown
};

// Which way something is, as the compass reads on the map (up is north).
function compassWord(dx, dy) {
  const words = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  const a = Math.atan2(dy, dx);
  return words[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

const Evac = {
  // ------------------------------------------------------------ before it starts

  // What a sensible person would have before it starts. Shown as a checklist.
  readiness() {
    const p = this.player;
    const has = kind => p.has(id => ITEMS[id].kind === kind);
    return [
      ['Food and water', has('food') && has('water')],
      ['Bandages or medicine', has('heal') || has('medicine')],
      ['A weapon', !!(p.primary || p.secondary || p.melee)],
      ['Plywood for the windows', has('plank')],
      ['Fuel for a ride out', has('fuel')],
    ];
  },

  // Real seconds until it starts, at the current pace.
  outbreakIn() {
    if (this.outbreak) return 0;
    const rate = (840 / TIME_CFG.dayRealSec) * (this.resting ? TIME_CFG.restBoost : 1);
    return Math.max(0, (OUTBREAK_AT - this.clock) / rate);
  },

  updateOutbreak() {
    if (this.outbreak || this.day > 1 || this.clock < OUTBREAK_AT) return;
    this.startOutbreak();
  },

  startOutbreak() {
    this.outbreak = true;
    this.resting = false;
    const c = this.camp;
    const p = this.player;
    Sound.play('siren', 1);
    this.toast('It has started. They are in the streets.');
    const d = Math.round(Math.hypot(c.x - p.x, c.y - p.y) / 10) * 10;
    this.toast(`Radio: an evacuation camp is open ${d} m ${compassWord(c.x - p.x, c.y - p.y)}, ${c.place}. Get there.`);
    this.popT = 0;
    this.updatePopulation(0, true);
  },

  // ------------------------------------------------------------ the camp

  // Somewhere open and by a road, far across town from where you start: a court, a plaza, a field.
  placeCamp() {
    const m = this.map;
    const S = m.w;
    const home = this.homeCenter;
    this.soldiers = [];
    this.checkpoints = [];
    const openAt = (x, y) => {
      const t = m.get(x, y);
      return (t === T.GRASS || t === T.ROAD || t === T.DIRT || t === T.PAVED || t === T.COURT) && m.bld[m.idx(x, y)] < 0;
    };
    const found = [];
    for (let i = 0; i < 9000; i++) {
      const x = 30 + Math.floor(this.rng() * (S - 60));
      const y = 30 + Math.floor(this.rng() * (S - 60));
      const d = Math.hypot(x - home.x, y - home.y);
      if (d < CAMP.minFromHome || !openAt(x, y)) continue;
      let open = 0;
      let total = 0;
      let flat = 0;
      for (let dy = -10; dy <= 10; dy += 2) {
        for (let dx = -10; dx <= 10; dx += 2) {
          if (dx * dx + dy * dy > 100) continue;
          total++;
          if (openAt(x + dx, y + dy)) open++;
          const t = m.get(x + dx, y + dy);
          if (t === T.COURT || t === T.PAVED) flat++;
        }
      }
      if (open / total < 0.85) continue;
      // A road at the gate.
      let gate = null;
      for (let r = 10; r <= 15 && !gate; r++) {
        for (let k = 0; k < 32; k++) {
          const a = (k / 32) * Math.PI * 2;
          if (m.get(Math.floor(x + Math.cos(a) * r), Math.floor(y + Math.sin(a) * r)) === T.ROAD) {
            gate = a;
            break;
          }
        }
      }
      if (gate === null) continue;
      const score = open / total + (flat / total) * 0.6 + this.rng() * 0.5;
      found.push({ x: x + 0.5, y: y + 0.5, gate, score, d });
    }
    // The far side of town: the best of the farthest good spots (the random part of the score
    // decides between them).
    const farthest = found.reduce((a, s) => Math.max(a, s.d), 0);
    let best = null;
    for (const s of found) {
      if (s.d < farthest * CAMP.farShare) continue;
      if (!best || s.score > best.score) best = s;
    }
    if (!best) {
      // Nowhere ideal: straight across town from home.
      best = { x: home.x + (home.x < S / 2 ? 520 : -520), y: home.y, gate: Math.PI, score: 0 };
      best.x = clamp(best.x, 40, S - 40);
    }
    const c = { x: best.x, y: best.y, gate: best.gate, fireT: 0, warned: false };
    c.place = this.campPlace(c);
    // Tents in two rows facing the gate, soldiers at the gate and round the fence.
    const ux = Math.cos(c.gate);
    const uy = Math.sin(c.gate);
    const at = (f, s) => ({ x: c.x + ux * f - uy * s, y: c.y + uy * f + ux * s });
    c.tents = [[-4.5, -3.6], [-4.5, 0], [-4.5, 3.6], [0.4, -4.2], [0.4, 4.2]].map(([f, s], i) => ({
      ...at(f, s), angle: c.gate, medical: i === 1,
    }));
    // Soldiers at the gate, round the fence and by the medical tent. They move, and they can fall.
    for (const [f, s] of [[9.2, -1.6], [9.2, 1.6], [-8.6, 4.5], [-8.6, -4.5], [-1, 7.6], [-1, -7.6]]) {
      const q = at(f, s);
      this.addSoldier(q.x, q.y, Math.atan2(q.y - c.y, q.x - c.x), c);
    }
    c.lights = [at(6, -7), at(6, 7), at(-7, 0)];
    // The radio table by the tents: call headquarters from it; the flare gun is on it after the call.
    c.radio = { ...at(-2.6, -1.9), angle: c.gate, gun: false };
    c.flare = null;
    c.crate = { ...at(6.4, -3.4), angle: c.gate, t: 0, every: CAMP.crateEvery, rounds: 8, shells: 4 };
    // Supplies for whoever makes it here: a weapon rack, a medical box, food and water.
    c.supplies = [
      { kind: 'weapons', label: 'weapon rack', ...at(6.4, 3.4), angle: c.gate, items: ['shotgun', 'pistol', 'machete'] },
      { kind: 'medical', label: 'medical box', ...at(-2.6, 1.9), angle: c.gate, items: ['bandage', 'bandage', 'medicine', 'bandage'] },
      { kind: 'food', label: 'food box', ...at(2.4, -6.3), angle: c.gate, items: ['water', 'sardines', 'water', 'noodles', 'banana'] },
    ];
    this.camp = c;
    this.placeCheckpoints();
  },

  // The nearest named street, for the radio.
  campPlace(c) {
    const m = this.map;
    let best = null;
    let bestD = Infinity;
    for (let dy = -45; dy <= 45; dy++) {
      for (let dx = -45; dx <= 45; dx++) {
        const x = Math.floor(c.x) + dx;
        const y = Math.floor(c.y) + dy;
        if (!m.inside(x, y)) continue;
        const r = m.roadAt[y * m.w + x];
        if (r < 0 || !m.roads[r].name) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = m.roads[r].name;
        }
      }
    }
    return best ? 'off ' + best : 'in town';
  },

  // Soldiers drop anything that comes too close, and you are safe inside the fence.
  // Soldiers everywhere, the checkpoints' pull on the dead, the crates, and the hold.
  updateCamp(dt) {
    const c = this.camp;
    if (!c) return;
    this.updateSoldiers(dt);
    for (const k of this.crates()) k.t = Math.max(0, k.t - dt);
    if (!this.outbreak) return;
    this.updateCheckpoints(dt);
    this.updateHold(dt);
  },

  // ------------------------------------------------------------ holding the camp

  // You made it in through the fence. First the radio (call headquarters), then the flare gun (show
  // the pilot where you are); then the camp has to last until the helicopter. phase: 'radio',
  // 'flare', then 'hold'.
  startHold() {
    const c = this.camp;
    c.hold = { phase: 'radio', left: CAMP.holdSec, waveT: 8, wave: 0, away: false };
    c.crate.t = 0;
    Sound.play('search', 1);
    this.toast('Soldier: "You made it. Get on the radio by the tents and call headquarters. They will send the helicopter."');
  },

  // E at the radio table: a few seconds on the radio (moving away cuts it short).
  callHQ() {
    const p = this.player;
    if (p.action) return;
    this.startAction({ type: 'radio', dur: CAMP.callSec, label: 'Calling headquarters' });
    this.toast('You: "Headquarters, this is the camp in Nasugbu. We need a way out. Over."');
  },

  finishCall() {
    const c = this.camp;
    c.hold.phase = 'flare';
    c.radio.gun = true;
    Sound.play('click', 1);
    this.toast('Headquarters: "Copy, Nasugbu. A helicopter is ready. Fire a flare so the pilot can find you. The flare gun is on the radio table."');
  },

  // E at the radio table once the call is done: take the flare gun.
  takeFlareGun() {
    const c = this.camp;
    if (!c.radio.gun) return;
    if (!this.player.addItem('flaregun')) {
      this.toast(`Your bag is full. Use or drop something first (${Input.touch ? 'BAG' : Keys.label('g')}).`);
      return;
    }
    c.radio.gun = false;
    Sound.play('pickup', 1);
    this.toast(`You take the flare gun. Fire it into the sky from inside the camp (${Input.touch ? 'USE' : Keys.label('e')}).`);
  },

  // Fire the flare (bag box i): it goes up red over the camp, the countdown starts, and every one
  // of the dead for a long way round sees it and comes.
  fireFlare(i) {
    const c = this.camp;
    const p = this.player;
    if (i < 0 || p.inv[i] !== 'flaregun') return;
    if (!c || !c.hold || c.hold.phase !== 'flare') {
      this.toast('Keep it for the camp: headquarters will tell you when.');
      return;
    }
    if (p.vehicle) {
      this.toast('Not while driving.');
      return;
    }
    if (!this.insideCamp(p.x, p.y)) {
      this.toast('Fire it from inside the camp, so the pilot comes down there.');
      return;
    }
    p.inv[i] = null;
    if (p.action) this.cancelAction();
    c.flare = { x: p.x, y: p.y, t: 0 };
    const h = c.hold;
    h.phase = 'hold';
    h.left = CAMP.holdSec;
    h.waveT = 6;
    Sound.play('bang', 1);
    this.noise.emit(p.x, p.y, NOISE.gunshot, 'bang', { fromPlayer: true });
    this.toast('Headquarters: "We see your flare. The helicopter is five minutes out. Hold the camp."');
  },

  // Where the waves are headed: the middle of the camp, by the medical tent.
  campHeart() {
    const c = this.camp;
    const tent = c.tents.find(t => t.medical);
    return tent ? { x: tent.x + Math.cos(c.gate) * 2.1, y: tent.y + Math.sin(c.gate) * 2.1 } : { x: c.x, y: c.y };
  },

  updateHold(dt) {
    const c = this.camp;
    const h = c.hold;
    if (!h) return;
    if (c.flare) c.flare.t += dt;
    if (h.phase !== 'hold') return; // still on the radio or the flare: nothing coming yet
    const p = this.player;
    const near = Math.hypot(p.x - c.x, p.y - c.y) < CAMP.radius + 18;
    if (!near && !h.away) this.toast('Get back to the camp. They will not hold it without you.');
    h.away = !near;
    h.waveT -= dt;
    if (h.waveT <= 0 && !(c.heli && c.heli.landed)) {
      h.waveT = CAMP.waveEvery;
      this.sendWave();
    }
    // Any of the pack that lost the trail picks it up again.
    h.nudgeT = (h.nudgeT || 0) - dt;
    if (h.nudgeT <= 0) {
      h.nudgeT = 3;
      const b = this.campHeart();
      for (const z of this.zombies) {
        if (z.wave && !z.dead && !z.seesPlayer && z.state !== 'investigate') {
          z.forcePath = true;
          z.hear(b.x + (this.rng() - 0.5) * 0.4, b.y + (this.rng() - 0.5) * 0.4, 'camp');
        }
      }
    }
    if (!c.heli) {
      if (near) h.left -= dt;
      if (h.left <= 0) {
        c.heli = { t: 0, landed: false, thumpT: 0 };
        this.toast('Rotors. The helicopter is coming in. Keep them off the landing!');
      }
      return;
    }
    // The helicopter: in over the rooftops, down in the middle of the camp.
    const heli = c.heli;
    heli.t += dt;
    heli.thumpT -= dt;
    const hp = this.heliPos();
    if (heli.thumpT <= 0) {
      heli.thumpT = 0.13;
      const d = Math.hypot(hp.x - p.x, hp.y - p.y);
      Sound.play('rotor', clamp(1.1 - d / 160, 0.15, 1));
      if (Math.floor(heli.t / 0.8) !== Math.floor((heli.t - 0.13) / 0.8)) this.noise.emit(hp.x, hp.y, 16, 'engine');
    }
    if (!heli.landed && heli.t >= CAMP.heliTime) {
      heli.landed = true;
      this.toast('It is down! Get in!');
    }
  },

  // Where the helicopter is, and how high (1 = up high, 0 = on the ground).
  heliPos() {
    const c = this.camp;
    const k = clamp(c.heli.t / CAMP.heliTime, 0, 1);
    const e = 1 - Math.pow(1 - k, 3);
    const from = c.gate + 0.5;
    const r = 150 * (1 - e);
    return { x: c.x + Math.cos(from) * r, y: c.y + Math.sin(from) * r, alt: 1 - e, angle: from + Math.PI };
  },

  // A pack of them from one side, drawn by the gunfire. Each wave bigger than the last.
  sendWave() {
    const c = this.camp;
    const h = c.hold;
    const m = this.map;
    h.wave++;
    const n = Math.min(12, 3 + Math.floor(h.wave * 0.6)) + (this.isNight() ? 2 : 0);
    // Pick a side with open ground to come from.
    let a0 = this.rng() * Math.PI * 2;
    for (let k = 0; k < 12; k++) {
      const r = (CAMP.waveFrom[0] + CAMP.waveFrom[1]) / 2;
      if (m.isOutdoorWalkable(Math.floor(c.x + Math.cos(a0) * r), Math.floor(c.y + Math.sin(a0) * r))) break;
      a0 += 0.55;
    }
    let sent = 0;
    for (let i = 0; i < n * 8 && sent < n; i++) {
      const a = a0 + (this.rng() - 0.5) * (0.5 + i * 0.02);
      const r = CAMP.waveFrom[0] + this.rng() * (CAMP.waveFrom[1] - CAMP.waveFrom[0]);
      const x = c.x + Math.cos(a) * r;
      const y = c.y + Math.sin(a) * r;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      if (!m.inside(tx, ty) || !m.isOutdoorWalkable(tx, ty) || m.blocksMove(tx, ty)) continue;
      const z = this.spawnZombie({ x: tx + 0.5, y: ty + 0.5 }, this.isNight());
      if (!z) break;
      z.wave = true;
      z.forcePath = true;
      // They go for the middle of the camp: whatever is not busy with you or the soldiers.
      const b = this.campHeart();
      z.hear(b.x + (this.rng() - 0.5) * 0.4, b.y + (this.rng() - 0.5) * 0.4, 'camp');
      sent++;
    }
    if (h.wave === 1) this.toast(`They heard the shooting. Here they come, from the ${compassWord(Math.cos(a0), Math.sin(a0))}.`);
    else this.toast(`More of them, from the ${compassWord(Math.cos(a0), Math.sin(a0))}.`);
  },

  insideCamp(x, y) {
    const c = this.camp;
    return !!c && Math.hypot(x - c.x, y - c.y) < CAMP.radius - 0.5;
  },

  // E at the landed helicopter: climb in. That is the way out.
  boardHeli() {
    const p = this.player;
    this.state = 'won';
    this.endReason = 'The helicopter came.';
    this.resting = false;
    p.action = null;
    Sound.play('cardoor', 1);
    Sound.play('win', 1);
    if (this.day > this.best) {
      this.best = this.day;
      saveBest(this.day);
    }
  },

  // Take the next thing from one of the camp's supply boxes.
  takeSupply(sup) {
    const p = this.player;
    const id = sup.items[0];
    if (!id) {
      this.toast(`The ${sup.label} is empty.`);
      return;
    }
    const it = ITEMS[id];
    if (it.kind === 'gun' && p.owns(id)) {
      // You have one: take its ammo instead.
      sup.items.shift();
      p.ammo[it.ammo] = (p.ammo[it.ammo] || 0) + it.mag;
      this.toast(`You already have a ${it.name.toLowerCase()}: you take its ${it.mag} ${ITEMS[it.ammo].name.toLowerCase()}.`);
    } else if (p.addItem(id)) {
      sup.items.shift();
      if (it.kind === 'gun') p.loaded[id] = it.mag;
      this.toast(`From the ${sup.label}: ${it.kind === 'gun' ? 'a loaded ' : ''}${it.name.toLowerCase()}.`);
    } else {
      this.toast(`Your bag is full. Use or drop something first (${Input.touch ? 'BAG' : Keys.label('g')}).`);
      return;
    }
    Sound.play('pickup', 1);
  },

  // The soldiers' ammo crate: a few rounds and shells, refilled every so often.
  takeCrate(k) {
    const p = this.player;
    if (k.t > 0) {
      this.toast(`The crate is empty. They refill it in ${Math.ceil(k.t)} s.`);
      return;
    }
    k.t = k.every;
    const more = this.perk('crate', 1); // they give a police officer more
    const rounds = Math.round(k.rounds * more);
    const shells = Math.round(k.shells * more);
    p.ammo.rounds = (p.ammo.rounds || 0) + rounds;
    p.ammo.shells = (p.ammo.shells || 0) + shells;
    Sound.play('pickup', 1);
    this.toast(shells ? `From the crate: ${rounds} pistol rounds and ${shells} shotgun shells.` : `From the crate: ${rounds} pistol rounds.`);
  },

  // Get in through the fence, then hold the camp until the helicopter.
  checkEvacuated() {
    if (!this.outbreak || this.state !== 'play') return;
    const p = this.player;
    if (this.camp.hold || !this.insideCamp(p.x, p.y)) return;
    this.startHold();
  },
};

Object.assign(Game.prototype, Evac);
