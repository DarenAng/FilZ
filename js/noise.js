'use strict';
// Sound: how far noises carry and which zombies hear them.

// Visit every tile a straight line passes through, from (x0,y0) to (x1,y1).
// Stops early and returns true as soon as visit() returns true.
function gridLine(x0, y0, x1, y1, visit) {
  let tx = Math.floor(x0);
  let ty = Math.floor(y0);
  const ex = Math.floor(x1);
  const ey = Math.floor(y1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx !== 0 ? (dx > 0 ? tx + 1 - x0 : x0 - tx) * tDeltaX : Infinity;
  let tMaxY = dy !== 0 ? (dy > 0 ? ty + 1 - y0 : y0 - ty) * tDeltaY : Infinity;
  if (visit(tx, ty)) return true;
  let guard = 0;
  while ((tx !== ex || ty !== ey) && guard++ < 400) {
    if (tMaxX < tMaxY) {
      if (tMaxX > 1) break;
      tMaxX += tDeltaX;
      tx += stepX;
    } else {
      if (tMaxY > 1) break;
      tMaxY += tDeltaY;
      ty += stepY;
    }
    if (visit(tx, ty)) return true;
  }
  return false;
}

function hasLineOfSight(map, x0, y0, x1, y1) {
  const sx = Math.floor(x0), sy = Math.floor(y0);
  const ex = Math.floor(x1), ey = Math.floor(y1);
  return !gridLine(x0, y0, x1, y1, (tx, ty) =>
    !(tx === sx && ty === sy) && !(tx === ex && ty === ey) && map.blocksSight(tx, ty));
}

// Can something of radius r walk straight from A to B without bumping into anything?
function isClearWalk(map, x0, y0, x1, y1, r) {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const ox = (-(y1 - y0) / len) * r;
  const oy = ((x1 - x0) / len) * r;
  const blocked = (tx, ty) => map.blocksMove(tx, ty);
  return !gridLine(x0, y0, x1, y1, blocked) &&
    !gridLine(x0 + ox, y0 + oy, x1 + ox, y1 + oy, blocked) &&
    !gridLine(x0 - ox, y0 - oy, x1 - ox, y1 - oy, blocked);
}

// How much of a sound survives the trip from A to B: walls and closed doors muffle it.
function soundAttenuation(map, x0, y0, x1, y1) {
  const sx = Math.floor(x0), sy = Math.floor(y0);
  const ex = Math.floor(x1), ey = Math.floor(y1);
  let f = 1;
  gridLine(x0, y0, x1, y1, (tx, ty) => {
    if ((tx === sx && ty === sy) || (tx === ex && ty === ey)) return false;
    f *= map.soundFactor(tx, ty);
    return f < 0.12;
  });
  return Math.max(f, 0.1);
}

class NoiseSystem {
  constructor(game) {
    this.game = game;
  }

  // opts.silent: zombies do not react (their own moaning), but you still hear it.
  // opts.from: the zombie that made it, so it does not hear itself.
  emit(x, y, radius, source, opts = {}) {
    if (!(radius > 0)) return;
    radius = Math.min(radius, HEARING_RANGE);

    if (!opts.silent) {
      const map = this.game.map;
      for (const z of this.game.zombies) {
        if (z.dead || z === opts.from) continue;
        const d = Math.hypot(z.x - x, z.y - y);
        if (d > radius) continue;
        const reach = radius * soundAttenuation(map, x, y, z.x, z.y);
        if (d <= reach) z.hear(x, y, source);
      }
    }
    this.game.onNoise(x, y, radius, source, opts);
  }
}
