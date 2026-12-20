'use strict';
// Saving a run and putting it back (Continue).
// The town, its loot, the camp and the checkpoints all come from the run's seed, so a save keeps
// the seed and the home house, and then only what changed since the run began.

const clone = v => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));

const RunSave = {
  VERSION: 1,

  capture(game) {
    const p = game.player;
    const m = game.map;
    const c = game.camp;
    const openings = [];
    for (const [k, o] of m.openings) {
      const startHp = new Opening(o.kind, 0, 0, 0, 0, 0).hp;
      if (o.open || o.broken || o.boards > 0 || o.hp < startHp) openings.push([k, o.open, o.broken, o.boards, o.hp]);
    }
    const containers = [];
    m.furniture.forEach((f, i) => {
      if (f.container && (f.searched || f.touched)) containers.push([i, f.searched, f.items.slice()]);
    });
    return {
      v: RunSave.VERSION,
      savedAt: Date.now(),
      seed: game.seed,
      homeIndex: game.homeIndex,
      day: game.day,
      clock: game.clock,
      game: {
        playTime: game.playTime, homeHeat: game.homeHeat, nightVisitors: game.nightVisitors,
        stats: clone(game.stats), outbreak: game.outbreak, popT: game.popT,
      },
      player: {
        x: p.x, y: p.y, angle: p.angle, hp: p.hp, maxHp: p.maxHp, sneak: p.sneak,
        inv: p.inv.slice(), primary: p.primary, secondary: p.secondary, melee: p.melee, hand: p.hand,
        vehicle: p.vehicle ? p.vehicle.id : null,
        hunger: p.hunger, thirst: p.thirst, worn: clone(p.worn), role: p.role, perks: clone(p.perks),
        flashlight: p.flashlight, ammo: clone(p.ammo), loaded: clone(p.loaded),
      },
      openings,
      containers,
      vehicles: m.vehicles.map(v => [v.id, v.cx, v.cy, v.angle, v.fuel, v.hp]),
      ground: clone(game.ground),
      camp: {
        hold: clone(c.hold), heli: clone(c.heli), flare: clone(c.flare),
        radioGun: !!(c.radio && c.radio.gun),
        crate: [c.crate.t, c.crate.rounds, c.crate.shells],
        supplies: c.supplies.map(s => s.items.slice()),
        fireT: c.fireT, warned: c.warned,
      },
      layout: CHECKPOINT.layout,
      checkpoints: game.checkpoints.map(cp => [cp.spawnT, cp.crate.t, cp.crate.rounds, cp.crate.shells]),
      soldiers: game.soldiers.map(s => [s.x, s.y, s.angle, s.hp, s.dead, s.deadT, s.fallAngle, s.risen]),
      zombies: game.zombies.filter(z => !z.dead).map(z => [z.x, z.y, z.hp, !!z.night, z.uniform || false, !!z.wave]),
    };
  },

  // Builds the run again from its seed, then lays the save over it. Leaves game.state alone.
  restore(game, data) {
    if (!data || data.v !== RunSave.VERSION) throw new Error('This save is from another version of the game.');
    game.newGame(data.homeIndex, data.seed);
    game.toasts = [];
    const m = game.map;
    game.day = data.day;
    game.clock = data.clock;
    Object.assign(game, clone(data.game));

    for (const [k, open, broken, boards, hp] of data.openings) {
      const o = m.openings.get(k);
      if (o) Object.assign(o, { open, broken, boards, hp });
    }
    for (const [i, searched, items] of data.containers) {
      const f = m.furniture[i];
      if (f && f.container) Object.assign(f, { searched, items: items.slice(), touched: true });
    }
    // Every vehicle off the road first, then back where the save has it (yours stays unparked).
    const mine = data.player.vehicle;
    for (const v of m.vehicles) unparkVehicle(m, v);
    for (const [id, cx, cy, angle, fuel, hp] of data.vehicles) {
      const v = m.vehicles[id];
      if (!v) continue;
      Object.assign(v, { cx, cy, angle, fuel, hp, speed: 0, steer: 0, running: false, braking: false });
    }
    for (const v of m.vehicles) if (v.id !== mine) parkVehicle(m, v);

    game.ground = clone(data.ground) || [];
    const c = game.camp;
    const sc = data.camp;
    if (sc.hold) c.hold = clone(sc.hold);
    if (sc.heli) c.heli = clone(sc.heli);
    c.flare = clone(sc.flare);
    c.radio.gun = sc.radioGun;
    [c.crate.t, c.crate.rounds, c.crate.shells] = sc.crate;
    sc.supplies.forEach((items, i) => { if (c.supplies[i]) c.supplies[i].items = items.slice(); });
    c.fireT = sc.fireT;
    c.warned = sc.warned;
    // A save from before the checkpoints' layout changed keeps only the camp's soldiers: the
    // checkpoints are new, and so are the people at them.
    const sameLayout = data.layout === CHECKPOINT.layout;
    if (sameLayout) {
      data.checkpoints.forEach(([spawnT, t, rounds, shells], i) => {
        const cp = game.checkpoints[i];
        if (!cp) return;
        cp.spawnT = spawnT;
        Object.assign(cp.crate, { t, rounds, shells });
      });
    }
    data.soldiers.forEach(([x, y, angle, hp, dead, deadT, fallAngle, risen], i) => {
      const s = game.soldiers[i];
      if (s && (sameLayout || s.group === game.camp)) {
        Object.assign(s, { x, y, angle, hp, dead, deadT, fallAngle, risen, goal: null, moving: false });
      }
    });
    // The dead come back where they were, wandering (not each one's exact chase).
    game.zombies = data.zombies.map(([x, y, hp, night, uniform, wave]) => {
      const z = new Zombie(x, y, game.rng, night);
      z.hp = hp;
      if (uniform) z.uniform = uniform; // true: army, 'police': police blue
      if (wave) z.wave = true;
      return z;
    });

    const p = game.player;
    const sp = clone(data.player);
    Object.assign(p, {
      x: sp.x, y: sp.y, angle: sp.angle, hp: sp.hp, maxHp: sp.maxHp, sneak: sp.sneak,
      inv: sp.inv, primary: sp.primary, secondary: sp.secondary, melee: sp.melee, hand: sp.hand,
      hunger: sp.hunger, thirst: sp.thirst, worn: Object.assign(p.worn, sp.worn), role: sp.role,
      perks: sp.perks || {}, flashlight: sp.flashlight, ammo: sp.ammo, loaded: sp.loaded,
      vehicle: mine === null ? null : m.vehicles[mine] || null,
    });
    if (p.vehicle) {
      p.x = p.vehicle.cx;
      p.y = p.vehicle.cy;
    }
    game.outfit = null;
    game.mapStamp++;
  },

  // "Day 1 · 13:20", for the Continue button.
  label(data) {
    return `Day ${data.day} · ${formatClock(data.clock)}`;
  },
};
