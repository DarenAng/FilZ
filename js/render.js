'use strict';
// Drawing: the town, the people, the dark.

const STATIC_PX = 48;  // pixels per tile for pre-drawn sprites (palm canopies)
const CHUNK = 16;      // the town is pre-drawn in squares this many tiles across, only where you look
const CHUNK_MEMORY = 160e6; // roughly how many bytes of pre-drawn squares to keep
const CHUNK_LEVELS = [12, 16, 24, 32, 48, 64]; // detail levels for pre-drawn squares, pixels per tile
const CHUNK_BUILDS_PER_FRAME = 10; // more than this waits for the next frame (blurry copy meanwhile)
const ZOOM_MIN = 0.45; // scroll out: see further
const ZOOM_MAX = 2.2;  // scroll in: see closer
const ZOOM_KEY = 'filz.zoom';

const SIGN_STYLE = {
  store: ['#f2c230', '#2a2318'],
  pharmacy: ['#2f8f5a', '#ffffff'],
  market: ['#c2402f', '#fff4e0'],
  school: ['#2a5ea8', '#ffffff'],
  chapel: ['#e9e3d1', '#3a2f24'],
  hall: ['#2a5ea8', '#ffffff'],
  health: ['#ffffff', '#c23b2a'],
  hardware: ['#e07a2f', '#2a2318'],
  eatery: ['#f2c230', '#7a2a1a'],
};

function tileHash(x, y, k = 0) {
  let h = (x * 374761393 + y * 668265263 + k * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function castRay(map, ox, oy, ang, maxD) {
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  let mx = Math.floor(ox);
  let my = Math.floor(oy);
  const ddx = dx === 0 ? 1e30 : Math.abs(1 / dx);
  const ddy = dy === 0 ? 1e30 : Math.abs(1 / dy);
  const stepX = dx < 0 ? -1 : 1;
  const stepY = dy < 0 ? -1 : 1;
  let sx = dx < 0 ? (ox - mx) * ddx : (mx + 1 - ox) * ddx;
  let sy = dy < 0 ? (oy - my) * ddy : (my + 1 - oy) * ddy;
  for (let i = 0; i < 256; i++) {
    let d;
    if (sx < sy) { d = sx; sx += ddx; mx += stepX; } else { d = sy; sy += ddy; my += stepY; }
    if (d >= maxD) return maxD;
    if (map.blocksSight(mx, my)) return Math.min(maxD, d + 0.35);
  }
  return maxD;
}

const SOLDIER_LOOK = { body: '#4d5a3a', outline: '#2a3220', skin: '#a8774f', hair: '#3f4a2e', sleeve: '#465334', shoe: '#1e1e1c' };
const POLICE_LOOK = { body: '#2b3a5c', outline: '#151d30', skin: '#a8774f', hair: '#1b2236', sleeve: '#2f4066', shoe: '#141414' };

// Painted corrugated iron, the usual roof in town.
const ROOF_COLORS = ['#8f3e2f', '#7d3328', '#3f6b4d', '#3d5f85', '#7a5236', '#8d9296', '#2f6f6a', '#9a4a2a'];

class Renderer {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.game = game;
    this.fog = document.createElement('canvas');
    this.fctx = this.fog.getContext('2d');
    this.roofCanvas = document.createElement('canvas');
    this.roofCtx = this.roofCanvas.getContext('2d');
    this.roofs = new Map();     // building id -> its roof's outline and look
    this.roofAlpha = new Map(); // roofs fading out (you went in) or back (you came out)
    this.cam = { x: 0, y: 0 };
    this.baseZoom = 1;
    this.dpr = 1;
    this.cssW = 1;
    this.cssH = 1;
    this.rays = 360;
    this.vis = new Float32Array(this.rays * 2);
    this.chunks = new Map();
    this.chunkPx = 0;
    this.chunkBytes = 0;
    this.userZoom = 1;
    this.zoomGoal = 1;
    try {
      const z = Number(localStorage.getItem(ZOOM_KEY));
      if (z >= ZOOM_MIN && z <= ZOOM_MAX) this.userZoom = this.zoomGoal = z;
    } catch { /* private mode */ }
    this.frameNo = 0;
    this.staticStamp = -1;
    this.decorCells = new Map();
    this.signs = [];
    this.anims = new WeakMap();
    this.vanims = new WeakMap(); // per vehicle: exhaust and smoke timers
    this.driveZoom = 1;          // pulls back as you drive faster
    this.lead = { x: 0, y: 0 };  // the camera looks ahead of a moving vehicle
    this.puffs = [];
    this.bits = [];   // sparks, blood drops, spent casings
    this.stains = []; // blood on the ground
    this.shakeT = 0;
    this.shakeDur = 1;
    this.shakeAmp = 0;
    this.dt = 0;
    this.lastTime = 0;
    this.canopies = [];
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.cssW = Math.max(1, window.innerWidth);
    this.cssH = Math.max(1, window.innerHeight);
    for (const c of [this.canvas, this.fog, this.roofCanvas]) {
      c.width = Math.round(this.cssW * dpr);
      c.height = Math.round(this.cssH * dpr);
    }
    this.canvas.style.width = this.cssW + 'px';
    this.canvas.style.height = this.cssH + 'px';
    this.baseZoom = clamp(Math.min(this.cssW / (26 * TILE), this.cssH / (16 * TILE)), 0.45, 1.7);
  }

  // (The start-screen trailer moves the camera itself: see trailer.js.)
  get zoom() { return this.baseZoom * (this.free ? this.freeZoom || this.free.zoom : this.userZoom * this.driveZoom); }

  get scale() { return TILE * this.zoom; }

  // Scroll wheel: positive is scrolling down (zoom out).
  zoomBy(pixels) {
    this.zoomGoal = clamp(this.zoomGoal * Math.exp(-pixels * 0.0015), ZOOM_MIN, ZOOM_MAX);
    try { localStorage.setItem(ZOOM_KEY, this.zoomGoal.toFixed(3)); } catch { /* private mode */ }
  }

  screenToWorld(sx, sy) {
    const s = this.scale;
    return { x: (sx - this.cssW / 2) / s + this.cam.x, y: (sy - this.cssH / 2) / s + this.cam.y };
  }

  worldToScreen(x, y) {
    const s = this.scale;
    return { x: (x - this.cam.x) * s + this.cssW / 2, y: (y - this.cam.y) * s + this.cssH / 2 };
  }

  snapCamera() {
    const p = this.game.player;
    this.cam.x = p.x;
    this.cam.y = p.y;
    this.clampCamera();
  }

  updateCamera(dt) {
    if (this.free) {
      const f = this.free;
      const k = f.snap ? 1 : 1 - Math.exp(-dt * 2.2);
      this.freeZoom = f.snap || !this.freeZoom ? f.zoom : this.freeZoom + (f.zoom - this.freeZoom) * k;
      this.cam.x += (f.x - this.cam.x) * k;
      this.cam.y += (f.y - this.cam.y) * k;
      f.snap = false;
      this.clampCamera();
      return;
    }
    this.freeZoom = 0;
    const p = this.game.player;
    if (this.userZoom !== this.zoomGoal) {
      const k = 1 - Math.exp(-dt * 12);
      this.userZoom += (this.zoomGoal - this.userZoom) * k;
      if (Math.abs(this.userZoom - this.zoomGoal) < 0.002) this.userZoom = this.zoomGoal;
    }
    // Driving: look ahead along the road and pull back a little with speed.
    const v = p.vehicle;
    const sp = v ? Math.abs(v.speed) : 0;
    const kz = 1 - Math.exp(-dt * 1.5);
    this.driveZoom += (1 / (1 + sp * 0.028) - this.driveZoom) * kz;
    const lx = v ? Math.cos(v.angle) * v.speed * 0.55 : 0;
    const ly = v ? Math.sin(v.angle) * v.speed * 0.55 : 0;
    const kl = 1 - Math.exp(-dt * 2.5);
    this.lead.x += (lx - this.lead.x) * kl;
    this.lead.y += (ly - this.lead.y) * kl;
    const k = 1 - Math.exp(-dt * (v ? 10 : 8));
    this.cam.x += (p.x + this.lead.x - this.cam.x) * k;
    this.cam.y += (p.y + this.lead.y - this.cam.y) * k;
    this.clampCamera();
  }

  clampCamera() {
    const m = this.game.map;
    const s = this.scale;
    const hw = this.cssW / 2 / s;
    const hh = this.cssH / 2 / s;
    this.cam.x = m.w > hw * 2 ? clamp(this.cam.x, hw, m.w - hw) : m.w / 2;
    this.cam.y = m.h > hh * 2 ? clamp(this.cam.y, hh, m.h - hh) : m.h / 2;
  }

  viewRect(pad = 1) {
    const s = this.scale;
    const hw = this.cssW / 2 / s;
    const hh = this.cssH / 2 / s;
    return { x0: this.cam.x - hw - pad, y0: this.cam.y - hh - pad, x1: this.cam.x + hw + pad, y1: this.cam.y + hh + pad };
  }

  lightInfo() {
    const dl = this.game.daylight();
    return {
      daylight: dl,
      radius: 6.5 + 15.5 * Math.pow(dl, 1.4) + this.game.muzzle * 7,
      outside: Math.max(0.2, 0.42 + (1 - dl) * 0.5 - this.game.muzzle * 0.3),
      inner: 0.25 + 0.6 * dl,
    };
  }

  // ================================================================ frame

  draw(time) {
    this.dt = this.lastTime ? clamp(time - this.lastTime, 0, 0.1) : 0;
    this.lastTime = time;
    this.processShots();
    this.processFx();
    this.shakeT = Math.max(0, this.shakeT - this.dt);
    const m = this.shakeT > 0 && Settings.shake ? this.shakeAmp * (this.shakeT / this.shakeDur) : 0;
    const sx = (Math.random() - 0.5) * 2 * m;
    const sy = (Math.random() - 0.5) * 2 * m;
    this.cam.x += sx;
    this.cam.y += sy;
    this.drawFrame(time);
    this.cam.x -= sx;
    this.cam.y -= sy;
    const g = this.game;
    const cursor = g.state === 'play' && g.player.aiming ? 'crosshair' : '';
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  drawFrame(time) {
    const g = this.game;
    const ctx = this.ctx;
    if (this.staticStamp !== g.mapStamp) {
      this.resetStatic();
      this.staticStamp = g.mapStamp;
      this.snapCamera();
    }
    const s = this.scale;
    const dpr = this.dpr;
    const ox = this.cssW / 2 - this.cam.x * s;
    const oy = this.cssH / 2 - this.cam.y * s;
    const world = () => ctx.setTransform(s * dpr, 0, 0, s * dpr, ox * dpr, oy * dpr);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0f12';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    world();
    const view = this.viewRect();
    const map = g.map;
    this.drawChunks(ctx, view, s * dpr);

    const light = this.lightInfo();
    const p = g.player;
    this.updateView();
    this.computeVisibility(p.x, p.y, light.radius);
    const canSee = (x, y) => this.canSee(x, y, light);

    this.drawFurniture(ctx, view);
    this.drawGroundItems(ctx, view);
    this.drawOpenings(ctx, view);
    this.drawCamp(ctx, view, time);
    this.drawCheckpoints(ctx, view);
    this.drawVehicles(ctx, view, time);
    this.drawTargets(ctx, s, time);
    this.drawPuffs(ctx);
    this.drawBits(ctx);
    this.drawCorpses(ctx, view, canSee);
    this.drawSoldiers(ctx, view, canSee, time);
    this.drawZombies(ctx, view, canSee, time);
    this.drawPlayer(ctx, s, time);
    this.drawProjectiles(ctx);
    this.drawFuses(ctx, time);
    this.drawSwings(ctx, s);
    this.drawShotFx(ctx);
    this.drawCanopies(ctx, view, time);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawTint(ctx, light);
    this.drawFog(light);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.fog, 0, 0);
    if (this.drawRoofs(view, light)) ctx.drawImage(this.roofCanvas, 0, 0);

    world();
    this.drawPoliceLights(ctx, view, light);
    this.drawFlare(ctx, time);
    this.drawHeli(ctx, time);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawHurt(ctx, time);
    this.drawCampMarker(ctx);
  }

  // The flare: up from the camp in a streak, then hanging red over it, drifting as it burns out.
  drawFlare(ctx, time) {
    const c = this.game.camp;
    const fl = c && c.flare;
    if (!fl || fl.t >= CAMP.flareSec) return;
    const rise = 1 - Math.pow(1 - Math.min(1, fl.t / 1.2), 2);
    const drift = Math.max(0, fl.t - 1.2);
    const x = fl.x + drift * 0.12;
    const y = fl.y - rise * 9 + drift * 0.08; // up on the screen: high in the air
    const fade = Math.min(1, (CAMP.flareSec - fl.t) / 4);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(225, 222, 215, ${0.4 * fade * Math.max(0.2, 1 - fl.t / CAMP.flareSec)})`;
    ctx.lineWidth = 0.22;
    ctx.beginPath();
    ctx.moveTo(fl.x, fl.y);
    ctx.quadraticCurveTo(fl.x, y + 2, x, y);
    ctx.stroke();
    const flick = 0.85 + Math.sin(time * 31) * 0.08 + Math.sin(time * 13) * 0.07;
    ctx.globalCompositeOperation = 'lighter';
    const r = 5.5 * flick;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255, 90, 60, ${0.6 * fade})`);
    gr.addColorStop(1, 'rgba(255, 60, 40, 0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(255, 238, 215, ${fade})`;
    ctx.beginPath();
    ctx.arc(x, y, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // The rescue helicopter: its shadow on the ground, and it above everything, coming down.
  drawHeli(ctx, time) {
    const g = this.game;
    const c = g.camp;
    if (!c || !c.heli) return;
    const h = g.heliPos();
    const size = 1 + h.alt * 0.45;
    const sh = h.alt * 7;
    // Shadow, off to one side the higher it is.
    ctx.save();
    ctx.translate(h.x + sh, h.y + sh * 0.6);
    ctx.rotate(h.angle);
    ctx.fillStyle = `rgba(0,0,0,${0.35 - h.alt * 0.15})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.3, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-7.5, -0.25, 5, 0.5);
    ctx.restore();
    // Downwash: dust kicked up as it gets low.
    if (h.alt < 0.4) {
      const k = 1 - h.alt / 0.4;
      ctx.strokeStyle = `rgba(200, 185, 150, ${0.18 * k})`;
      ctx.lineWidth = 0.5;
      for (let i = 0; i < 3; i++) {
        const r = 4 + ((time * 6 + i * 2.2) % 6.6);
        ctx.beginPath();
        ctx.arc(h.x, h.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(h.angle);
    ctx.scale(size, size);
    // Tail boom and tail rotor.
    ctx.fillStyle = '#4f5a46';
    ctx.fillRect(-7.6, -0.22, 5.4, 0.44);
    ctx.fillRect(-7.9, -0.9, 0.5, 1.8);
    ctx.strokeStyle = 'rgba(220, 220, 220, 0.55)';
    ctx.lineWidth = 0.12;
    const tr = time * 40;
    ctx.beginPath();
    ctx.moveTo(-7.65 + Math.cos(tr) * 0.1, -0.9 + Math.sin(tr) * 0.75);
    ctx.lineTo(-7.65 - Math.cos(tr) * 0.1, -0.9 - Math.sin(tr) * 0.75);
    ctx.stroke();
    // Skids.
    ctx.fillStyle = '#2a2d2a';
    ctx.fillRect(-2.2, -1.35, 4.4, 0.16);
    ctx.fillRect(-2.2, 1.19, 4.4, 0.16);
    // Body.
    ctx.fillStyle = '#5c6a50';
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.2, 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.ellipse(-0.2, -0.35, 2.6, 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9fc3d6'; // windshield
    ctx.beginPath();
    ctx.ellipse(2.25, 0, 0.85, 0.85, 0, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    ctx.fillStyle = '#f2f0ea';
    ctx.fillRect(-1.2, -0.6, 1.2, 1.2);
    ctx.fillStyle = '#c7322d';
    ctx.fillRect(-0.9, -0.15, 0.6, 0.3);
    ctx.fillRect(-0.75, -0.3, 0.3, 0.6);
    // Main rotor: a blur and four blades.
    ctx.fillStyle = 'rgba(30, 32, 30, 0.16)';
    ctx.beginPath();
    ctx.arc(0, 0, 5.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(25, 27, 25, 0.75)';
    ctx.lineWidth = 0.28;
    const rot = time * 24;
    for (let i = 0; i < 4; i++) {
      const a = rot + (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 5.6, Math.sin(a) * 5.6);
      ctx.stroke();
    }
    ctx.fillStyle = '#2a2d2a';
    ctx.beginPath();
    ctx.arc(0, 0, 0.35, 0, Math.PI * 2);
    ctx.fill();
    // A ring round it once you can climb in.
    const u = g.targets.use;
    if (u && u.kind === 'heli') {
      ctx.strokeStyle = '#f0c46a';
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(time * 5);
      ctx.lineWidth = 0.12;
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.6, 1.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // A searchlight blinking on its belly.
    if (Math.sin(time * 6) > 0.4) {
      ctx.fillStyle = '#ff5a4a';
      ctx.beginPath();
      ctx.arc(-6.6, 0, 0.18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }


  // Where the camp is, when it is off the screen: a chevron at the edge with the distance.
  drawCampMarker(ctx) {
    const g = this.game;
    const c = g.camp;
    if (!c || !g.outbreak || g.state !== 'play') return;
    const p = g.player;
    if (Math.hypot(c.x - p.x, c.y - p.y) < CAMP.radius + 14) return; // right here: no need
    const q = this.worldToScreen(c.x, c.y);
    const W = this.cssW;
    const H = this.cssH;
    const pad = 46;
    if (q.x > pad && q.x < W - pad && q.y > pad && q.y < H - pad) return;
    const cx = W / 2;
    const cy = H / 2;
    const a = Math.atan2(q.y - cy, q.x - cx);
    const k = Math.min((W / 2 - pad) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - pad) / Math.abs(Math.sin(a) || 1e-6));
    const x = cx + Math.cos(a) * k;
    const y = cy + Math.sin(a) * k;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = 'rgba(11, 15, 18, 0.7)';
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7fd38a';
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-5, -8);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-5, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    const d = Math.hypot(c.x - p.x, c.y - p.y);
    ctx.font = '700 11px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ty = y + (y > cy ? -27 : 27);
    ctx.fillStyle = 'rgba(11, 15, 18, 0.7)';
    ctx.fillRect(x - 26, ty - 8, 52, 16);
    ctx.fillStyle = '#7fd38a';
    ctx.fillText(d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m', x, ty);
  }


  // ================================================================ roofs
  // Every building has a roof over its rooms; the walls, doors and windows show around its edge.
  // The building you are in fades its roof away so you can see inside. Roofs are painted on
  // their own layer after the fog: you see a roof from the street even when its rooms are out of sight.

  roofOf(b) {
    let r = this.roofs.get(b.id);
    if (r) return r;
    const S = this.game.map.w;
    // Over the whole inside (the inside walls too: from outside you see only the roof) and the
    // inner part of the outer walls, or the whole block, for one with no rooms.
    const fl = b.floorsBefore || b.floors;
    let cells = fl.length ? fl : b.tiles;
    if (fl.length) {
      // A wall that steps diagonally leaves notches: fill each wall tile with floor on two sides.
      const floor = new Set(fl);
      const steps = b.tiles.filter(k => !floor.has(k)
        && (floor.has(k - 1) || floor.has(k + 1)) && (floor.has(k - S) || floor.has(k + S)));
      if (steps.length) cells = fl.concat(steps);
    }
    const rows = new Map();
    for (const k of cells) {
      const y = (k / S) | 0;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(k % S);
    }
    const outline = grow => {
      const path = new Path2D();
      for (const [y, xs] of rows) {
        xs.sort((a, c) => a - c);
        let s = xs[0];
        let prev = xs[0];
        const flush = () => path.rect(s - grow, y - grow, prev - s + 1 + grow * 2, 1 + grow * 2);
        for (let i = 1; i < xs.length; i++) {
          if (xs[i] === prev + 1) prev = xs[i];
          else {
            flush();
            s = prev = xs[i];
          }
        }
        flush();
      }
      return path;
    };
    const grow = fl.length ? 0.4 : -0.06;
    const h = tileHash(b.id, 7, 11);
    const flat = b.floors.length > 420 && b.type !== 'market' && b.type !== 'school';
    const color = flat ? '#a7a297'
      : b.type === 'school' ? '#a33a2c'
      : b.type === 'market' ? (h < 0.5 ? '#8d9296' : '#7a5236')
      : ROOF_COLORS[Math.floor(h * ROOF_COLORS.length)];
    const inset = b.floors.length ? 0.6 : 0.06;
    r = {
      path: outline(grow), inner: flat ? outline(0.12) : null, flat, color,
      x0: b.x0 + inset, y0: b.y0 + inset, x1: b.x1 + 1 - inset, y1: b.y1 + 1 - inset,
      extras: [],
    };
    if (flat) {
      // Water tanks and air conditioners, on floor tiles well inside the walls.
      const spots = b.floors.filter(k => {
        const x = k % S;
        const y = (k / S) | 0;
        return x > b.x0 + 2 && x < b.x1 - 2 && y > b.y0 + 2 && y < b.y1 - 2;
      });
      const n = Math.min(spots.length, 2 + Math.floor(h * 3));
      for (let i = 0; i < n; i++) {
        const k = spots[Math.floor(tileHash(b.id, i, 13) * spots.length)];
        const x = (k % S) + 0.5;
        const y = ((k / S) | 0) + 0.5;
        if (r.extras.some(e => Math.hypot(e.x - x, e.y - y) < 2.2)) continue;
        r.extras.push({ kind: i === 0 || tileHash(b.id, i, 17) < 0.35 ? 'tank' : 'ac', x, y });
      }
    }
    this.roofs.set(b.id, r);
    return r;
  }

  drawRoof(ctx, b) {
    const r = this.roofOf(b);
    ctx.save();
    ctx.translate(0.1, 0.14);
    ctx.fillStyle = 'rgba(0,0,0,0.32)'; // its shadow on the walls below
    ctx.fill(r.path);
    ctx.restore();
    ctx.fillStyle = r.color;
    ctx.fill(r.path);
    ctx.save();
    ctx.clip(r.path);
    const { x0, y0, x1, y1 } = r;
    if (r.flat) {
      // Flat concrete: a low parapet round the edge, water stains, a few things up top.
      ctx.fillStyle = '#958f84';
      ctx.fill(r.inner);
      ctx.fillStyle = 'rgba(40, 34, 26, 0.07)';
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.ellipse(x0 + tileHash(b.id, i, 21) * (x1 - x0), y0 + tileHash(b.id, i, 23) * (y1 - y0),
          0.8 + tileHash(b.id, i, 25) * 1.6, 0.5 + tileHash(b.id, i, 27), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const e of r.extras) {
        if (e.kind === 'tank') {
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.beginPath();
          ctx.arc(e.x + 0.12, e.y + 0.16, 0.62, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#2f5f9e';
          ctx.beginPath();
          ctx.arc(e.x, e.y, 0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.18)';
          ctx.lineWidth = 0.05;
          ctx.beginPath();
          ctx.arc(e.x, e.y, 0.42, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#244c80';
          ctx.beginPath();
          ctx.arc(e.x, e.y, 0.17, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.fillRect(e.x - 0.42, e.y - 0.26, 0.96, 0.66);
          ctx.fillStyle = '#c9cbc8';
          ctx.fillRect(e.x - 0.5, e.y - 0.32, 0.96, 0.62);
          ctx.strokeStyle = '#8d908d';
          ctx.lineWidth = 0.04;
          ctx.beginPath();
          ctx.arc(e.x - 0.02, e.y - 0.01, 0.22, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    } else {
      // Corrugated iron on a hip roof: four faces round a ridge along the long side.
      const along = x1 - x0 >= y1 - y0;
      const half = along ? (y1 - y0) / 2 : (x1 - x0) / 2;
      const rx0 = along ? Math.min(x0 + half, (x0 + x1) / 2) : (x0 + x1) / 2;
      const rx1 = along ? Math.max(x1 - half, (x0 + x1) / 2) : (x0 + x1) / 2;
      const ry0 = along ? (y0 + y1) / 2 : Math.min(y0 + half, (y0 + y1) / 2);
      const ry1 = along ? (y0 + y1) / 2 : Math.max(y1 - half, (y0 + y1) / 2);
      const face = (pts, style) => {
        ctx.fillStyle = style;
        ctx.beginPath();
        ctx.moveTo(pts[0], pts[1]);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
        ctx.closePath();
        ctx.fill();
      };
      // The sun is to the north-west: those faces are lit, the others in shade.
      face([x0, y0, x1, y0, rx1, ry0, rx0, ry0], 'rgba(255,255,255,0.1)');   // north
      face([x0, y1, x1, y1, rx1, ry1, rx0, ry1], 'rgba(0,0,0,0.2)');         // south
      face([x0, y0, rx0, ry0, rx0, ry1, x0, y1], 'rgba(255,255,255,0.04)');  // west
      face([x1, y0, rx1, ry0, rx1, ry1, x1, y1], 'rgba(0,0,0,0.12)');        // east
      ctx.fillStyle = along ? this.ribsAcross : this.ribsDown;
      ctx.fillRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(x0, y0); ctx.lineTo(rx0, ry0);
      ctx.moveTo(x0, y1); ctx.lineTo(rx0, ry1);
      ctx.moveTo(x1, y0); ctx.lineTo(rx1, ry0);
      ctx.moveTo(x1, y1); ctx.lineTo(rx1, ry1);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.24)';
      ctx.lineWidth = 0.14;
      ctx.beginPath();
      ctx.moveTo(rx0, ry0);
      ctx.lineTo(rx1, ry1);
      ctx.stroke();
      ctx.lineCap = 'butt';
      // Some sheets rusted through.
      ctx.fillStyle = 'rgba(120, 62, 30, 0.22)';
      for (let i = 0; i < 3; i++) {
        if (tileHash(b.id, i, 31) < 0.45) continue;
        const w = 0.5 + tileHash(b.id, i, 33) * 1.2;
        ctx.fillRect(x0 + tileHash(b.id, i, 35) * (x1 - x0 - w), y0 + tileHash(b.id, i, 37) * (y1 - y0 - 0.6), w, 0.6);
      }
    }
    ctx.restore();
  }

  // Corrugation: a dark and a light line every 28 cm, as a repeating pattern in world units.
  makeRibs() {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const x = c.getContext('2d');
    x.fillStyle = 'rgba(0,0,0,0.2)';
    x.fillRect(0, 0, 3, 16);
    x.fillStyle = 'rgba(255,255,255,0.1)';
    x.fillRect(8, 0, 2, 16);
    const k = 0.28 / 16;
    this.ribsAcross = this.roofCtx.createPattern(c, 'repeat');       // lines run across x: ridge along x
    this.ribsAcross.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
    this.ribsDown = this.roofCtx.createPattern(c, 'repeat');
    this.ribsDown.setTransform(new DOMMatrix([0, k, k, 0, 0, 0]));    // turned a quarter: lines run along x
  }

  // Paint the roofs in view onto their layer, lit like the rest of the scene. False if there are none.
  drawRoofs(view, light) {
    const g = this.game;
    const map = g.map;
    const p = g.player;
    const rc = this.roofCtx;
    if (!this.ribsAcross) this.makeRibs();
    rc.setTransform(1, 0, 0, 1, 0, 0);
    rc.clearRect(0, 0, this.roofCanvas.width, this.roofCanvas.height);

    // The building you are in (a doorway counts) loses its roof; one you left gets it back.
    const inside = p.vehicle ? -1 : map.bld[map.idx(Math.floor(p.x), Math.floor(p.y))];
    if (inside >= 0 && !this.roofAlpha.has(inside)) this.roofAlpha.set(inside, 1);
    for (const [id, a] of this.roofAlpha) {
      const goal = id === inside ? 0 : 1;
      const na = a + clamp(goal - a, -this.dt * 5, this.dt * 5);
      if (goal === 1 && na >= 1) this.roofAlpha.delete(id);
      else this.roofAlpha.set(id, na);
    }

    const s = this.scale;
    const dpr = this.dpr;
    rc.setTransform(s * dpr, 0, 0, s * dpr, (this.cssW / 2 - this.cam.x * s) * dpr, (this.cssH / 2 - this.cam.y * s) * dpr);
    let any = false;
    for (const b of map.buildings) {
      if (!b.tiles.length || b.x1 + 1 < view.x0 || b.x0 > view.x1 || b.y1 + 1 < view.y0 || b.y0 > view.y1) continue;
      const a = this.roofAlpha.has(b.id) ? this.roofAlpha.get(b.id) : 1;
      if (a <= 0.01) continue;
      rc.globalAlpha = a;
      this.drawRoof(rc, b);
      any = true;
    }
    rc.globalAlpha = 1;
    if (!any) return false;

    // The same night tint and darkness as the ground, minus the walls' shadows.
    rc.setTransform(dpr, 0, 0, dpr, 0, 0);
    rc.globalCompositeOperation = 'source-atop';
    this.drawTint(rc, light);
    const c = this.worldToScreen(p.x, p.y);
    const R = light.radius * s;
    const grad = rc.createRadialGradient(c.x, c.y, R * light.inner, c.x, c.y, R);
    grad.addColorStop(0, 'rgba(4, 7, 11, 0)');
    grad.addColorStop(1, `rgba(4, 7, 11, ${light.outside})`);
    rc.fillStyle = grad;
    rc.fillRect(0, 0, this.cssW, this.cssH);
    rc.globalCompositeOperation = 'source-over';
    return true;
  }

  // ================================================================ light and dark

  // Which way you look, turning quickly toward where you face, and how wide (half, in radians).
  // The trailer, and a dead player, see all round.
  updateView() {
    const g = this.game;
    const p = g.player;
    const want = p.vehicle ? p.vehicle.angle : p.angle;
    if (this.viewAngle == null || this.viewFor !== p) {
      this.viewAngle = want;
      this.viewFor = p;
    }
    this.viewAngle += angleDiff(want, this.viewAngle) * (1 - Math.exp(-(this.dt || 0.016) * VIEW_CFG.turn));
    const full = g.demo || p.dead;
    this.viewHalf = full ? Math.PI : ((p.vehicle ? VIEW_CFG.driveFov : VIEW_CFG.fov) * Math.PI) / 360;
  }

  // How much of direction a is in view: 1 inside the cone, 0 behind you, in between at the edge.
  viewWeight(a) {
    if (this.viewHalf >= Math.PI) return 1;
    const d = Math.abs(angleDiff(a, this.viewAngle));
    const soft = (VIEW_CFG.soft * Math.PI) / 180;
    if (d <= this.viewHalf) return 1;
    if (d >= this.viewHalf + soft) return 0;
    return 1 - (d - this.viewHalf) / soft;
  }

  // Can you see (x, y): in your cone and in the light (or close by), with nothing in between.
  // A flashlight or headlights reach further along their beam.
  canSee(x, y, light) {
    const g = this.game;
    const p = g.player;
    const map = g.map;
    const dx = x - p.x;
    const dy = y - p.y;
    const d = Math.hypot(dx, dy);
    const a = Math.atan2(dy, dx);
    let ok = d <= VIEW_CFG.near || (d <= light.radius * 0.98 && this.viewWeight(a) > 0.5);
    if (!ok && light.daylight < 0.85 && !p.dead) {
      const v = p.vehicle;
      if (v && v.running && d <= 18) ok = Math.abs(angleDiff(a, v.angle)) <= 0.42;
      else if (!v && p.flashlight) {
        const fb = g.flashBeam();
        ok = d <= fb.range && Math.abs(angleDiff(a, p.angle)) <= fb.spread;
      }
    }
    return ok && hasLineOfSight(map, p.x, p.y, x, y);
  }

  computeVisibility(px, py, maxD) {
    const map = this.game.map;
    for (let i = 0; i < this.rays; i++) {
      const a = (i / this.rays) * Math.PI * 2;
      const d = castRay(map, px, py, a, maxD);
      this.vis[i * 2] = px + Math.cos(a) * d;
      this.vis[i * 2 + 1] = py + Math.sin(a) * d;
    }
  }

  drawFog(light) {
    const f = this.fctx;
    const W = this.fog.width;
    const H = this.fog.height;
    const dpr = this.dpr;
    const s = this.scale;
    f.setTransform(1, 0, 0, 1, 0, 0);
    f.globalCompositeOperation = 'source-over';
    f.clearRect(0, 0, W, H);
    f.fillStyle = `rgba(4, 7, 11, ${light.outside})`;
    f.fillRect(0, 0, W, H);
    f.globalCompositeOperation = 'destination-out';
    const c = this.worldToScreen(this.game.player.x, this.game.player.y);
    const R = light.radius * s * dpr;
    const grad = f.createRadialGradient(c.x * dpr, c.y * dpr, R * light.inner, c.x * dpr, c.y * dpr, R);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    f.fillStyle = grad;
    const p = this.game.player;
    const near = VIEW_CFG.near;
    // Each ray reaches as far as the light (or a wall), or only just round you outside the cone.
    const patch = edge => {
      f.beginPath();
      for (let i = 0; i < this.rays; i++) {
        const a = (i / this.rays) * Math.PI * 2;
        let x = this.vis[i * 2];
        let y = this.vis[i * 2 + 1];
        const w = this.viewWeight(a);
        if (w < edge) {
          const d = Math.hypot(x - p.x, y - p.y);
          if (d > near) {
            x = p.x + Math.cos(a) * near;
            y = p.y + Math.sin(a) * near;
          }
        }
        const q = this.worldToScreen(x, y);
        if (i === 0) f.moveTo(q.x * dpr, q.y * dpr);
        else f.lineTo(q.x * dpr, q.y * dpr);
      }
      f.closePath();
      f.fill();
    };
    if (this.viewHalf >= Math.PI) patch(0);
    else {
      f.globalAlpha = 0.45; // the half-seen edge
      patch(0.01);
      f.globalAlpha = 1;
      patch(0.999);
    }
    this.drawBeams(f, light);
    f.globalCompositeOperation = 'source-over';
  }

  // After dark: headlights up the road, your flashlight where you face, and the camp's floodlights.
  drawBeams(f, light) {
    const g = this.game;
    const p = g.player;
    const v = p.vehicle;
    if (v && v.running && light.daylight <= 0.8) {
      const def = VEHICLE_TYPES[v.kind];
      const fx = v.cx + Math.cos(v.angle) * (def.len / 2 - 0.1);
      const fy = v.cy + Math.sin(v.angle) * (def.len / 2 - 0.1);
      this.beam(f, fx, fy, v.angle, 0.42, v.kind === 'tricycle' ? 13 : 18, Math.min(1, (0.8 - light.daylight) * 2.5));
    } else if (!v && p.flashlight && !p.dead && light.daylight < 0.85) {
      const fb = g.flashBeam();
      this.beam(f, p.x + Math.cos(p.angle) * 0.25, p.y + Math.sin(p.angle) * 0.25, p.angle, fb.spread, fb.range, Math.min(1, (0.85 - light.daylight) * 2.2));
    }
    const c = g.outbreak && g.camp;
    if (c && light.daylight < 0.8) {
      const o = this.worldToScreen(c.x, c.y);
      const R = (CAMP.radius + 4) * this.scale * this.dpr;
      const k = Math.min(1, (0.8 - light.daylight) * 2.5);
      const grad = f.createRadialGradient(o.x * this.dpr, o.y * this.dpr, 0, o.x * this.dpr, o.y * this.dpr, R);
      grad.addColorStop(0, `rgba(0,0,0,${0.9 * k})`);
      grad.addColorStop(0.7, `rgba(0,0,0,${0.7 * k})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      f.fillStyle = grad;
      f.beginPath();
      f.arc(o.x * this.dpr, o.y * this.dpr, R, 0, Math.PI * 2);
      f.fill();
    }
    // The flare lights the camp red while it burns.
    const fl = g.camp && g.camp.flare;
    if (fl && fl.t < CAMP.flareSec && light.daylight < 0.9) {
      const k = Math.min(1, fl.t / 1.2) * Math.min(1, (CAMP.flareSec - fl.t) / 4) * Math.min(1, (0.9 - light.daylight) * 2.5);
      const o = this.worldToScreen(fl.x, fl.y - 6);
      const R = 24 * this.scale * this.dpr;
      const grad = f.createRadialGradient(o.x * this.dpr, o.y * this.dpr, 0, o.x * this.dpr, o.y * this.dpr, R);
      grad.addColorStop(0, `rgba(0,0,0,${0.75 * k})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      f.fillStyle = grad;
      f.beginPath();
      f.arc(o.x * this.dpr, o.y * this.dpr, R, 0, Math.PI * 2);
      f.fill();
    }
  }

  // A cone of light cut out of the dark, stopped by walls.
  beam(f, x, y, angle, spread, range, strength) {
    const map = this.game.map;
    const dpr = this.dpr;
    const o = this.worldToScreen(x, y);
    const R = range * this.scale * dpr;
    const grad = f.createRadialGradient(o.x * dpr, o.y * dpr, 0, o.x * dpr, o.y * dpr, R);
    grad.addColorStop(0, `rgba(0,0,0,${0.95 * strength})`);
    grad.addColorStop(0.55, `rgba(0,0,0,${0.7 * strength})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    f.fillStyle = grad;
    f.beginPath();
    f.moveTo(o.x * dpr, o.y * dpr);
    const n = 28;
    for (let i = 0; i <= n; i++) {
      const a = angle - spread + (i / n) * spread * 2;
      const d = castRay(map, x, y, a, range);
      const q = this.worldToScreen(x + Math.cos(a) * d, y + Math.sin(a) * d);
      f.lineTo(q.x * dpr, q.y * dpr);
    }
    f.closePath();
    f.fill();
  }

  drawTint(ctx, light) {
    const dl = light.daylight;
    if (dl < 1) {
      ctx.fillStyle = `rgba(10, 22, 52, ${(1 - dl) * 0.42})`;
      ctx.fillRect(0, 0, this.cssW, this.cssH);
    }
    const c = this.game.clock;
    const dusk = Math.max(0, 1 - Math.abs(c - (18 * 60 + 30)) / 120);
    const dawn = Math.max(0, 1 - Math.abs(c - (6 * 60 + 20)) / 50);
    const warm = Math.max(dusk, dawn * 0.6);
    if (warm > 0) {
      ctx.fillStyle = `rgba(255, 116, 40, ${warm * 0.14})`;
      ctx.fillRect(0, 0, this.cssW, this.cssH);
    }
  }

  drawHurt(ctx, time) {
    const g = this.game;
    const low = g.player.hp < 30 && !g.player.dead ? (0.25 + 0.15 * Math.sin(time * 4)) * (1 - g.player.hp / 30) : 0;
    const a = Math.max(g.hurtFlash * 0.55, low);
    if (a <= 0.01) return;
    const w = this.cssW;
    const h = this.cssH;
    const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    grad.addColorStop(0, 'rgba(160, 10, 10, 0)');
    grad.addColorStop(1, `rgba(160, 10, 10, ${a})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // ================================================================ dynamic world pieces

  drawOpenings(ctx, view) {
    for (const o of this.game.map.openings.values()) {
      if (o.x < view.x0 || o.x > view.x1 || o.y < view.y0 || o.y > view.y1) continue;
      ctx.save();
      ctx.translate(o.x + 0.5, o.y + 0.5);
      if (!o.horizontal) ctx.rotate(Math.PI / 2);
      // in this frame the wall runs along x; +y points into the building when inward > 0
      const inward = o.horizontal ? -o.ny : o.nx;
      if (o.kind === 'window') {
        if (o.open && !o.broken && !o.boards) {
          // Slid open: both panes stacked on one side, the other half a gap.
          ctx.fillStyle = '#16120f';
          ctx.fillRect(-0.46, -0.08, 0.48, 0.16);
          ctx.strokeStyle = '#1b1815';
          ctx.lineWidth = 0.035;
          for (const dy of [-0.08, -0.01]) {
            ctx.fillStyle = '#8fc4d6';
            ctx.fillRect(0.02, dy, 0.44, 0.09);
            ctx.strokeRect(0.02, dy, 0.44, 0.09);
          }
          ctx.strokeRect(-0.46, -0.08, 0.92, 0.16);
        } else if (!o.broken) {
          ctx.fillStyle = '#8fc4d6';
          ctx.fillRect(-0.46, -0.08, 0.92, 0.16);
          ctx.fillStyle = 'rgba(235, 250, 255, 0.85)';
          ctx.fillRect(-0.4, -0.05, 0.8, 0.03);
          ctx.strokeStyle = '#1b1815';
          ctx.lineWidth = 0.035;
          ctx.strokeRect(-0.46, -0.08, 0.92, 0.16);
          ctx.beginPath();
          ctx.moveTo(0, -0.08);
          ctx.lineTo(0, 0.08);
          ctx.stroke();
        } else {
          ctx.fillStyle = '#141a1e';
          ctx.fillRect(-0.46, -0.08, 0.92, 0.16);
          ctx.fillStyle = '#bfe3f0';
          for (const sx of [-0.42, 0.3]) {
            ctx.beginPath();
            ctx.moveTo(sx, -0.08);
            ctx.lineTo(sx + 0.12, -0.08);
            ctx.lineTo(sx + 0.04, 0.03);
            ctx.closePath();
            ctx.fill();
          }
        }
      } else if (o.broken) {
        ctx.fillStyle = '#6a4a2c';
        ctx.save();
        ctx.rotate(0.4);
        ctx.fillRect(-0.45, 0.05 * inward, 0.35, 0.09);
        ctx.restore();
        ctx.save();
        ctx.rotate(-0.6);
        ctx.fillRect(0.1, 0.12 * inward, 0.32, 0.08);
        ctx.restore();
      } else if (o.open) {
        ctx.fillStyle = '#7a5233';
        ctx.fillRect(-0.5, inward > 0 ? 0 : -0.86, 0.13, 0.86);
        ctx.strokeStyle = '#3e2a19';
        ctx.lineWidth = 0.03;
        ctx.strokeRect(-0.5, inward > 0 ? 0 : -0.86, 0.13, 0.86);
      } else {
        ctx.fillStyle = '#7a5233';
        ctx.fillRect(-0.5, -0.13, 1, 0.26);
        ctx.strokeStyle = '#3e2a19';
        ctx.lineWidth = 0.03;
        ctx.strokeRect(-0.5, -0.13, 1, 0.26);
        ctx.fillStyle = '#d8c27a';
        ctx.beginPath();
        ctx.arc(0.34, 0.06 * inward, 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < o.boards; i++) {
        ctx.save();
        ctx.rotate(i ? -0.32 : 0.32);
        ctx.fillStyle = '#a8794a';
        ctx.fillRect(-0.6, -0.09, 1.2, 0.18);
        ctx.strokeStyle = '#5e4027';
        ctx.lineWidth = 0.025;
        ctx.strokeRect(-0.6, -0.09, 1.2, 0.18);
        ctx.fillStyle = '#2b2b2b';
        ctx.fillRect(-0.5, -0.02, 0.04, 0.04);
        ctx.fillRect(0.46, -0.02, 0.04, 0.04);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  drawFurniture(ctx, view) {
    for (const f of this.game.map.furniture) {
      if (f.x + f.w < view.x0 || f.x > view.x1 || f.y + f.h < view.y0 || f.y > view.y1) continue;
      this.drawFurniturePiece(ctx, f);
    }
  }

  drawFurniturePiece(ctx, f) {
    const { x, y, w, h } = f;
    const color = FURNITURE[f.kind].color;
    const stocked = f.container && !f.searched;
    const r = (k) => tileHash(f.id, k, 7);
    ctx.save();
    if (f.kind !== 'bars') {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x + 0.1, y + 0.14, w - 0.12, h - 0.12);
    }
    switch (f.kind) {
      case 'bars':
        this.drawBars(ctx, f);
        break;
      case 'sofa': case 'tv': case 'lowtable': case 'dining': case 'stove': case 'sink': case 'toilet': case 'basin':
      case 'drum': case 'wardrobe': case 'bench': case 'filing': case 'cot': case 'gunlocker': case 'ammobox':
      case 'firetruck': case 'bunk': case 'gear': case 'hose':
      case 'hbed': case 'bedside': case 'ivstand': case 'wheelchair': case 'exambed': case 'medcab': case 'medshelf':
      case 'medfridge': case 'optable': case 'cart': case 'monitor': case 'aisle': case 'stockbox':
        ctx.save();
        this.drawRoomPiece(ctx, f, stocked);
        ctx.restore();
        break;
      case 'bed':
        if (f.face !== undefined) { // a bed in a bedroom, against its wall
          ctx.save();
          this.drawRoomPiece(ctx, f, stocked);
          ctx.restore();
          break;
        }
        ctx.fillStyle = color;
        ctx.fillRect(x + 0.04, y + 0.08, w - 0.08, h - 0.16);
        ctx.fillStyle = '#e8e2d0';
        ctx.fillRect(x + 0.1, y + 0.14, w - 0.2, h - 0.28);
        ctx.fillStyle = '#f6f3ea';
        ctx.fillRect(x + 0.14, y + 0.2, 0.42, h - 0.4);
        break;
      case 'ref': // the fridge's top
        this.drawLid(ctx, color, x + 0.1, y + 0.1, w - 0.2, h - 0.2);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(x + 0.22, y + 0.2, w - 0.44, 0.05); // the vent at the back
        break;
      case 'shelf':
      case 'rack':
      case 'stall':
      case 'counter':
        ctx.fillStyle = color;
        ctx.fillRect(x + 0.06, y + 0.08, w - 0.12, h - 0.16);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x + 0.06, y + 0.08, w - 0.12, 0.06);
        if (stocked) {
          const palette = f.kind === 'stall' ? ['#e8d35a', '#c9d0d6', '#e46a6a', '#6faa4c']
            : f.kind === 'rack' ? ['#b98a52', '#9aa3ab', '#c7a46b'] : ['#e46a6a', '#6fb7d9', '#e6c24f', '#ece4d2', '#7fae8f'];
          const n = Math.round(4 * w);
          for (let i = 0; i < n; i++) {
            ctx.fillStyle = palette[Math.floor(r(i) * palette.length)];
            ctx.fillRect(x + 0.14 + r(i + 20) * (w - 0.42), y + 0.18 + r(i + 40) * (h - 0.48), 0.14, 0.14);
          }
        }
        break;
      case 'locker':
        ctx.fillStyle = color;
        ctx.fillRect(x + 0.08, y + 0.08, w - 0.16, h - 0.16);
        ctx.strokeStyle = '#3d5058';
        ctx.lineWidth = 0.03;
        for (let i = 1; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(x + 0.08 + i * 0.28, y + 0.1);
          ctx.lineTo(x + 0.08 + i * 0.28, y + h - 0.1);
          ctx.stroke();
        }
        break;
      case 'desk':
        ctx.fillStyle = color;
        ctx.fillRect(x + 0.14, y + 0.16, w - 0.28, h - 0.44);
        ctx.fillStyle = '#5d4a33';
        ctx.fillRect(x + 0.32, y + 0.66, 0.36, 0.2);
        break;
      case 'table':
        ctx.fillStyle = color;
        ctx.fillRect(x + 0.14, y + 0.18, w - 0.28, h - 0.36);
        ctx.fillStyle = '#5d4a33';
        ctx.fillRect(x + 0.3, y - 0.05, 0.3, 0.18);
        ctx.fillRect(x + w - 0.6, y + h - 0.13, 0.3, 0.18);
        break;
      case 'altar':
        ctx.fillStyle = color;
        ctx.fillRect(x + 0.06, y + 0.12, w - 0.12, h - 0.24);
        ctx.fillStyle = '#c9a64a';
        ctx.fillRect(x + 0.06, y + h - 0.2, w - 0.12, 0.05);
        ctx.fillStyle = '#fff6d8';
        for (let i = 0; i < 3; i++) ctx.fillRect(x + 0.5 + i * 0.95, y + 0.3, 0.07, 0.07);
        break;
      case 'pew':
        ctx.fillStyle = color;
        ctx.fillRect(x + 0.04, y + 0.3, w - 0.08, h - 0.6);
        ctx.fillStyle = '#4e3520';
        ctx.fillRect(x + 0.04, y + 0.62, w - 0.08, 0.08);
        break;
      case 'tomb':
        ctx.fillStyle = color;
        ctx.fillRect(x + 0.16, y + 0.1, w - 0.32, h - 0.2);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x + 0.16, y + 0.1, w - 0.32, 0.06);
        ctx.fillStyle = '#7d786c';
        ctx.fillRect(x + 0.47, y + 0.22, 0.06, 0.4);
        ctx.fillRect(x + 0.36, y + 0.32, 0.28, 0.06);
        break;
      case 'hoop': {
        const dir = x < this.game.map.w / 2 ? 1 : -1;
        ctx.fillStyle = '#5b5b5b';
        ctx.fillRect(x + 0.4, y + 0.4, 0.2, 0.2);
        ctx.fillStyle = '#f2f2f2';
        ctx.fillRect(x + 0.5 + dir * 0.18 - 0.03, y + 0.1, 0.06, 0.8);
        ctx.strokeStyle = '#e0602a';
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        ctx.arc(x + 0.5 + dir * 0.42, y + 0.5, 0.16, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      default: // cabinet, drawer: their tops, with the wood's grain (a lamp on the chest of drawers)
        this.drawLid(ctx, color, x + 0.08, y + 0.08, w - 0.16, h - 0.16, true);
        if (f.kind === 'drawer') {
          ctx.fillStyle = '#e8dcb0';
          ctx.beginPath();
          ctx.arc(x + w - 0.3, y + 0.32, 0.12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#b89a52';
          ctx.beginPath();
          ctx.arc(x + w - 0.3, y + 0.32, 0.04, 0, Math.PI * 2);
          ctx.fill();
        }
    }
    if (f.container && f.searched) {
      ctx.fillStyle = 'rgba(10, 10, 10, 0.38)';
      ctx.fillRect(x + 0.05, y + 0.05, w - 0.1, h - 0.1);
    }
    ctx.restore();
  }

  // A box seen from straight above: its top, a lighter bevel, a dark rim, and the grain of wood.
  drawLid(ctx, color, x, y, w, h, grain) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(x + 0.04, y + 0.04, w - 0.08, h - 0.08);
    if (grain) {
      ctx.strokeStyle = 'rgba(0,0,0,0.13)';
      ctx.lineWidth = 0.02;
      const long = w >= h;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        if (long) {
          ctx.moveTo(x + 0.06, y + (h * i) / 4);
          ctx.lineTo(x + w - 0.06, y + (h * i) / 4);
        } else {
          ctx.moveTo(x + (w * i) / 4, y + 0.06);
          ctx.lineTo(x + (w * i) / 4, y + h - 0.06);
        }
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 0.025;
    ctx.strokeRect(x, y, w, h);
  }

  // Furniture that faces into its room. It is drawn in its own frame: across is along the wall,
  // deep is out into the room, and the back (against the wall) is at -deep/2.
  drawRoomPiece(ctx, f, stocked) {
    const side = f.face === 1 || f.face === 3;
    const W = side ? f.h : f.w;
    const D = side ? f.w : f.h;
    const L = -W / 2;
    const B = -D / 2;
    const r = k => tileHash(f.id, k, 7);
    const rect = (c, x, y, w, h) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    };
    const disc = (c, x, y, rad) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    };
    const line = (c, lw, xa, ya, xb, yb) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(xa, ya);
      ctx.lineTo(xb, yb);
      ctx.stroke();
    };
    ctx.translate(f.x + f.w / 2, f.y + f.h / 2);
    ctx.rotate((f.face || 0) * Math.PI / 2);
    switch (f.kind) {
      case 'bed':
      case 'bunk': {
        const metal = f.kind === 'bunk';
        rect(metal ? '#6d7378' : '#6b4a2e', L + 0.04, B + 0.05, W - 0.08, D - 0.1);
        rect('#e8e2d0', L + 0.1, B + 0.11, W - 0.2, D - 0.22);
        const blankets = ['#5a7fa8', '#b8574a', '#7aa05a', '#c9a64a', '#8a6aa0'];
        if (W >= D) {
          rect('#f6f3ea', L + 0.14, B + 0.17, 0.36, D - 0.34);
          rect(blankets[Math.floor(r(1) * blankets.length)], L + 0.62, B + 0.11, W - 0.72, D - 0.22);
          rect('rgba(255,255,255,0.18)', L + 0.62, B + 0.11, 0.07, D - 0.22);
        } else {
          rect('#f6f3ea', L + 0.17, B + 0.14, W - 0.34, 0.36);
          rect(blankets[Math.floor(r(1) * blankets.length)], L + 0.11, B + 0.62, W - 0.22, D - 0.72);
        }
        if (metal) {
          ctx.strokeStyle = '#3f454b';
          ctx.lineWidth = 0.05;
          ctx.strokeRect(L + 0.02, B + 0.03, W - 0.04, D - 0.06); // the bunk above
        }
        break;
      }
      case 'sofa': {
        const sofas = [['#7d5a4a', '#5e4236'], ['#4f6b7a', '#3b5260'], ['#6b6b4a', '#4f4f36'], ['#8a4a4a', '#6a3636']];
        const [seat, back] = sofas[Math.floor(r(2) * sofas.length)];
        rect(back, L + 0.06, B + 0.08, W - 0.12, 0.26);
        rect(seat, L + 0.06, B + 0.32, W - 0.12, D - 0.52);
        rect(back, L + 0.06, B + 0.08, 0.18, D - 0.28);
        rect(back, L + W - 0.24, B + 0.08, 0.18, D - 0.28);
        if (W > 1.5) line('rgba(0,0,0,0.25)', 0.025, 0, B + 0.34, 0, B + D - 0.22);
        break;
      }
      case 'tv':
        rect('#5a4330', L + 0.08, B + 0.06, W - 0.16, 0.44);
        rect('#141619', L + 0.14, B + 0.1, W - 0.28, 0.1);
        rect('rgba(255,255,255,0.2)', L + 0.17, B + 0.11, 0.2, 0.03);
        break;
      case 'lowtable':
        rect('#8a6440', L + 0.18, B + 0.24, W - 0.36, D - 0.48);
        rect('rgba(255,255,255,0.1)', L + 0.18, B + 0.24, W - 0.36, 0.05);
        disc('#e8e2d0', 0.08, 0.02, 0.07);
        break;
      case 'dining': {
        for (const cx of [L + W * 0.25, L + W * 0.75]) {
          rect('#5d4a33', cx - 0.16, B - 0.05, 0.32, 0.26);
          rect('#5d4a33', cx - 0.16, B + D - 0.21, 0.32, 0.26);
        }
        rect('#8a6440', L + 0.1, B + 0.16, W - 0.2, D - 0.32);
        rect('rgba(255,255,255,0.1)', L + 0.1, B + 0.16, W - 0.2, 0.05);
        disc('#e8e2d0', L + W * 0.25, B + 0.36, 0.09);
        disc('#e8e2d0', L + W * 0.75, B + D - 0.36, 0.09);
        break;
      }
      case 'stove':
        rect('#d7d4cc', L + 0.06, B + 0.05, W - 0.12, D - 0.25);
        disc('#2a2a2a', -0.2, B + 0.33, 0.13);
        disc('#2a2a2a', 0.2, B + 0.33, 0.13);
        disc('#555', -0.2, B + 0.33, 0.05);
        disc('#555', 0.2, B + 0.33, 0.05);
        rect('#9aa09a', L + 0.12, B + D - 0.3, W - 0.24, 0.05);
        break;
      case 'sink':
        rect('#b8b2a6', L + 0.04, B + 0.05, W - 0.08, D - 0.25);
        rect('#e6e8e6', L + 0.2, B + 0.17, W - 0.4, 0.36);
        ctx.strokeStyle = '#8f948f';
        ctx.lineWidth = 0.025;
        ctx.strokeRect(L + 0.2, B + 0.17, W - 0.4, 0.36);
        rect('#9aa3ab', -0.03, B + 0.06, 0.06, 0.15);
        break;
      case 'toilet':
        rect('#f0f0ec', -0.24, B + 0.05, 0.48, 0.2);
        ctx.fillStyle = '#f0f0ec';
        ctx.beginPath();
        ctx.ellipse(0, B + 0.5, 0.2, 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#b9bdb9';
        ctx.lineWidth = 0.025;
        ctx.stroke();
        ctx.fillStyle = '#cfe0e6';
        ctx.beginPath();
        ctx.ellipse(0, B + 0.52, 0.11, 0.15, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'basin':
        rect('#bfd6de', -0.32, B + 0.03, 0.64, 0.07);
        rect('#f0f0ec', -0.26, B + 0.12, 0.52, 0.36);
        ctx.strokeStyle = '#b9bdb9';
        ctx.lineWidth = 0.025;
        ctx.strokeRect(-0.26, B + 0.12, 0.52, 0.36);
        disc('#9aa09a', 0, B + 0.32, 0.04);
        break;
      case 'drum':
        disc('#2f6fb3', 0, 0, 0.32);
        disc('#5e95c9', 0, 0, 0.25);
        disc('#e0503c', 0.1, -0.06, 0.07); // a dipper floating in it
        line('#e0503c', 0.03, 0.1, -0.06, 0.26, -0.18);
        break;
      case 'wardrobe': // its top, with a suitcase on it
        this.drawLid(ctx, '#6b4a2e', L + 0.06, B + 0.05, W - 0.12, D - 0.33, true);
        if (W > 0.9) {
          rect('#3f5a6e', L + 0.2, B + 0.12, Math.min(0.5, W - 0.5), D - 0.52);
          line('rgba(255,255,255,0.25)', 0.02, L + 0.24, B + 0.2, L + 0.16 + Math.min(0.5, W - 0.5), B + 0.2);
        }
        break;
      case 'bench':
        rect('#8a6440', L + 0.06, B + 0.14, W - 0.12, 0.36);
        line('rgba(0,0,0,0.25)', 0.02, L + 0.08, B + 0.26, L + W - 0.08, B + 0.26);
        line('rgba(0,0,0,0.25)', 0.02, L + 0.08, B + 0.38, L + W - 0.08, B + 0.38);
        break;
      case 'filing':
        rect('#7d858c', L + 0.16, B + 0.05, W - 0.32, D - 0.33);
        rect('#5a6066', L + 0.16, B + D - 0.33, W - 0.32, 0.05);
        break;
      case 'cot':
        rect('#7d858c', L + 0.08, B + 0.05, W - 0.16, D - 0.1);
        rect('#9aa08f', L + 0.13, B + 0.1, W - 0.26, D - 0.2);
        if (W >= D) rect('#c9c9bd', L + 0.16, B + 0.13, 0.3, D - 0.26);
        else rect('#c9c9bd', L + 0.16, B + 0.13, W - 0.32, 0.3);
        break;
      case 'gunlocker': // its steel top, a yellow stripe along the front
        this.drawLid(ctx, '#3c4148', L + 0.08, B + 0.05, W - 0.16, D - 0.3);
        rect('#d9b23a', L + 0.08, B + D - 0.31, W - 0.16, 0.06);
        break;
      case 'ammobox':
        rect('#4e5a38', L + 0.16, B + 0.12, W - 0.32, D - 0.36);
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 0.03;
        ctx.strokeRect(L + 0.16, B + 0.12, W - 0.32, D - 0.36);
        rect(stocked ? '#e6c24f' : 'rgba(230, 220, 170, 0.35)', -0.18, B + 0.34, 0.36, 0.1);
        break;
      case 'gear':
        rect('#5a5f66', L + 0.08, B + 0.06, W - 0.16, 0.06);
        for (const cx of [L + 0.31, L + W - 0.31]) {
          rect('#c9a64a', cx - 0.15, B + 0.12, 0.3, 0.42);
          rect('#dfe6e6', cx - 0.15, B + 0.36, 0.3, 0.04);
        }
        disc('#e6c24f', L + 0.31, B + 0.72, 0.12);
        disc('#c23b2a', L + W - 0.31, B + 0.72, 0.12);
        break;
      case 'hose':
        rect('#6d7378', -0.08, B + 0.03, 0.16, 0.12);
        disc('#8a1f1a', 0, B + 0.42, 0.3);
        disc('#c23b2a', 0, B + 0.42, 0.23);
        disc('#8a1f1a', 0, B + 0.42, 0.13);
        disc('#3a3a3a', 0, B + 0.42, 0.06);
        break;
      case 'hbed': {
        // Head to the wall, the long way out into the room (or lying across, against a wall).
        const across = W > D;
        if (across) ctx.rotate(-Math.PI / 2);
        const bw = across ? D : W;
        const bd = across ? W : D;
        const bl = -bw / 2;
        const bb = -bd / 2;
        rect('#9aa3ab', bl + 0.06, bb + 0.04, bw - 0.12, bd - 0.08);
        rect('#f2f2ee', bl + 0.12, bb + 0.1, bw - 0.24, bd - 0.2);
        rect('#ffffff', bl + 0.18, bb + 0.15, bw - 0.36, 0.28);
        rect('#a9c8de', bl + 0.12, bb + 0.62, bw - 0.24, bd - 0.78);
        rect('rgba(255,255,255,0.35)', bl + 0.12, bb + 0.62, bw - 0.24, 0.06);
        line('#6d757c', 0.04, bl + 0.08, bb + 0.55, bl + 0.08, bb + bd - 0.35);
        line('#6d757c', 0.04, bl + bw - 0.08, bb + 0.55, bl + bw - 0.08, bb + bd - 0.35);
        rect('#6d757c', bl + 0.06, bb + bd - 0.12, bw - 0.12, 0.07);
        break;
      }
      case 'bedside':
        rect('#d8d4ca', L + 0.16, B + 0.08, W - 0.32, D - 0.38);
        line('rgba(0,0,0,0.25)', 0.025, L + 0.2, B + 0.36, L + W - 0.2, B + 0.36);
        disc('#f4f4f0', 0.1, B + 0.24, 0.07); // a cup
        disc('#6fb7d9', 0.1, B + 0.24, 0.04);
        break;
      case 'ivstand':
        disc('rgba(0,0,0,0.2)', 0.02, 0.04, 0.17);
        line('#7d858c', 0.04, -0.13, 0.12, 0.13, -0.08);
        line('#7d858c', 0.04, -0.13, -0.08, 0.13, 0.12);
        disc('#9aa3ab', 0, 0, 0.05);
        rect('#d6ecf5', -0.09, -0.3, 0.18, 0.22); // the drip bag
        ctx.strokeStyle = '#8fb3c4';
        ctx.lineWidth = 0.02;
        ctx.strokeRect(-0.09, -0.3, 0.18, 0.22);
        line('#cfe0e6', 0.02, 0, -0.08, 0.2, 0.3);
        break;
      case 'wheelchair':
        rect('#1c1f22', -0.32, B + 0.18, 0.08, 0.56);
        rect('#1c1f22', 0.24, B + 0.18, 0.08, 0.56);
        rect('#3c4148', -0.22, B + 0.22, 0.44, 0.42);
        rect('#2a2d31', -0.22, B + 0.12, 0.44, 0.1);
        rect('#9aa3ab', -0.2, B + 0.68, 0.12, 0.08);
        rect('#9aa3ab', 0.08, B + 0.68, 0.12, 0.08);
        break;
      case 'exambed':
        rect('#b8b2a6', L + 0.06, B + 0.1, W - 0.12, D - 0.22);
        rect('#5f8fa8', L + 0.1, B + 0.14, W - 0.2, D - 0.3);
        rect('#4d7a91', L + 0.1, B + 0.14, 0.36, D - 0.3);
        rect('#f4f1e8', L + 0.52, B + 0.24, W - 0.7, D - 0.5); // the paper sheet
        break;
      case 'medcab': { // its white top, with a red cross painted on it
        this.drawLid(ctx, '#e8ece9', L + 0.1, B + 0.05, W - 0.2, D - 0.36);
        const my = B + 0.05 + (D - 0.36) / 2;
        rect('#d23b32', -0.11, my - 0.03, 0.22, 0.06);
        rect('#d23b32', -0.03, my - 0.11, 0.06, 0.22);
        break;
      }
      case 'medshelf': {
        rect('#e8e4da', L + 0.06, B + 0.05, W - 0.12, D - 0.45);
        line('rgba(0,0,0,0.15)', 0.02, L + 0.08, B + 0.3, L + W - 0.08, B + 0.3);
        if (stocked) {
          const boxes = ['#f4f4f0', '#6fb7d9', '#e46a6a', '#7fae8f', '#e6c24f'];
          for (let i = 0; i < 6; i++) {
            ctx.fillStyle = boxes[Math.floor(r(10 + i) * boxes.length)];
            ctx.fillRect(L + 0.1 + (i % 3) * 0.27, B + 0.09 + Math.floor(i / 3) * 0.24, 0.2, 0.17);
          }
        }
        break;
      }
      case 'medfridge': // its top: the vent at the back, a blue light at the front
        this.drawLid(ctx, '#f0f2f2', L + 0.1, B + 0.05, W - 0.2, D - 0.3);
        rect('rgba(0,0,0,0.12)', L + 0.2, B + 0.12, W - 0.4, 0.05);
        disc('#3b8fd8', L + W - 0.24, B + D - 0.36, 0.035);
        break;
      case 'optable':
        disc('rgba(255, 250, 220, 0.22)', 0, 0, 0.62); // the lamp's pool of light
        rect('#7d858c', L + 0.12, B + 0.26, W - 0.24, D - 0.52);
        rect('#3f7f8c', L + 0.16, B + 0.3, W - 0.32, D - 0.6);
        rect('#346a75', L + 0.16, B + 0.3, 0.3, D - 0.6);
        ctx.strokeStyle = 'rgba(201, 207, 214, 0.9)';
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        ctx.arc(0, 0, 0.28, 0, Math.PI * 2);
        ctx.stroke();
        break;
      case 'cart':
        rect('#c9cfd6', -0.3, B + 0.1, 0.6, 0.48);
        rect('#aab2ba', -0.3, B + 0.1, 0.6, 0.06);
        if (stocked) {
          line('#eef2f5', 0.03, -0.2, B + 0.28, 0.0, B + 0.28);
          line('#eef2f5', 0.03, -0.2, B + 0.4, 0.05, B + 0.4);
          rect('#f4f4f0', 0.06, B + 0.22, 0.16, 0.24);
        }
        for (const [cx, cy] of [[-0.26, B + 0.14], [0.26, B + 0.14], [-0.26, B + 0.56], [0.26, B + 0.56]]) disc('#2a2d31', cx, cy, 0.04);
        break;
      case 'monitor': // from above: the stand's round foot, the screen a thin bar, its green glow
        disc('#5a6066', 0, B + 0.3, 0.2);
        disc('#7d858c', 0, B + 0.3, 0.05);
        rect('#141619', -0.3, B + 0.38, 0.6, 0.09);
        rect('rgba(95, 211, 138, 0.55)', -0.27, B + 0.47, 0.54, 0.025);
        break;
      case 'aisle': {
        // A shop shelf with goods on both sides.
        rect('#d9d4c8', L + 0.08, B + 0.16, W - 0.16, D - 0.32);
        line('rgba(0,0,0,0.25)', 0.03, L + 0.1, 0, L + W - 0.1, 0);
        if (stocked) {
          const goods = ['#f4f4f0', '#6fb7d9', '#e46a6a', '#7fae8f', '#e6c24f', '#b37ad1'];
          const n = Math.round(W * 3);
          for (let i = 0; i < n; i++) {
            ctx.fillStyle = goods[Math.floor(r(30 + i) * goods.length)];
            ctx.fillRect(L + 0.12 + i * ((W - 0.36) / n), B + 0.2, 0.18, 0.12);
            ctx.fillStyle = goods[Math.floor(r(60 + i) * goods.length)];
            ctx.fillRect(L + 0.12 + i * ((W - 0.36) / n), B + D - 0.32, 0.18, 0.12);
          }
        }
        break;
      }
      case 'stockbox':
        rect('#b58a56', L + 0.12, B + 0.08, 0.44, 0.38);
        rect('#c79b63', L + 0.38, B + 0.3, 0.46, 0.4);
        line('#e6d3a8', 0.04, L + 0.34, B + 0.08, L + 0.34, B + 0.46);
        line('#e6d3a8', 0.04, L + 0.61, B + 0.3, L + 0.61, B + 0.7);
        break;
      case 'firetruck': {
        // The long way is across. The cab at one end, ladders on the roof, lights on the cab.
        rect('#c23b2a', L + 0.08, B + 0.1, W - 0.16, D - 0.2);
        rect('#a8322a', L + W - 1.25, B + 0.1, 1.17, D - 0.2);
        rect('#2a3440', L + W - 0.48, B + 0.28, 0.24, D - 0.56);
        rect('#3b6fd8', L + W - 1.15, B + 0.2, 0.12, (D - 0.4) / 2);
        rect('#e04a3a', L + W - 1.15, B + 0.2 + (D - 0.4) / 2, 0.12, (D - 0.4) / 2);
        rect('#f2f2f2', L + 0.08, B + D - 0.26, W - 1.35, 0.06);
        for (const ly of [-0.26, 0.26]) line('#c9cfd6', 0.05, L + 0.3, ly, L + W - 1.45, ly);
        for (let lx = L + 0.4; lx < L + W - 1.45; lx += 0.3) line('#c9cfd6', 0.035, lx, -0.26, lx, 0.26);
        break;
      }
    }
  }

  // Cell bars: a rail with posts, along the tile.
  drawBars(ctx, f) {
    const { x, y } = f;
    ctx.fillStyle = '#3a3f45';
    if (f.dir === 'h') {
      ctx.fillRect(x, y + 0.46, 1.01, 0.08);
      ctx.fillStyle = '#2c3035';
      for (let i = 0; i < 5; i++) ctx.fillRect(x + 0.07 + i * 0.2, y + 0.42, 0.07, 0.16);
    } else {
      ctx.fillRect(x + 0.46, y, 0.08, 1.01);
      ctx.fillStyle = '#2c3035';
      for (let i = 0; i < 5; i++) ctx.fillRect(x + 0.42, y + 0.07 + i * 0.2, 0.16, 0.07);
    }
  }

  // Things lying on the ground: what you dropped, what fell from a soldier.
  drawGroundItems(ctx, view) {
    const g = this.game;
    const p = g.player;
    for (const it of g.ground || []) {
      if (it.x < view.x0 - 1 || it.x > view.x1 + 1 || it.y < view.y0 - 1 || it.y > view.y1 + 1) continue;
      const def = ITEMS[it.id];
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(it.x + 0.04, it.y + 0.06, 0.26, 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      if (def.kind === 'weapon' || def.kind === 'gun') {
        const back = def.long ? 0.24 : 0.12;
        this.drawHeld(ctx, { x: it.x - Math.cos(it.angle) * back, y: it.y - Math.sin(it.angle) * back }, { id: it.id, angle: it.angle });
      } else {
        ctx.translate(it.x, it.y);
        ctx.rotate(it.angle);
        const w = def.kind === 'plank' ? 0.55 : def.kind === 'ammo' ? 0.22 : 0.26;
        const h = def.kind === 'plank' ? 0.32 : 0.18;
        ctx.fillStyle = def.color;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.strokeStyle = 'rgba(0,0,0,0.45)';
        ctx.lineWidth = 0.03;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(-w / 2, -h / 2, w, 0.04);
      }
      ctx.restore();
      if (!p.vehicle && Math.hypot(it.x - p.x, it.y - p.y) < GROUND_REACH) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 0.03;
        ctx.beginPath();
        ctx.arc(it.x, it.y, 0.34, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  drawTargets(ctx, s, time) {
    const g = this.game;
    if (g.state !== 'play') return;
    const pulse = 0.55 + 0.35 * Math.sin(time * 5);
    const outline = (t, color) => {
      ctx.strokeStyle = color;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 2 / s;
      ctx.strokeRect(t.x + 0.03, t.y + 0.03, t.w - 0.06, t.h - 0.06);
      ctx.globalAlpha = 1;
    };
    const use = g.targets.use;
    if (use && use.kind === 'vehicle') {
      const def = VEHICLE_TYPES[use.v.kind];
      ctx.save();
      ctx.translate(use.v.cx, use.v.cy);
      ctx.rotate(use.v.angle);
      ctx.strokeStyle = '#f0c46a';
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 2 / s;
      ctx.beginPath();
      ctx.roundRect(-def.len / 2 - 0.1, -def.wid / 2 - 0.1, def.len + 0.2, def.wid + 0.2, 0.3);
      ctx.stroke();
      ctx.restore();
    } else if (use && use.kind !== 'heli') outline(use, '#f0c46a');
    if (g.targets.board && (!g.targets.use || g.targets.board.o !== g.targets.use.o)) outline(g.targets.board, '#c99a62');
  }

  // ================================================================ people, animated
  // Each person keeps a little animation state here (walk cycle, turning, flashes, falls),
  // so the game rules never need to know about it.

  animState(e) {
    let a = this.anims.get(e);
    if (!a) {
      a = {
        x: e.x, y: e.y, speed: 0, stride: 0, phase: Math.random() * 6.28, body: e.angle || 0,
        chase: 0, flash: 0, prevStun: 0, deadAt: -1, seed: Math.random() * 100, step: 0,
        landed: false, limpArm: Math.random() < 0.4 ? (Math.random() < 0.5 ? -1 : 1) : 0,
      };
      this.anims.set(e, a);
    }
    return a;
  }

  // Moves the walk cycle on by how far the person really moved this frame.
  stepAnim(e, cycle, limp = 0) {
    const a = this.animState(e);
    const dt = this.dt;
    let moved = Math.hypot(e.x - a.x, e.y - a.y);
    if (moved > 2) moved = 0; // a jump (new game, respawn): no stride
    a.x = e.x;
    a.y = e.y;
    const sp = dt > 0 ? moved / dt : 0;
    a.speed += (sp - a.speed) * Math.min(1, dt * 10);
    a.phase += moved * cycle * (1 + limp * Math.sin(a.phase));
    a.body = lerpAngle(a.body, e.angle, Math.min(1, dt * 14));
    a.flash = Math.max(0, a.flash - dt * 5);
    return a;
  }

  // Dust kicked up by running feet, and by bodies hitting the ground.
  puff(x, y, size = 0.12, life = 0.45, dark = false) {
    this.puffs.push({ x, y, r: size, t: 0, life, dark });
    if (this.puffs.length > 80) this.puffs.shift();
  }

  drawPuffs(ctx) {
    for (const f of this.puffs) f.t += this.dt;
    this.puffs = this.puffs.filter(f => f.t < f.life);
    for (const f of this.puffs) {
      const k = f.t / f.life;
      ctx.fillStyle = f.dark ? `rgba(48, 46, 44, ${0.5 * (1 - k)})` : `rgba(196, 186, 162, ${0.35 * (1 - k)})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * (0.6 + k * 1.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // One person from above. Local coordinates: +x is the way they face, +y their right side.
  // pose: angle, sway, phase, stride, lean, crouch, breathe, hands [left, right], item, head,
  //       shake, flash, flashColor, extra(ctx) for something held in front.
  drawFigure(ctx, x, y, pose, look) {
    ctx.save();
    ctx.translate(x + (pose.shake ? pose.shake.x : 0), y + (pose.shake ? pose.shake.y : 0));
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0.06, 0.09, 0.3, 0.27, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(pose.angle + (pose.sway || 0));
    const lean = pose.lean || 0;
    const crouch = pose.crouch || 0;
    const stride = pose.stride || 0;

    // Legs and feet, stepping out from under the body. From above, pants show as a band at the hips.
    const legs = look.legs;
    if (legs && legs.style !== 'skirt') {
      ctx.fillStyle = legs.color;
      ctx.strokeStyle = shadeColor(legs.color, -0.4);
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.ellipse(-0.01, 0, 0.205, 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const s of [-1, 1]) {
      const fp = pose.phase + (s > 0 ? 0 : Math.PI);
      const fx = Math.sin(fp) * 0.17 * stride;
      const up = Math.cos(fp) > 0 ? 1 + 0.12 * stride : 1;
      const fy = s * (0.1 - crouch * 0.01);
      if (legs) {
        ctx.lineCap = 'round';
        ctx.lineWidth = 0.1;
        ctx.strokeStyle = legs.style === 'long' ? legs.color : look.skin;
        ctx.beginPath();
        ctx.moveTo(-0.02, fy);
        ctx.lineTo(fx - 0.02, fy);
        ctx.stroke();
        if (legs.style === 'shorts') {
          ctx.strokeStyle = legs.color;
          ctx.lineWidth = 0.115;
          ctx.beginPath();
          ctx.moveTo(-0.02, fy);
          ctx.lineTo(fx * 0.45 - 0.02, fy);
          ctx.stroke();
        }
      }
      ctx.fillStyle = look.shoe;
      ctx.beginPath();
      ctx.ellipse(fx - 0.02, fy, 0.085 * up, 0.05 * up, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (legs && legs.style === 'skirt') {
      ctx.fillStyle = legs.color;
      ctx.strokeStyle = shadeColor(legs.color, -0.4);
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.ellipse(-0.01, 0, 0.22, 0.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Arms: a sleeve from the shoulder to the hand.
    const hands = pose.hands;
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      const h = hands[i];
      ctx.strokeStyle = look.sleeve;
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.moveTo(lean * 0.5, s * 0.19);
      ctx.lineTo(h.x, h.y);
      ctx.stroke();
    }
    if (pose.item) this.drawHeld(ctx, hands[1], pose.item);
    if (pose.extra) pose.extra(ctx);
    ctx.fillStyle = look.skin;
    for (const h of hands) {
      ctx.beginPath();
      ctx.arc(h.x, h.y, 0.062, 0, Math.PI * 2);
      ctx.fill();
    }

    // Body, breathing.
    const br = pose.breathe || 0;
    ctx.save();
    ctx.translate(lean * 0.5, 0);
    ctx.scale(1 - crouch * 0.06 + br * 0.5, 1 - crouch * 0.05 + br);
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.17, 0.29, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = look.outline;
    ctx.lineWidth = 0.035;
    ctx.stroke();
    if (look.top) this.drawTopDetails(ctx, look.top);
    // A backpack on your back (bigger packs stick out further), straps over the shoulders.
    if (look.pack) {
      const deep = 0.1 + (look.packSize || 2) * 0.012;
      const wide = 0.15 + (look.packSize || 2) * 0.01;
      ctx.fillStyle = look.pack;
      ctx.strokeStyle = shadeColor(look.pack, -0.45);
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.roundRect(-0.12 - deep, -wide, deep + 0.04, wide * 2, 0.05);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shadeColor(look.pack, -0.2);
      ctx.fillRect(-0.12 - deep * 0.8, -wide * 0.6, deep * 0.45, wide * 1.2); // the flap
      ctx.strokeStyle = shadeColor(look.pack, -0.3);
      ctx.lineWidth = 0.04;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-0.08, s * wide * 0.7);
        ctx.lineTo(0.06, s * 0.15);
        ctx.stroke();
      }
    }
    if (pose.flash > 0) {
      ctx.fillStyle = pose.flashColor || '#ff5040';
      ctx.globalAlpha = Math.min(1, pose.flash) * 0.65;
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.17, 0.29, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // Head.
    const hd = pose.head || {};
    ctx.save();
    ctx.translate(lean + 0.03 + (hd.x || 0) - crouch * 0.02, hd.y || 0);
    ctx.rotate(hd.turn || 0);
    const hr = 0.15 - crouch * 0.006;
    if (look.top && look.top.style === 'jacket') {
      // A collar around the neck.
      ctx.fillStyle = shadeColor(look.top.color, 0.14);
      ctx.beginPath();
      ctx.arc(0, 0, hr + 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawHair(ctx, look, hr, false);
    ctx.fillStyle = look.skin;
    ctx.beginPath();
    ctx.arc(0, 0, hr, 0, Math.PI * 2);
    ctx.fill();
    this.drawHair(ctx, look, hr, true);
    if (look.face) this.drawFaceTop(ctx, look.face, hr, look.hair);
    if (look.gear && look.gear.head) this.drawHeadGearTop(ctx, look.gear.head, hr);
    if (look.eyes) {
      if (look.glow) {
        ctx.fillStyle = look.glow;
        ctx.beginPath();
        ctx.arc(0.1, 0, 0.11, -0.9, 0.9);
        ctx.fill();
      }
      ctx.fillStyle = look.eyes;
      ctx.beginPath();
      ctx.arc(0.1, 0.055, 0.032, 0, Math.PI * 2);
      ctx.arc(0.1, -0.055, 0.032, 0, Math.PI * 2);
      ctx.fill();
    }
    if (pose.flash > 0) {
      ctx.fillStyle = pose.flashColor || '#ff5040';
      ctx.globalAlpha = Math.min(1, pose.flash) * 0.65;
      ctx.beginPath();
      ctx.arc(0, 0, hr, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    ctx.restore();
  }

  // Head gear from above, in the head's frame (+x is the front).
  drawHeadGearTop(ctx, id, hr) {
    if (id === 'headlamp') {
      ctx.strokeStyle = '#2a2a2a';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.arc(0, 0, hr - 0.005, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#e0b84a';
      ctx.strokeStyle = '#3a3220';
      ctx.lineWidth = 0.015;
      ctx.beginPath();
      ctx.roundRect(hr - 0.05, -0.04, 0.07, 0.08, 0.015);
      ctx.fill();
      ctx.stroke();
    } else if (id === 'goggles') {
      ctx.strokeStyle = '#2a2a2a';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.arc(0, 0, hr - 0.01, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(170, 215, 230, 0.9)';
      ctx.lineWidth = 0.045;
      ctx.beginPath();
      ctx.arc(0, 0, hr - 0.005, -0.85, 0.85);
      ctx.stroke();
    } else if (id === 'faceshield') {
      ctx.fillStyle = 'rgba(200, 230, 240, 0.35)';
      ctx.strokeStyle = 'rgba(220, 240, 245, 0.85)';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.arc(0, 0, hr + 0.06, -1.35, 1.35);
      ctx.arc(0, 0, hr - 0.02, 1.35, -1.35, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#2a2a2a';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.arc(0, 0, hr - 0.01, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // A jacket, hoodie or vest from above, in the body's frame (+x is the front).
  drawTopDetails(ctx, top) {
    if (top.style === 'vest') {
      // The shirt shows at the shoulders.
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.17, 0.29, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = top.shirt;
      ctx.fillRect(-0.2, 0.19, 0.4, 0.12);
      ctx.fillRect(-0.2, -0.31, 0.4, 0.12);
      ctx.restore();
    } else if (top.style === 'hoodie') {
      // The hood, down on your back.
      ctx.fillStyle = shadeColor(top.color, -0.15);
      ctx.strokeStyle = shadeColor(top.color, -0.45);
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.ellipse(-0.14, 0, 0.075, 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (top.style === 'jacket') {
      // Shoulder seams.
      ctx.strokeStyle = shadeColor(top.color, -0.35);
      ctx.lineWidth = 0.018;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-0.12, s * 0.2);
        ctx.lineTo(0.12, s * 0.2);
        ctx.stroke();
      }
    }
    if (top.vest) {
      // A vest over whatever you have on: the shoulders still show what is under it.
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.17, 0.29, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = top.vest;
      ctx.fillRect(-0.2, -0.19, 0.4, 0.38);
      ctx.strokeStyle = shadeColor(top.vest, -0.45);
      ctx.lineWidth = 0.018;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-0.2, s * 0.19);
        ctx.lineTo(0.2, s * 0.19);
        ctx.stroke();
      }
      if (top.vestStripes) {
        ctx.fillStyle = 'rgba(232, 238, 240, 0.75)';
        ctx.fillRect(-0.1, -0.19, 0.03, 0.38);
      }
      ctx.restore();
    }
  }

  // What you wear, from the front, for the face portrait: under (before the neck) or over (after).
  drawFrontClothes(ctx, look, over) {
    const t = look.top || { style: 'none', color: look.body, shirt: look.body };
    const shoulders = () => {
      ctx.beginPath();
      ctx.ellipse(0, 1.28, 1.0, 0.55, 0, 0, Math.PI * 2);
    };
    const poly = pts => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fill();
    };
    if (!over) {
      ctx.fillStyle = t.style === 'hoodie' || t.style === 'jacket' ? t.color : t.shirt;
      shoulders();
      ctx.fill();
      ctx.save();
      shoulders();
      ctx.clip();
      if (t.style === 'jacket') {
        ctx.fillStyle = t.shirt;
        poly([[-0.24, 0.7], [0.24, 0.7], [0.09, 1.9], [-0.09, 1.9]]);
        ctx.strokeStyle = shadeColor(t.color, -0.3);
        ctx.lineWidth = 0.04;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(s * 0.25, 0.72);
          ctx.lineTo(s * 0.09, 1.6);
          ctx.stroke();
        }
      } else if (t.style === 'vest') {
        ctx.fillStyle = t.color;
        for (const s of [-1, 1]) poly([[s * 0.6, 0.84], [s * 0.2, 0.76], [s * 0.07, 1.9], [s * 0.7, 1.9]]);
      }
      if (t.vest) {
        ctx.fillStyle = t.vest;
        for (const s of [-1, 1]) poly([[s * 0.62, 0.86], [s * 0.22, 0.78], [s * 0.08, 1.9], [s * 0.72, 1.9]]);
      }
      ctx.restore();
      if (t.style !== 'hoodie') {
        ctx.fillStyle = shadeColor(t.shirt, -0.25);
        ctx.beginPath();
        ctx.ellipse(0, 0.78, 0.26, 0.09, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    if (t.style === 'hoodie') {
      ctx.fillStyle = shadeColor(t.color, -0.12);
      ctx.beginPath();
      ctx.ellipse(0, 0.8, 0.46, 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e8e4da';
      ctx.lineWidth = 0.025;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 0.1, 0.86);
        ctx.lineTo(s * 0.12, 1.12);
        ctx.stroke();
      }
    } else if (t.style === 'jacket') {
      ctx.fillStyle = shadeColor(t.color, 0.12);
      for (const s of [-1, 1]) poly([[s * 0.19, 0.64], [s * 0.36, 0.8], [s * 0.17, 0.92]]);
    }
  }

  // Hair from above, in the head's frame (+x is the face). Long hair and a ponytail go under the head
  // (down the back); the rest on top of it. Without a style it is short.
  drawHair(ctx, look, hr, over) {
    const style = look.hairStyle || 'short';
    ctx.fillStyle = look.hair;
    if (!over) {
      if (style === 'long') {
        ctx.beginPath();
        ctx.ellipse(-0.12, 0, 0.13, hr + 0.02, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (style === 'ponytail') {
        ctx.beginPath();
        ctx.ellipse(-0.22, 0, 0.08, 0.05, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c23b2a'; // the hair tie
        ctx.fillRect(-0.16, -0.03, 0.03, 0.06);
      }
      return;
    }
    const back = (r, alpha) => {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(-0.02, 0, r, Math.PI * 0.5, Math.PI * 1.5);
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    switch (style) {
      case 'long': back(hr + 0.012, 1); break;
      case 'shaved': back(hr + 0.002, 0.45); break;
      case 'bun':
        back(hr + 0.004, 1);
        ctx.beginPath();
        ctx.arc(-0.08, 0, 0.07, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.3)';
        ctx.lineWidth = 0.015;
        ctx.stroke();
        break;
      case 'cap':
        ctx.beginPath();
        ctx.arc(-0.01, 0, hr + 0.012, Math.PI * 0.3, Math.PI * 1.7);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = typeof shadeColor === 'function' ? shadeColor(look.hair, -0.35) : look.hair;
        ctx.beginPath(); // the brim, out over the face
        ctx.ellipse(hr * 0.55, 0, 0.11, hr * 0.8, 0, -Math.PI / 2, Math.PI / 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(-0.02, 0, 0.022, 0, Math.PI * 2);
        ctx.fill();
        break;
      default: back(hr + 0.005, 1);
    }
  }

  // From above you see only the front of the face: glasses, a face mask, a beard.
  drawFaceTop(ctx, face, hr, hairColor) {
    const arc = (color, lw, r, a0, a1) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(0, 0, r, a0, a1);
      ctx.stroke();
    };
    const beard = face.beardColor && face.beardColor !== 'hair' ? face.beardColor : hairColor;
    const item = def => (face.extraColor && face.extraColor !== 'auto' ? face.extraColor : def);
    if (face.facialHair === 'beard') arc(beard, 0.045, hr - 0.015, -1.0, 1.0);
    else if (face.facialHair === 'goatee') arc(beard, 0.035, hr - 0.012, -0.35, 0.35);
    if (face.extra === 'mask') {
      arc('#f0f4f4', 0.012, hr - 0.004, -1.65, 1.65); // the ear loops
      arc(item('#bfe0ee'), 0.055, hr - 0.02, -0.95, 0.95);
    } else if (face.extra === 'bandana') {
      arc(item('#9a3a32'), 0.06, hr - 0.02, -1.2, 1.2);
    } else if (face.extra === 'glasses') {
      arc(item('#2a2d31'), 0.02, hr + 0.004, -0.8, 0.8);
    } else if (face.extra === 'sunglasses') {
      arc(item('#141619'), 0.04, hr - 0.006, -0.75, 0.75);
    }
  }

  // Your face from the front: for the editor, the start screen and the pause menu. It blinks.
  drawFace(canvas, look, time) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = (Math.min(w, h) / 2.3) * dpr;
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2 + 0.08 * scale);
    ctx.translate(0, Math.sin(time * 1.6) * 0.012);
    this.paintFace(ctx, look, time, true);
  }

  // You standing, seen from the front, in what you have on (the inventory). Your face is the one
  // from the character editor; the head is drawn by paintFace.
  drawFrontBody(canvas, look, time) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // In head units: the head is about 1.4 tall, the whole of you about 5.
    const scale = Math.min(h / 5.4, w / 2.6) * dpr;
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2 - 1.55 * scale);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const breathe = Math.sin(time * 1.6);
    const skin = look.skin;
    const skinDark = shadeColor(skin, -0.22);
    const top = look.top || { style: 'none', color: look.body, shirt: look.body };
    const legs = look.legs || { style: 'long', color: '#3b5a85' };
    const shirt = top.shirt;
    const jacket = top.style !== 'none' ? top.color : null;
    const outline = 'rgba(0, 0, 0, 0.45)';
    const shape = (pts, color) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.04;
      ctx.stroke();
    };
    const limb = (x0, y0, x1, y1, width, color) => {
      ctx.strokeStyle = outline;
      ctx.lineWidth = width + 0.07;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    const dot = (x, y, r, color) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.035;
      ctx.stroke();
    };

    // Legs and shoes: pants, shorts (skin below), or a skirt over bare legs.
    const hipY = 2.3;
    const ankleY = 3.85;
    for (const s of [-1, 1]) {
      const x = s * 0.27;
      if (legs.style === 'long') limb(x, hipY, x + s * 0.03, ankleY, 0.4, legs.color);
      else {
        limb(x, hipY, x + s * 0.03, ankleY, 0.3, skin);
        if (legs.style === 'shorts') limb(x, hipY, x + s * 0.015, 2.95, 0.42, legs.color);
      }
      ctx.beginPath();
      ctx.ellipse(x + s * 0.07, ankleY + 0.12, 0.25, 0.13, 0, 0, Math.PI * 2);
      ctx.fillStyle = look.shoe;
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.04;
      ctx.stroke();
    }
    if (legs.style === 'skirt') shape([[-0.5, 2.05], [0.5, 2.05], [0.72, 3.05], [-0.72, 3.05]], legs.color);
    else shape([[-0.52, 2.05], [0.52, 2.05], [0.55, 2.42], [-0.55, 2.42]], legs.color); // the waist
    // Leg gear: pads on both knees, or a pouch on the right thigh.
    const gear = look.gear || {};
    if (gear.leg === 'kneepads') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.roundRect(s * 0.285 - 0.2, 2.98, 0.4, 0.3, 0.09);
        ctx.fillStyle = ITEMS.kneepads.color;
        ctx.fill();
        ctx.strokeStyle = outline;
        ctx.lineWidth = 0.035;
        ctx.stroke();
      }
    } else if (gear.leg === 'thighpouch') {
      ctx.fillStyle = '#2a2a2a';
      ctx.fillRect(0.05, 2.5, 0.48, 0.06); // the strap
      ctx.beginPath();
      ctx.roundRect(0.22, 2.45, 0.34, 0.42, 0.06);
      ctx.fillStyle = ITEMS.thighpouch.color;
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.035;
      ctx.stroke();
      ctx.fillStyle = shadeColor(ITEMS.thighpouch.color, -0.2);
      ctx.fillRect(0.22, 2.45, 0.34, 0.12); // the flap
    }

    // Arms hang at the sides and swing a little as you breathe.
    const sway = breathe * 0.025;
    const longSleeve = look.sleeve !== skin;
    for (const s of [-1, 1]) {
      const sx = s * 0.74;
      const hx = s * (0.92 + sway);
      const hy = 2.25;
      limb(sx, 1.05, hx, hy, 0.3, skin);
      if (longSleeve) limb(sx, 1.05, sx + (hx - sx) * 0.92, 1.05 + (hy - 1.05) * 0.92, 0.36, look.sleeve);
      else limb(sx, 1.05, sx + (hx - sx) * 0.35, 1.05 + (hy - 1.05) * 0.35, 0.4, jacket && top.style !== 'vest' ? jacket : shirt);
      dot(hx + s * 0.01, hy + 0.08, 0.16, skin);
    }
    if (gear.watch) {
      // A watch on the left wrist.
      const wx = -(0.74 + (0.92 + sway - 0.74) * 0.88);
      ctx.beginPath();
      ctx.roundRect(wx - 0.13, 2.02, 0.26, 0.11, 0.03);
      ctx.fillStyle = ITEMS[gear.watch].color;
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.03;
      ctx.stroke();
    }

    // The neck, the shirt, and whatever goes over it.
    ctx.fillStyle = skinDark;
    ctx.fillRect(-0.17, 0.4, 0.34, 0.55);
    const torso = [[-0.78, 0.95], [-0.42, 0.82], [0.42, 0.82], [0.78, 0.95], [0.62, 2.12], [-0.62, 2.12]];
    shape(torso, shirt);
    ctx.beginPath(); // the collar
    ctx.arc(0, 0.84, 0.2, 0, Math.PI);
    ctx.fillStyle = shadeColor(shirt, -0.2);
    ctx.fill();
    if (top.style === 'hoodie') {
      shape(torso, jacket);
      ctx.beginPath(); // the hood lying round the neck
      ctx.ellipse(0, 0.86, 0.5, 0.16, 0, 0, Math.PI * 2);
      ctx.fillStyle = shadeColor(jacket, -0.2);
      ctx.fill();
      shape([[-0.34, 1.62], [0.34, 1.62], [0.4, 1.98], [-0.4, 1.98]], shadeColor(jacket, -0.1)); // the pocket
      for (const s of [-1, 1]) {
        ctx.strokeStyle = '#ece6d8';
        ctx.lineWidth = 0.035;
        ctx.beginPath();
        ctx.moveTo(s * 0.12, 0.95);
        ctx.lineTo(s * 0.13, 1.3);
        ctx.stroke();
      }
    } else if (top.style === 'jacket') {
      for (const s of [-1, 1]) shape([[s * 0.06, 0.82], [s * 0.42, 0.82], [s * 0.78, 0.95], [s * 0.62, 2.12], [s * 0.1, 2.12]], jacket);
      for (const s of [-1, 1]) shape([[s * 0.06, 0.84], [s * 0.36, 0.84], [s * 0.14, 1.36]], shadeColor(jacket, -0.25)); // lapels
    } else if (top.style === 'vest') {
      for (const s of [-1, 1]) shape([[s * 0.1, 0.86], [s * 0.36, 0.84], [s * 0.6, 1.0], [s * 0.6, 2.12], [s * 0.12, 2.12]], jacket);
      ctx.fillStyle = 'rgba(232, 238, 240, 0.85)';
      for (const y of [1.55, 1.85]) ctx.fillRect(-0.6, y, 1.2, 0.07);
    }
    if (top.vest) { // a vest you found, over a jacket or shirt
      for (const s of [-1, 1]) shape([[s * 0.1, 0.86], [s * 0.38, 0.84], [s * 0.64, 1.0], [s * 0.64, 2.14], [s * 0.12, 2.14]], top.vest);
      if (top.vestStripes) {
        ctx.fillStyle = 'rgba(232, 238, 240, 0.85)';
        for (const y of [1.55, 1.85]) {
          ctx.fillRect(-0.64, y, 0.52, 0.07);
          ctx.fillRect(0.12, y, 0.52, 0.07);
        }
      }
    }
    // A backpack's straps over the shoulders.
    if (look.pack) {
      for (const s of [-1, 1]) shape([[s * 0.34, 0.84], [s * 0.52, 0.86], [s * 0.46, 1.9], [s * 0.3, 1.9]], look.pack);
    }

    // The head, a little bob as you breathe.
    ctx.translate(0, breathe * 0.015);
    this.paintFace(ctx, look, time, false);
    if (gear.head) this.drawHeadGearFront(ctx, gear.head);
  }

  // Head gear over the face, from the front (face units, as in paintFace).
  drawHeadGearFront(ctx, id) {
    ctx.save();
    ctx.lineJoin = 'round';
    if (id === 'headlamp') {
      ctx.fillStyle = '#2a2a2a';
      ctx.beginPath();
      ctx.roundRect(-0.6, -0.42, 1.2, 0.1, 0.03);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(-0.14, -0.5, 0.28, 0.22, 0.05);
      ctx.fillStyle = '#e0b84a';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.lineWidth = 0.03;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -0.39, 0.07, 0, Math.PI * 2);
      ctx.fillStyle = '#fff6d0';
      ctx.fill();
    } else if (id === 'goggles') {
      ctx.fillStyle = '#2a2a2a';
      ctx.fillRect(-0.62, -0.09, 1.24, 0.08);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * 0.24, -0.05, 0.18, 0.13, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(170, 215, 230, 0.45)';
        ctx.fill();
        ctx.strokeStyle = '#3a3d42';
        ctx.lineWidth = 0.04;
        ctx.stroke();
      }
    } else if (id === 'faceshield') {
      ctx.fillStyle = '#2a2a2a';
      ctx.beginPath();
      ctx.roundRect(-0.6, -0.52, 1.2, 0.1, 0.03);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(-0.56, -0.44, 1.12, 0.98, 0.16);
      ctx.fillStyle = 'rgba(200, 230, 240, 0.25)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 240, 245, 0.8)';
      ctx.lineWidth = 0.03;
      ctx.stroke();
    }
    ctx.restore();
  }

  // The head, face and hair in face units (the head about 1.2 wide), and the shoulders if asked.
  paintFace(ctx, look, time, shoulders) {
    const f = look.face || DEFAULT_LOOK;
    const skin = look.skin;
    const hair = look.hair;
    const skinDark = shadeColor(skin, -0.22);
    const ell = (c, x, y, rx, ry, a0 = 0, a1 = Math.PI * 2) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, a0, a1);
      ctx.fill();
    };
    const stroke = (c, lw, pts, close) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      if (close) ctx.closePath();
      ctx.stroke();
    };

    // The shape of the head: the crown (rx wide, ry tall above the cheek line at y -0.05),
    // then the sides down to the jaw corners (jw, jy) and round to the chin (cy). cr: how square the chin is.
    const S = {
      oval: { rx: 0.6, ry: 0.72, jw: 0.42, jy: 0.45, cy: 0.67, cr: 0.55 },
      round: { rx: 0.66, ry: 0.66, jw: 0.52, jy: 0.38, cy: 0.6, cr: 0.72 },
      square: { rx: 0.62, ry: 0.7, jw: 0.57, jy: 0.47, cy: 0.62, cr: 0.88 },
      long: { rx: 0.54, ry: 0.78, jw: 0.4, jy: 0.56, cy: 0.79, cr: 0.55 },
      heart: { rx: 0.64, ry: 0.7, jw: 0.36, jy: 0.42, cy: 0.71, cr: 0.18 },
    }[f.faceShape] || { rx: 0.6, ry: 0.72, jw: 0.42, jy: 0.45, cy: 0.67, cr: 0.55 };
    // The Shape tab's sliders: -1 to 1 around the face shape picked on the Face tab.
    const v = k => Math.max(-1, Math.min(1, ((f[k] ?? 50) - 50) / 50));
    S.rx += 0.1 * v('headWidth');
    S.jw = Math.max(0.22, S.jw + 0.07 * v('headWidth') + 0.15 * v('jaw'));
    S.ry += 0.1 * v('forehead');
    S.cy += 0.13 * v('chin');
    S.jy += 0.05 * v('chin');
    S.cr = Math.max(0.05, Math.min(0.98, S.cr + 0.45 * v('chinShape')));
    const cheekOut = 0.12 * v('cheeks');
    const es = 1 + 0.3 * v('eyeSize');
    const ex = 0.24 + 0.05 * v('eyeGap');
    const ey = -0.01 - 0.07 * v('eyeHeight');
    const tilt = 0.5 * v('eyeTilt');
    const ns = 1 + 0.35 * v('noseSize');
    const my = 0.33 - 0.06 * v('mouthHeight');
    const mw = 1 + 0.35 * v('mouthWidth');
    const lipK = Math.max(0.45, 1 + 0.75 * v('lips'));
    // Colors from the Details tab.
    const beard = f.beardColor && f.beardColor !== 'hair' ? f.beardColor : hair;
    const itemColor = def => (f.extraColor && f.extraColor !== 'auto' ? f.extraColor : def);
    const y0 = -0.05;
    const headPath = () => {
      ctx.beginPath();
      ctx.moveTo(-S.rx, y0);
      ctx.ellipse(0, y0, S.rx, S.ry, 0, Math.PI, Math.PI * 2);
      ctx.quadraticCurveTo(S.rx + cheekOut, (y0 + S.jy) / 2 + 0.08, S.jw, S.jy);
      ctx.quadraticCurveTo(S.jw * S.cr, S.cy, 0, S.cy);
      ctx.quadraticCurveTo(-S.jw * S.cr, S.cy, -S.jw, S.jy);
      ctx.quadraticCurveTo(-S.rx - cheekOut, (y0 + S.jy) / 2 + 0.08, -S.rx, y0);
      ctx.closePath();
    };
    const crownTop = y0 - S.ry;

    // Hair that hangs behind the head.
    if (look.hairStyle === 'long') {
      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.moveTo(-S.rx - 0.1, -0.1);
      ctx.ellipse(0, -0.12, S.rx + 0.1, S.ry + 0.02, 0, Math.PI, Math.PI * 2);
      ctx.lineTo(S.rx + 0.16, 0.78);
      ctx.quadraticCurveTo(0, 0.9, -S.rx - 0.16, 0.78);
      ctx.closePath();
      ctx.fill();
    } else if (look.hairStyle === 'ponytail') {
      ell(hair, S.rx + 0.06, 0.22, 0.14, 0.34);
    }

    // Shoulders, neck, ears, head.
    if (shoulders) {
      this.drawFrontClothes(ctx, look, false);
      ctx.fillStyle = skinDark;
      ctx.fillRect(-0.18, 0.42, 0.36, 0.36);
      this.drawFrontClothes(ctx, look, true);
    }
    const ear = { small: [0.07, 0.11], big: [0.14, 0.2] }[f.ears] || [0.1, 0.15];
    for (const s of [-1, 1]) {
      ell(skin, s * S.rx, 0.02, ear[0], ear[1]);
      ell(skinDark, s * (S.rx + 0.01), 0.02, ear[0] * 0.5, ear[1] * 0.6);
    }
    ctx.fillStyle = skin;
    headPath();
    ctx.fill();

    // Everything on the skin stays on the face.
    ctx.save();
    headPath();
    ctx.clip();
    ell('rgba(0,0,0,0.07)', 0, S.cy - 0.02, S.jw * 0.9, 0.12); // under the chin, a little shade
    // Hollow cheeks sink in; high cheekbones catch the light and cast a shadow under them.
    const ck = v('cheeks');
    const cb = v('cheekbones');
    // Soft spots of shade or light, fading out at the edges.
    const glow = (x, y, r, rgb, a) => {
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(' + rgb + ', ' + a.toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(' + rgb + ', 0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const s of [-1, 1]) {
      if (ck < 0) glow(s * (S.rx - 0.15), 0.25, 0.19, '60, 30, 15', 0.14 * -ck);
      if (ck > 0) glow(s * (S.rx - 0.22), 0.17, 0.16, '210, 100, 90', 0.12 * ck);
      if (cb > 0) {
        glow(s * (S.rx - 0.1), 0.3, 0.15, '60, 30, 15', 0.1 * cb);
        glow(s * (S.rx - 0.17), 0.09, 0.13, '255, 240, 225', 0.22 * cb);
      }
    }

    // Marks: freckles, a scar, a bruise, dirt, a mole.
    if (f.marks === 'freckles') {
      ctx.fillStyle = shadeColor(skin, -0.35);
      for (const [x, y] of [[-0.34, 0.12], [-0.27, 0.16], [-0.2, 0.11], [-0.31, 0.2], [0.34, 0.12], [0.27, 0.16], [0.2, 0.11], [0.31, 0.2], [-0.05, 0.08], [0.05, 0.09]]) {
        ctx.beginPath();
        ctx.arc(x, y, 0.014, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (f.marks === 'scar') {
      stroke('#c98b7a', 0.03, [[0.14, -0.3], [0.36, 0.16]]);
      for (let i = 1; i <= 3; i++) {
        const k = i / 4;
        const x = 0.14 + 0.22 * k;
        const y = -0.3 + 0.46 * k;
        stroke('#c98b7a', 0.016, [[x - 0.035, y + 0.015], [x + 0.035, y - 0.015]]);
      }
    } else if (f.marks === 'bruise') {
      ell('rgba(96, 60, 120, 0.45)', -0.25, 0.08, 0.13, 0.08);
      ell('rgba(120, 80, 60, 0.25)', -0.25, 0.1, 0.17, 0.1);
    } else if (f.marks === 'dirt') {
      ell('rgba(70, 52, 36, 0.32)', 0.3, 0.2, 0.14, 0.07);
      ell('rgba(70, 52, 36, 0.26)', -0.2, -0.3, 0.12, 0.05);
      ell('rgba(70, 52, 36, 0.22)', -0.1, 0.48, 0.1, 0.05);
    } else if (f.marks === 'mole') {
      ell('#3a2a20', 0.22, 0.3, 0.025, 0.025);
    }

    // Stubble and beard, under the mouth.
    if (f.facialHair === 'stubble' || f.facialHair === 'beard') {
      ctx.globalAlpha = f.facialHair === 'stubble' ? 0.22 : 1;
      const dy = my - 0.33; // the beard's top edge follows the mouth
      ctx.fillStyle = beard;
      ctx.beginPath();
      ctx.moveTo(-0.7, 0.02);
      ctx.quadraticCurveTo(-0.5, 0.3 + dy, -0.28 * mw, 0.27 + dy);
      ctx.quadraticCurveTo(0, 0.22 + dy, 0.28 * mw, 0.27 + dy);
      ctx.quadraticCurveTo(0.5, 0.3 + dy, 0.7, 0.02);
      ctx.lineTo(0.7, 0.9);
      ctx.lineTo(-0.7, 0.9);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (f.facialHair === 'goatee') {
      // A small pointed tuft on the chin, below the lip.
      const gy = my + 0.1;
      const gb = Math.max(gy + 0.08, Math.min(S.cy - 0.02, gy + 0.19));
      ctx.fillStyle = beard;
      ctx.beginPath();
      ctx.moveTo(-0.1, gy);
      ctx.quadraticCurveTo(0, gy - 0.03, 0.1, gy);
      ctx.quadraticCurveTo(0.08, (gy + gb) / 2 + 0.02, 0, gb);
      ctx.quadraticCurveTo(-0.08, (gy + gb) / 2 + 0.02, -0.1, gy);
      ctx.fill();
    }
    ctx.restore();

    // Eyes (with a blink every few seconds), brows, nose.
    const blink = time % 3.7 < 0.13;
    const eye = ({ round: [0.1, 0.09, 0.06], almond: [0.115, 0.06, 0.05], big: [0.125, 0.12, 0.075], narrow: [0.11, 0.04, 0.04] }[f.eyes] || [0.1, 0.09, 0.06]).map(n => n * es);
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * ex, ey);
      ctx.rotate(-s * tilt); // tilted up lifts the outer corners
      if (blink) {
        stroke('#3a2a22', 0.03, [[-eye[0], 0], [eye[0], 0]]);
      } else {
        ell('#f6f3ea', 0, 0, eye[0], eye[1]);
        ell(f.eyeColor, 0, 0.005, eye[2], Math.min(eye[2], eye[1]));
        ell('#141210', 0, 0.005, eye[2] * 0.5, Math.min(eye[2], eye[1]) * 0.5);
        ell('rgba(255,255,255,0.85)', eye[2] * 0.35, -0.02, 0.018, 0.018);
      }
      if (f.eyes === 'tired') {
        // Dark rings under the eyes: no sleep for days.
        ctx.strokeStyle = 'rgba(70, 40, 50, 0.35)';
        ctx.lineWidth = 0.03;
        ctx.beginPath();
        ctx.ellipse(0, 0.01, eye[0] * 0.95, eye[1] + 0.03, 0, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      }
      ctx.restore();
    }
    const browY = ey - eye[1] - 0.07 - 0.06 * v('browHeight');
    const brow = f.browColor && f.browColor !== 'hair' ? f.browColor : hair;
    for (const s of [-1, 1]) {
      const x = s * ex;
      if (f.brows === 'arched') {
        ctx.strokeStyle = brow;
        ctx.lineWidth = 0.035;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - 0.12, browY + 0.02);
        ctx.quadraticCurveTo(x, browY - 0.07, x + 0.12, browY + 0.02);
        ctx.stroke();
      } else if (f.brows === 'furrowed') {
        // Low at the middle: angry, or just very tired of all this.
        stroke(brow, 0.05, [[x + s * 0.12, browY - 0.03], [x - s * 0.1, browY + 0.04]]);
      } else if (f.brows === 'worried') {
        stroke(brow, 0.04, [[x + s * 0.12, browY + 0.03], [x - s * 0.1, browY - 0.04]]);
      } else {
        stroke(brow, f.brows === 'thick' ? 0.065 : 0.03, [[x - 0.12, browY], [x + 0.12, browY]]);
      }
    }
    ctx.save(); // the nose grows or shrinks from its middle
    ctx.translate(0, 0.1);
    ctx.scale(ns, ns);
    ctx.translate(0, -0.1);
    switch (f.nose) {
      case 'small':
        stroke(skinDark, 0.028, [[0.02, 0.09], [0.04, 0.14], [-0.02, 0.15]]);
        break;
      case 'wide':
        stroke(skinDark, 0.028, [[0.0, 0.02], [0.02, 0.12]]);
        ell(skinDark, -0.065, 0.16, 0.035, 0.022);
        ell(skinDark, 0.065, 0.16, 0.035, 0.022);
        stroke(skinDark, 0.025, [[-0.11, 0.14], [-0.06, 0.19], [0.06, 0.19], [0.11, 0.14]]);
        break;
      case 'long':
        stroke(skinDark, 0.03, [[0.01, -0.03], [0.06, 0.2], [-0.04, 0.22]]);
        break;
      case 'crooked':
        stroke(skinDark, 0.03, [[-0.01, 0.0], [0.05, 0.07], [0.02, 0.15], [-0.05, 0.16]]);
        break;
      default:
        stroke(skinDark, 0.03, [[0.01, 0.04], [0.05, 0.15], [-0.03, 0.17]]);
    }
    ctx.restore();

    // The mouth: nobody is smiling now.
    const lip = '#7a3b30';
    ctx.save(); // wider or narrower around its middle
    ctx.translate(0, my);
    ctx.scale(mw, 1);
    ctx.translate(0, -my);
    switch (f.mouth) {
      case 'frown':
        ctx.strokeStyle = lip;
        ctx.lineWidth = 0.035 * lipK;
        ctx.beginPath();
        ctx.arc(0, my + 0.12, 0.14, Math.PI * 1.25, Math.PI * 1.75);
        ctx.stroke();
        break;
      case 'clenched':
        // Gritted teeth.
        ctx.fillStyle = '#efe9dc';
        ctx.beginPath();
        ctx.roundRect(-0.13, my - 0.04, 0.26, 0.08, 0.03);
        ctx.fill();
        ctx.strokeStyle = lip;
        ctx.lineWidth = 0.025 * lipK;
        ctx.stroke();
        for (const x of [-0.065, 0, 0.065]) stroke('rgba(90, 60, 50, 0.6)', 0.012, [[x, my - 0.035], [x, my + 0.035]]);
        stroke('rgba(90, 60, 50, 0.6)', 0.012, [[-0.12, my], [0.12, my]]);
        break;
      case 'worried':
        ctx.strokeStyle = lip;
        ctx.lineWidth = 0.032 * lipK;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-0.12, my + 0.01);
        ctx.quadraticCurveTo(-0.06, my - 0.04, 0, my + 0.01);
        ctx.quadraticCurveTo(0.06, my + 0.05, 0.12, my);
        ctx.stroke();
        break;
      case 'open':
        // Out of breath.
        ell('#3a1a16', 0, my + 0.01, 0.075, 0.06);
        ctx.strokeStyle = lip;
        ctx.lineWidth = 0.025 * lipK;
        ctx.beginPath();
        ctx.ellipse(0, my + 0.01, 0.075, 0.06, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      case 'bitten':
        // Biting the lip.
        stroke(lip, 0.035 * lipK, [[-0.12, my], [0.12, my]]);
        ctx.fillStyle = '#efe9dc';
        ctx.fillRect(-0.05, my - 0.005, 0.1, 0.03);
        break;
      default:
        stroke(lip, 0.035 * lipK, [[-0.12, my], [0.12, my]]);
    }
    const lv = v('lips');
    if (lv > 0.2 && f.mouth !== 'open' && f.mouth !== 'clenched') ell('rgba(122, 59, 48, ' + (0.4 * lv).toFixed(3) + ')', 0, my + 0.03, 0.08, 0.022 * lv + 0.008);
    ctx.restore();
    // The mustache, in its own color.
    const stache = f.mustacheColor && f.mustacheColor !== 'hair' ? f.mustacheColor : hair;
    if (f.mustache === 'thin') {
      ell(stache, -0.075 * mw, my - 0.062, 0.085 * mw, 0.018);
      ell(stache, 0.075 * mw, my - 0.062, 0.085 * mw, 0.018);
    } else if (f.mustache === 'full' || f.mustache === 'handlebar') {
      ell(stache, -0.08 * mw, my - 0.075, 0.1 * mw, 0.035);
      ell(stache, 0.08 * mw, my - 0.075, 0.1 * mw, 0.035);
      if (f.mustache === 'handlebar') {
        // The ends curl up.
        ctx.strokeStyle = stache;
        ctx.lineWidth = 0.032;
        ctx.lineCap = 'round';
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(s * 0.16 * mw, my - 0.07);
          ctx.quadraticCurveTo(s * 0.26 * mw, my - 0.055, s * 0.25 * mw, my - 0.14);
          ctx.stroke();
        }
      }
    }

    // Hair on top, sized to the head.
    const hx = S.rx + 0.03;
    const hy = S.ry - 0.02;
    const top = (fringe, alpha) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.moveTo(-hx, -0.1);
      ctx.ellipse(0, -0.12, hx, hy, 0, Math.PI, Math.PI * 2);
      if (fringe) {
        const k = hx / 0.63;
        ctx.lineTo(0.5 * k, -0.3);
        ctx.lineTo(0.28 * k, -0.42);
        ctx.lineTo(0.05 * k, -0.36);
        ctx.lineTo(-0.2 * k, -0.44);
        ctx.lineTo(-0.46 * k, -0.32);
      } else {
        ctx.quadraticCurveTo(0, -0.62, -hx, -0.1);
      }
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    switch (look.hairStyle) {
      case 'long':
        top(true, 1);
        ctx.fillRect(-hx - 0.05, -0.15, 0.13, 0.75);
        ctx.fillRect(hx - 0.08, -0.15, 0.13, 0.75);
        break;
      case 'ponytail':
        top(false, 1);
        ell('#c23b2a', S.rx, -0.1, 0.05, 0.07);
        break;
      case 'bun':
        top(false, 1);
        ell(hair, 0, crownTop - 0.09, 0.22, 0.19);
        break;
      case 'cap':
        ell(hair, 0, -0.22, hx + 0.03, hy - 0.08, Math.PI, Math.PI * 2);
        ell(shadeColor(hair, -0.3), 0, -0.24, hx + 0.09, 0.1);
        ell(shadeColor(hair, 0.2), 0, -0.22 - (hy - 0.08) + 0.04, 0.12, 0.08);
        break;
      case 'shaved': top(false, 0.35); break;
      default: top(true, 1);
    }

    // Glasses, sunglasses, a face mask, a bandana or a plaster, in the color picked on Details.
    if (f.extra === 'glasses') {
      const c = itemColor('#2a2d31');
      const r = 0.15 * (0.85 + 0.15 * es);
      ctx.strokeStyle = c;
      ctx.lineWidth = 0.035;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * ex, ey, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      stroke(c, 0.035, [[-ex + r, ey - 0.01], [ex - r, ey - 0.01]]);
      stroke(c, 0.03, [[-ex - r, ey - 0.02], [-S.rx + 0.04, 0]]);
      stroke(c, 0.03, [[ex + r, ey - 0.02], [S.rx - 0.04, 0]]);
    } else if (f.extra === 'sunglasses') {
      const c = itemColor('#141619');
      const lens = c === '#141619' ? c : shadeColor(c, -0.45);
      const hw = 0.17 * (0.85 + 0.15 * es);
      for (const s of [-1, 1]) {
        ctx.fillStyle = lens;
        ctx.strokeStyle = c;
        ctx.lineWidth = 0.025;
        ctx.beginPath();
        ctx.roundRect(s * ex - hw, ey - 0.11, hw * 2, 0.2, 0.07);
        ctx.fill();
        ctx.stroke();
        ell('rgba(255,255,255,0.18)', s * ex - 0.06, ey - 0.06, 0.05, 0.025);
      }
      stroke(c, 0.04, [[-ex + hw, ey - 0.05], [ex - hw, ey - 0.05]]);
      stroke(c, 0.03, [[-ex - hw, ey - 0.04], [-S.rx + 0.03, -0.01]]);
      stroke(c, 0.03, [[ex + hw, ey - 0.04], [S.rx - 0.03, -0.01]]);
    } else if (f.extra === 'mask') {
      const c = itemColor('#bfe0ee');
      const top = Math.max(0.06, ey + 0.07);
      stroke('#e8eef0', 0.02, [[-0.44, top + 0.06], [-S.rx, -0.02]]);
      stroke('#e8eef0', 0.02, [[0.44, top + 0.06], [S.rx, -0.02]]);
      ctx.save();
      headPath();
      ctx.clip();
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.roundRect(-0.48, top, 0.96, 0.6, 0.14);
      ctx.fill();
      for (const y of [0.12, 0.23, 0.34]) stroke('rgba(0, 0, 0, 0.16)', 0.015, [[-0.38, top + y], [0.38, top + y]]);
      ctx.restore();
    } else if (f.extra === 'plaster') {
      const c = itemColor('#e8c9a0');
      ctx.save();
      ctx.translate(0.36, 0.2);
      ctx.rotate(-0.5);
      ctx.fillStyle = c;
      ctx.fillRect(-0.12, -0.04, 0.24, 0.08);
      ctx.fillStyle = shadeColor(c, -0.12);
      ctx.fillRect(-0.04, -0.04, 0.08, 0.08);
      ctx.restore();
    } else if (f.extra === 'bandana') {
      // A bandana over the nose and mouth.
      const c = itemColor('#9a3a32');
      const top = Math.max(0.08, ey + 0.09);
      ctx.save();
      headPath();
      ctx.clip();
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(-0.8, top);
      ctx.lineTo(0.8, top);
      ctx.lineTo(0.8, 0.95);
      ctx.lineTo(-0.8, 0.95);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 240, 220, 0.5)';
      for (const [x, y] of [[-0.3, 0.12], [0, 0.22], [0.3, 0.12], [-0.15, 0.37], [0.15, 0.37]]) {
        ctx.beginPath();
        ctx.arc(x, top + y, 0.025, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Your character on its own, walking on the spot and slowly turning (the start screen and the editor).
  drawPortrait(canvas, look, time) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = (Math.min(w, h) / 1.15) * dpr;
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
    const stride = 0.85;
    const phase = time * ((Math.PI * 2) / 1.2);
    const legPhase = side => phase + (side > 0 ? 0 : Math.PI);
    const hands = [-1, 1].map(side => ({ x: 0.05 - Math.sin(legPhase(side)) * 0.13 * stride, y: side * 0.25 }));
    this.drawFigure(ctx, 0, 0, {
      angle: -Math.PI / 2 + time * 0.55, sway: Math.sin(phase) * 0.05 * stride, phase, stride,
      lean: 0, crouch: 0, breathe: 0, hands, item: null, head: { x: 0, turn: Math.sin(time * 0.9) * 0.25 },
    }, look);
  }

  // Something held in the right hand: a weapon, or the hammer while boarding up.
  drawHeld(ctx, hand, item) {
    ctx.save();
    ctx.translate(hand.x, hand.y);
    ctx.rotate(item.angle);
    ctx.lineCap = 'round';
    if (item.id === 'hammer') {
      ctx.strokeStyle = '#8a6a44';
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0.3, 0);
      ctx.stroke();
      ctx.fillStyle = '#9aa3ab';
      ctx.fillRect(0.26, -0.08, 0.08, 0.16);
    } else if (item.id === 'pistol') {
      ctx.fillStyle = '#2b2d31';
      ctx.fillRect(-0.03, -0.04, 0.27, 0.08);
      ctx.fillStyle = '#4a4e55';
      ctx.fillRect(0.02, -0.03, 0.2, 0.025);
    } else if (item.id === 'shotgun') {
      ctx.fillStyle = '#6b4a2e'; // stock
      ctx.beginPath();
      ctx.moveTo(-0.22, -0.055);
      ctx.lineTo(0.04, -0.04);
      ctx.lineTo(0.04, 0.04);
      ctx.lineTo(-0.22, 0.055);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2f3134';
      ctx.fillRect(0.04, -0.045, 0.2, 0.09); // receiver
      ctx.fillStyle = '#3d4146';
      ctx.fillRect(0.24, -0.03, 0.44, 0.06); // barrel
      ctx.fillStyle = '#7a5534';
      ctx.fillRect(0.26 - (item.pump || 0) * 0.14, -0.048, 0.14, 0.096); // the pump
    } else if (item.id === 'knife') {
      ctx.fillStyle = '#2b2622';
      ctx.fillRect(-0.04, -0.025, 0.13, 0.05); // handle
      ctx.fillStyle = ITEMS.knife.color;
      ctx.beginPath();
      ctx.moveTo(0.09, -0.028);
      ctx.lineTo(0.3, -0.01);
      ctx.lineTo(0.09, 0.028);
      ctx.closePath();
      ctx.fill();
    } else if (item.id === 'axe') {
      ctx.strokeStyle = '#6b4a2e';
      ctx.lineWidth = 0.055;
      ctx.beginPath();
      ctx.moveTo(-0.05, 0);
      ctx.lineTo(0.52, 0);
      ctx.stroke();
      ctx.fillStyle = ITEMS.axe.color;
      ctx.beginPath(); // the blade on one side, the pick on the other
      ctx.moveTo(0.4, -0.02);
      ctx.lineTo(0.38, -0.17);
      ctx.quadraticCurveTo(0.5, -0.19, 0.56, -0.15);
      ctx.lineTo(0.54, -0.02);
      ctx.lineTo(0.54, 0.04);
      ctx.lineTo(0.47, 0.13);
      ctx.lineTo(0.42, 0.04);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#c9cfd6';
      ctx.fillRect(0.38, -0.19, 0.18, 0.035);
    } else if (item.id === 'machete') {
      ctx.strokeStyle = '#4a3a2a';
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(-0.04, 0);
      ctx.lineTo(0.1, 0);
      ctx.stroke();
      ctx.fillStyle = ITEMS.machete.color;
      ctx.beginPath();
      ctx.moveTo(0.1, -0.035);
      ctx.lineTo(0.5, -0.05);
      ctx.quadraticCurveTo(0.58, 0, 0.5, 0.04);
      ctx.lineTo(0.1, 0.035);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.strokeStyle = ITEMS[item.id] ? ITEMS[item.id].color : '#9aa3ab';
      ctx.lineWidth = 0.065;
      ctx.beginPath();
      ctx.moveTo(-0.05, 0);
      ctx.lineTo(0.5, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Someone going down: tips over along fallAngle, then lies still in a spreading pool.
  drawFallen(ctx, x, y, fallAngle, k, look, bleed) {
    const e = k < 1 ? 1 - Math.pow(1 - k, 3) : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(fallAngle);
    if (bleed > 0) {
      ctx.fillStyle = 'rgba(70, 14, 12, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0.12, 0.04, 0.44 * bleed, 0.32 * bleed, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const lerp = (a, b) => a + (b - a) * e;
    // Arms flop out to the sides.
    ctx.strokeStyle = look.sleeve;
    ctx.lineWidth = 0.1;
    ctx.lineCap = 'round';
    ctx.fillStyle = look.skin;
    for (const s of [-1, 1]) {
      const hx = lerp(0.3, 0.2 + s * 0.06);
      const hy = s * lerp(0.15, 0.34);
      ctx.beginPath();
      ctx.moveTo(lerp(0, 0.18), s * 0.16);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hx, hy, 0.06, 0, Math.PI * 2);
      ctx.fill();
    }
    // Legs, once down.
    if (e > 0.5) {
      ctx.fillStyle = look.shoe;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(lerp(0, -0.36), s * 0.09, 0.08, 0.05, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = look.body;
    ctx.beginPath();
    ctx.ellipse(lerp(0, 0.02), 0, lerp(0.17, 0.36), lerp(0.29, 0.2), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = look.outline;
    ctx.lineWidth = 0.035;
    ctx.stroke();
    ctx.fillStyle = look.skin;
    ctx.beginPath();
    ctx.arc(lerp(0.03, 0.38), 0, lerp(0.15, 0.13), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.hair;
    ctx.beginPath();
    ctx.arc(lerp(0.01, 0.4), 0, lerp(0.155, 0.135), -Math.PI * 0.5, Math.PI * 0.5);
    ctx.fill();
    ctx.restore();
  }

  zombieLook(z, a) {
    const tone = z.tone;
    const body = z.uniform === 'police' ? '#2b3a5c' : z.uniform ? '#4d5a3a' : tone < 0.33 ? '#55624b' : tone < 0.66 ? '#5d5548' : '#4b5560';
    return {
      body, outline: '#22291e', skin: '#8b9a79', sleeve: body, shoe: '#2c2a24',
      hair: tone < 0.5 ? '#2a2a22' : '#4a4034',
      eyes: '#eef3e6', // the same whether or not it has seen you
      glow: null,
    };
  }

  drawCorpses(ctx, view, canSee) {
    for (const z of this.game.zombies) {
      if (!z.dead) continue;
      if (z.x < view.x0 || z.x > view.x1 || z.y < view.y0 || z.y > view.y1) continue;
      if (!canSee(z.x, z.y)) continue;
      const a = this.animState(z);
      const FALL = 0.34;
      const k = Math.min(1, z.deadT / FALL);
      const e = 1 - Math.pow(1 - k, 3);
      const decay = Math.exp(-this.dt * 11);
      a.slideX = (a.slideX || 0) * decay;
      a.slideY = (a.slideY || 0) * decay;
      const throwBack = 0.32 * e;
      const bx = z.x + (a.slideX || 0) + Math.cos(z.fallAngle) * throwBack;
      const by = z.y + (a.slideY || 0) + Math.sin(z.fallAngle) * throwBack;
      if (k >= 1 && !a.landed) {
        a.landed = true;
        if (z.deadT < 1) {
          const fx = bx + Math.cos(z.fallAngle) * 0.3;
          const fy = by + Math.sin(z.fallAngle) * 0.3;
          this.puff(fx, fy, 0.28, 0.7);
          this.puff(fx - Math.sin(z.fallAngle) * 0.25, fy + Math.cos(z.fallAngle) * 0.25, 0.16, 0.5);
          this.puff(fx + Math.sin(z.fallAngle) * 0.25, fy - Math.cos(z.fallAngle) * 0.25, 0.16, 0.5);
        }
      }
      const bump = z.deadT > FALL && z.deadT < FALL + 0.16 ? Math.sin(((z.deadT - FALL) / 0.16) * Math.PI) : 0;
      ctx.save();
      ctx.globalAlpha = clamp(1 - (z.deadT - 60) / 30, 0, 1);
      ctx.translate(bx, by);
      ctx.scale(1 + 0.08 * bump, 1 + 0.08 * bump);
      this.drawFallen(ctx, 0, 0, z.fallAngle, k, this.zombieLook(z, a), Math.min(1, z.deadT / 2.5));
      ctx.restore();
    }
  }

  drawPlayer(ctx, s, time) {
    const g = this.game;
    const p = g.player;
    if (p.vehicle && !p.dead) return; // behind the wheel, out of sight
    const look = g.outfitColors(); // your character, in any clothes you found
    const a = this.animState(p);
    if (p.dead) {
      if (a.deadAt < 0) a.deadAt = time;
      const k = Math.min(1, (time - a.deadAt) / 0.5);
      if (k >= 1 && !a.landed) {
        a.landed = true;
        this.puff(p.x, p.y, 0.22, 0.6);
      }
      this.drawFallen(ctx, p.x, p.y, a.body + Math.PI, k, look, Math.min(1, (time - a.deadAt) / 3) * 0.8);
      return;
    }
    a.deadAt = -1;
    a.landed = false;
    const cycle = (Math.PI * 2) / (p.mode === 'run' ? 2 : p.mode === 'sneak' ? 0.9 : 1.5);
    this.stepAnim(p, cycle);
    const full = PLAYER_CFG.speed[p.mode] || 3.3;
    const target = clamp(a.speed / full, 0, 1.2) * (p.mode === 'run' ? 1.3 : p.mode === 'sneak' ? 0.75 : 1);
    a.stride += (target - a.stride) * Math.min(1, this.dt * 12);

    // Dust from running feet.
    const stepNo = Math.floor(a.phase / Math.PI);
    if (stepNo !== a.step) {
      a.step = stepNo;
      if (p.mode === 'run' && a.speed > 3) {
        const side = stepNo % 2 ? 1 : -1;
        const c = Math.cos(a.body);
        const sn = Math.sin(a.body);
        this.puff(p.x - c * 0.1 - sn * side * 0.1, p.y - sn * 0.1 + c * side * 0.1);
      }
    }

    const run = p.mode === 'run' ? 1 : 0;
    const sneak = p.mode === 'sneak' ? 1 : 0;
    const legPhase = side => a.phase + (side > 0 ? 0 : Math.PI);
    const swingAmp = (0.13 + run * 0.07) * a.stride;
    let hands = [-1, 1].map(side => ({
      x: 0.05 + sneak * 0.12 - Math.sin(legPhase(side)) * swingAmp,
      y: side * (0.25 - run * 0.04 - sneak * 0.06),
    }));
    let lean = run * 0.06 * Math.min(1, a.stride) + sneak * 0.02;
    let sway = Math.sin(a.phase) * 0.05 * a.stride;
    const breathe = a.speed < 0.3 ? Math.sin(time * 2.2) * 0.012 : 0;
    const weapon = p.meleeInHand();
    let item = weapon ? { id: weapon, angle: 0.55 - Math.sin(legPhase(1)) * 0.2 * a.stride } : null;
    let extra = null;
    let headX = 0;

    const gun = p.gunInHand();
    if (gun) {
      const kick = p.recoilT / 0.16;
      sway *= 0.4;
      lean = 0.02 - kick * 0.05;
      if (gun === 'pistol') {
        hands = [{ x: 0.36 - kick * 0.1, y: -0.035 }, { x: 0.4 - kick * 0.1, y: 0.04 }];
        item = { id: 'pistol', angle: -0.05 };
      } else {
        // After each shot, rack the pump back and forward.
        let pump = 0;
        if (p.fireCd > 0) {
          const c = 1 - p.fireCd / ITEMS.shotgun.rate;
          if (c > 0.25 && c < 0.65) pump = Math.sin(((c - 0.25) / 0.4) * Math.PI);
        }
        hands = [{ x: 0.46 - kick * 0.08 - pump * 0.14, y: 0.035 }, { x: 0.14 - kick * 0.1, y: 0.07 }];
        item = { id: 'shotgun', angle: -0.08, pump };
      }
      const r = p.reload;
      if (r) {
        const k = r.t / r.dur;
        if (gun === 'pistol') {
          // Out with the empty magazine, a full one from the belt, slap it in.
          const f = k < 0.5 ? k / 0.5 : (1 - k) / 0.5;
          hands = [{ x: 0.28 - f * 0.22, y: -0.08 - f * 0.16 }, { x: 0.3, y: 0.06 }];
          item = { id: 'pistol', angle: 0.7 };
        } else {
          // One shell at a time, from the pocket into the gun.
          const f = Math.sin(k * Math.PI);
          hands = [{ x: 0.22 - f * 0.18, y: -0.05 - f * 0.17 }, { x: 0.14, y: 0.07 }];
          item = { id: 'shotgun', angle: 0.35 };
        }
      }
    }

    const act = p.action;
    if (act && act.type === 'search') {
      // Rummaging with both hands.
      const t = act.t;
      hands = [-1, 1].map(side => ({ x: 0.3 + Math.sin(t * 13 + (side > 0 ? 0 : 2)) * 0.06, y: side * 0.11 + Math.cos(t * 9 + side) * 0.03 }));
      lean = 0.05;
      headX = 0.02 + Math.sin(t * 6) * 0.01;
      item = null;
    } else if (act) {
      // Boarding up: hold the plank, swing the hammer on every knock.
      const hk = 1 - clamp(act.tick / 0.6, 0, 1);
      const raise = Math.sin(Math.min(1, hk / 0.85) * Math.PI);
      hands = [{ x: 0.34, y: -0.12 }, { x: 0.3 - raise * 0.17, y: 0.13 }];
      item = { id: 'hammer', angle: -0.25 - raise * 1.0 };
      extra = c => {
        c.fillStyle = ITEMS.plywood ? ITEMS.plywood.color : '#c99a62';
        c.fillRect(0.38, -0.34, 0.07, 0.62);
      };
      lean = 0.04;
    }

    // A swing or shove (the silent kill has its own, below).
    if (p.attackCd > 0 && !(p.takedownT > 0)) {
      const k = 1 - p.attackCd / 0.45;
      if (weapon) {
        const sk = Math.min(1, k / 0.4);
        const eased = 1 - Math.pow(1 - sk, 3);
        const back = k > 0.4 ? (k - 0.4) / 0.6 : 0;
        const th = (1.25 - eased * 2.35) * (1 - back) + 0.9 * back;
        hands[1] = { x: Math.cos(th) * 0.38, y: 0.08 + Math.sin(th) * 0.3 };
        item = { id: weapon, angle: th - 0.15 };
        sway += (0.25 - eased * 0.5) * (1 - back);
      } else {
        const push = Math.sin(Math.PI * Math.min(1, k / 0.55));
        hands = [-1, 1].map(side => ({ x: 0.16 + push * 0.3, y: side * (0.17 - push * 0.03) }));
        lean += push * 0.07;
      }
    }

    // V: a bash. Each has a wind-up, the blow, and the way back.
    if (p.bashT > 0) {
      // Three poses, blended: at rest, wound up (to 30%), the blow (55%), then back to rest.
      const k = 1 - p.bashT / BASH.time;
      const ease = t => t * t * (3 - 2 * t);
      const [from, to, t] = k < 0.3 ? [0, 1, ease(k / 0.3)] : k < 0.55 ? [1, 2, ease((k - 0.3) / 0.25)] : [2, 0, ease((k - 0.55) / 0.45)];
      const pose = keys => keys[from] + (keys[to] - keys[from]) * t;
      const blow = from === 2 ? 1 - t : to === 2 ? t : 0; // how much of the blow is in it
      if (p.bashKind === 'butt') {
        // Turn the gun round, then drive the stock forward with both hands on it.
        const gx = pose([0.14, 0.02, 0.44]);
        const gy = pose([0.07, 0.16, 0]);
        const ga = pose([-0.08, 2.6, 2.95]);
        hands = [{ x: gx + Math.cos(ga) * 0.34, y: gy + Math.sin(ga) * 0.34 }, { x: gx, y: gy }];
        item = { id: gun, angle: ga };
        lean += blow * 0.12;
        sway += pose([0, 0.25, -0.25]);
      } else if (p.bashKind === 'whip') {
        // A short chop with the pistol, the other hand up to guard.
        const th = pose([-0.05, 1.3, -1.0]);
        hands = [{ x: 0.14, y: -0.2 }, { x: 0.2 + Math.cos(th) * 0.18, y: 0.06 + Math.sin(th) * 0.22 }];
        item = { id: 'pistol', angle: th - 0.5 };
        lean += blow * 0.08;
        sway += pose([0, 0.2, -0.25]);
      } else {
        // Both hands into them, a blade or club still in one.
        const push = pose([0, 0.15, 1]);
        hands = [-1, 1].map(side => ({ x: 0.12 + push * 0.36, y: side * (0.18 - push * 0.04) }));
        item = weapon ? { id: weapon, angle: 0.95 } : null;
        lean += push * 0.1;
      }
    }

    // The silent kill: a hand over its mouth, then one stab.
    if (p.takedownT > 0) {
      const k = 1 - p.takedownT / TAKEDOWN.time;
      const reach = Math.min(1, k / 0.3);
      const stab = k < 0.35 ? 0 : k < 0.55 ? (k - 0.35) / 0.2 : 1 - Math.max(0, (k - 0.75) / 0.25);
      const out = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      hands = [
        { x: 0.12 + reach * 0.34 * out, y: -0.18 + reach * 0.15 * out },
        { x: 0.12 + stab * 0.3, y: 0.22 - stab * 0.16 },
      ];
      item = { id: weapon || 'knife', angle: 0.45 - stab * 0.6 };
      lean += 0.12 * out;
    }

    // A throw: wind back, then fling.
    if (p.throwT > 0) {
      const k = 1 - p.throwT / 0.35;
      let hx;
      let hy;
      if (k < 0.35) {
        const w = k / 0.35;
        hx = 0.05 - w * 0.3;
        hy = 0.25 + w * 0.05;
        sway += w * 0.3;
      } else {
        const f = Math.min(1, (k - 0.35) / 0.3);
        hx = -0.25 + f * 0.7;
        hy = 0.3 - f * 0.22;
        sway += 0.3 - f * 0.55;
      }
      hands[1] = { x: hx, y: hy };
      item = null;
    }

    // Grabbed: struggling.
    let shake = null;
    if (g.zombies.some(z => z.grabbing)) {
      shake = { x: Math.sin(time * 41) * 0.03, y: Math.cos(time * 37) * 0.03 };
      sway += Math.sin(time * 23) * 0.12;
    }
    const flash = p.hurtCd > 0.8 ? (p.hurtCd - 0.8) / 0.3 : 0;

    this.drawFigure(ctx, p.x, p.y, {
      angle: a.body, sway, phase: a.phase, stride: a.stride, lean, crouch: sneak, breathe,
      hands, item, extra, head: { x: headX, turn: angleDiff(p.angle, a.body) * 0.5 }, shake, flash,
    }, look);

    if (p.mode === 'sneak') {
      ctx.strokeStyle = 'rgba(127, 192, 238, 0.55)';
      ctx.lineWidth = 1.5 / s;
      ctx.setLineDash([3 / s, 4 / s]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (act) {
      ctx.strokeStyle = '#f0c46a';
      ctx.lineWidth = 3 / s;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.52, -Math.PI / 2, -Math.PI / 2 + (act.t / act.dur) * Math.PI * 2);
      ctx.stroke();
    }
    if (p.reload) {
      ctx.strokeStyle = '#7fc0ee';
      ctx.lineWidth = 3 / s;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.52, -Math.PI / 2, -Math.PI / 2 + (p.reload.t / p.reload.dur) * Math.PI * 2);
      ctx.stroke();
    }
  }

  // ================================================================ gunfire

  // New shots this frame: shake the view, throw out a spent case, sparks or blood where it hit.
  processShots() {
    const g = this.game;
    for (const sh of g.shots) {
      if (sh.seen) continue;
      sh.seen = true;
      const c = Math.cos(sh.angle);
      const s = Math.sin(sh.angle);
      if (sh.first) {
        const big = sh.gun === 'shotgun';
        this.shakeT = this.shakeDur = big ? 0.18 : 0.1;
        this.shakeAmp = big ? 0.14 : 0.07;
        const p = g.player;
        const v = 2 + Math.random();
        this.bits.push({
          kind: 'casing', x: p.x + c * 0.3 - s * 0.1, y: p.y + s * 0.3 + c * 0.1,
          vx: -s * v - c * 0.6, vy: c * v - s * 0.6, rot: Math.random() * 6, spin: 18 + Math.random() * 10,
          z: 0.3, vz: 1.3 + Math.random() * 0.8, // out of the gun, up, then down to bounce
          t: 0, life: 12, color: big ? '#b8402f' : '#d4b04a', base: big ? '#c9a646' : '#a8842e', len: big ? 0.11 : 0.07,
        });
        // Each flash a little different; smoke drifting off the muzzle; sparks thrown forward.
        sh.fxRot = (Math.random() - 0.5) * 0.7;
        sh.fxScale = 0.85 + Math.random() * 0.4;
        this.puff(sh.x0 + c * 0.3, sh.y0 + s * 0.3, big ? 0.2 : 0.12, big ? 0.9 : 0.6);
        for (let i = 0; i < (big ? 5 : 3); i++) {
          const a = sh.angle + (Math.random() - 0.5) * (big ? 0.8 : 0.5);
          const sv = 6 + Math.random() * 5;
          this.bits.push({ kind: 'spark', x: sh.x0, y: sh.y0, vx: Math.cos(a) * sv, vy: Math.sin(a) * sv, t: 0, life: 0.07 + Math.random() * 0.08 });
        }
      }
      if (sh.what === 'wall') {
        for (let i = 0; i < 4; i++) {
          const a = sh.angle + Math.PI + (Math.random() - 0.5) * 1.6;
          const v = 2 + Math.random() * 3;
          this.bits.push({ kind: 'spark', x: sh.x1, y: sh.y1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.18 + Math.random() * 0.12 });
        }
        this.puff(sh.x1 - c * 0.05, sh.y1 - s * 0.05, 0.08, 0.35);
      } else if (sh.what === 'zombie') {
        for (let i = 0; i < 5; i++) {
          const a = sh.angle + (Math.random() - 0.5) * 0.9;
          const v = 1.5 + Math.random() * 2.5;
          this.bits.push({ kind: 'blood', x: sh.x1, y: sh.y1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.3 + Math.random() * 0.2, r: 0.03 + Math.random() * 0.03 });
        }
      }
    }
  }

  drawBits(ctx) {
    const dt = this.dt;
    for (const b of this.bits) {
      b.t += dt;
      const flying = b.kind === 'casing' && b.z > 0;
      const fr = Math.exp(-dt * (flying ? 1.2 : b.kind === 'casing' ? 6 : 8));
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vx *= fr;
      b.vy *= fr;
      if (b.kind === 'casing') {
        b.rot += b.spin * dt;
        b.spin *= fr;
        if (b.z > 0 || b.vz > 0) {
          b.vz -= 9.8 * dt;
          b.z += b.vz * dt;
          if (b.z <= 0) {
            // Hits the ground: a smaller bounce each time, then it rolls to a stop.
            b.z = 0;
            if (b.vz < -0.6) {
              b.vz = -b.vz * 0.38;
              b.vx *= 0.55;
              b.vy *= 0.55;
              b.spin = -b.spin * 0.7;
            } else b.vz = 0;
          }
        }
      }
      if (b.kind === 'blood' && b.t >= b.life) this.stains.push({ x: b.x, y: b.y, r: b.r * 2.2, t: 0 });
    }
    this.bits = this.bits.filter(b => b.t < b.life);
    if (this.bits.length > 200) this.bits.splice(0, this.bits.length - 200);
    for (const st of this.stains) st.t += dt;
    this.stains = this.stains.filter(st => st.t < 40);
    if (this.stains.length > 90) this.stains.splice(0, this.stains.length - 90);

    for (const st of this.stains) {
      ctx.fillStyle = `rgba(90, 16, 12, ${0.6 * Math.min(1, (40 - st.t) / 8)})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const b of this.bits) {
      if (b.kind === 'casing') {
        const h = b.z || 0;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (b.life - b.t) / 2);
        if (h > 0.01) {
          // its shadow on the ground while it is in the air
          ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
          ctx.beginPath();
          ctx.ellipse(b.x, b.y, b.len * 0.5, 0.025, b.rot, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.translate(b.x, b.y - h * 0.5);
        ctx.rotate(b.rot);
        const sc = 1 + h * 0.6;
        ctx.scale(sc, sc);
        const hot = b.t < 0.12;
        ctx.fillStyle = hot ? '#fff1b8' : b.color;
        ctx.fillRect(-b.len / 2, -0.022, b.len, 0.044);
        ctx.fillStyle = hot ? '#ffe08a' : b.base || b.color;
        ctx.fillRect(b.len / 2 - b.len * 0.3, -0.024, b.len * 0.3, 0.048);
        ctx.restore();
      } else if (b.kind === 'spark') {
        ctx.strokeStyle = `rgba(255, 220, 140, ${1 - b.t / b.life})`;
        ctx.lineWidth = 0.03;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - b.vx * 0.03, b.y - b.vy * 0.03);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#7a1a14';
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Tracers and the muzzle flash.
  drawShotFx(ctx) {
    for (const sh of this.game.shots) {
      if (sh.t < 0.07) {
        ctx.strokeStyle = `rgba(255, 236, 170, ${0.85 * (1 - sh.t / 0.07)})`;
        ctx.lineWidth = 0.035;
        ctx.beginPath();
        ctx.moveTo(sh.x0, sh.y0);
        ctx.lineTo(sh.x1, sh.y1);
        ctx.stroke();
      }
      if (sh.first && sh.t < 0.07) {
        const k = 1 - sh.t / 0.07;
        const big = (sh.gun === 'shotgun' ? 1.4 : 1) * (sh.fxScale || 1);
        const grad = ctx.createRadialGradient(sh.x0, sh.y0, 0, sh.x0, sh.y0, 0.9 * big);
        grad.addColorStop(0, `rgba(255, 240, 190, ${0.75 * k})`);
        grad.addColorStop(1, 'rgba(255, 200, 100, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sh.x0, sh.y0, 0.9 * big, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(sh.x0, sh.y0);
        ctx.rotate(sh.angle + (sh.fxRot || 0) * 0.3);
        // a white-hot core
        ctx.fillStyle = `rgba(255, 255, 245, ${k})`;
        ctx.beginPath();
        ctx.arc(0.05, 0, 0.07 * big, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 250, 220, ${k})`;
        ctx.beginPath();
        ctx.moveTo(0, -0.07 * big);
        ctx.lineTo(0.42 * big, 0);
        ctx.lineTo(0, 0.07 * big);
        ctx.lineTo(0.12 * big, 0);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0.02, 0);
        ctx.lineTo(0.18 * big, -0.2 * big);
        ctx.lineTo(0.08, 0);
        ctx.lineTo(0.18 * big, 0.2 * big);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  drawZombie(ctx, z, time) {
    const g = this.game;
    const before = this.animState(z);
    const ox = before.x;
    const oy = before.y;
    const a = this.stepAnim(z, (Math.PI * 2) / 0.9, 0.55);
    this.hitReaction(z, a, ox, oy);
    const r = a.recoil * a.recoil;
    const t = time + a.seed;
    const chasing = z.seesPlayer || z.state === 'investigate' ? 1 : 0;
    a.chase += (chasing - a.chase) * Math.min(1, this.dt * 4);
    const target = clamp(a.speed / ZOMBIE_CFG.chaseSpeed, 0, 1.2) * (0.75 + 0.35 * a.chase);
    a.stride += (target - a.stride) * Math.min(1, this.dt * 8);
    if (z.stunT > a.prevStun + 0.05) a.flash = 1;
    a.prevStun = z.stunT;

    const legPhase = side => a.phase + (side > 0 ? 0 : Math.PI);
    let lean = 0.02 + 0.07 * a.chase;
    let sway = Math.sin(a.phase * 0.5 + a.seed) * 0.12 * (0.3 + a.stride) + Math.sin(t * 0.7) * 0.05;
    let hands;
    let shake = null;
    let head = {
      x: Math.sin(t * 0.9) * 0.02,
      y: Math.sin(t * 0.6) * 0.05 * (1 - a.chase * 0.6),
      turn: Math.sin(t * 0.5) * 0.3 * (1 - a.chase),
    };

    if (z.stunT > 0) {
      // Staggering back, arms flung out.
      hands = [-1, 1].map(side => ({ x: -0.03 + Math.sin(t * 17 + side) * 0.07, y: side * (0.36 + Math.sin(t * 23 + side) * 0.04) }));
      lean = -0.06;
      sway += Math.sin(time * 30) * 0.25;
      head = { x: -0.03, y: Math.sin(t * 9) * 0.06, turn: Math.sin(t * 11) * 0.4 };
    } else if (z.grabbing) {
      // Hands on you, shaking.
      const p = g.player;
      const dx = p.x - z.x;
      const dy = p.y - z.y;
      const c = Math.cos(a.body);
      const sn = Math.sin(a.body);
      const lx = dx * c + dy * sn;
      const ly = -dx * sn + dy * c;
      hands = [-1, 1].map(side => ({
        x: clamp(lx - 0.15, 0.3, 0.55) + Math.sin(t * 25 + side) * 0.03,
        y: side * 0.13 + clamp(ly, -0.2, 0.2) * 0.5,
      }));
      lean = 0.1;
      shake = { x: Math.sin(t * 33) * 0.02, y: Math.cos(t * 29) * 0.02 };
    } else if (z.bashing || z.bashAnim > 0) {
      // Pounding on a door or window.
      const pound = z.bashAnim > 0 ? Math.sin((1 - z.bashAnim / 0.25) * Math.PI) : 0;
      hands = [-1, 1].map(side => ({ x: 0.3 + pound * 0.24 + (side > 0 ? 0.03 : 0), y: side * 0.13 }));
      lean = 0.04 + pound * 0.09;
    } else {
      // Shambling, arms out in front; clawing at the air when it is after something.
      hands = [-1, 1].map(side => {
        if (side === a.limpArm && a.chase < 0.5) {
          return { x: 0.06 + Math.sin(a.phase) * 0.05, y: side * 0.28 }; // a dead arm, dangling
        }
        const claw = a.chase * Math.max(0, Math.sin(t * 7 + (side > 0 ? 0 : Math.PI))) * 0.08;
        return {
          x: 0.3 + 0.14 * a.chase + Math.sin(legPhase(-side)) * 0.05 * a.stride + claw,
          y: side * (0.17 - 0.03 * a.chase) + Math.sin(t * 1.3 + side * 2) * 0.02,
        };
      });
    }

    if (r > 0) {
      lean -= 0.24 * r;
      head = { ...head, x: head.x - 0.12 * r, turn: head.turn + a.twist * 0.5 * r };
    }
    this.drawFigure(ctx, z.x + a.slideX, z.y + a.slideY, {
      angle: a.body + a.twist * 0.45 * r, sway, phase: a.phase, stride: a.stride, lean, hands, head, shake,
      breathe: a.speed < 0.2 ? Math.sin(t * 1.4) * 0.01 : 0, flash: a.flash, flashColor: '#fff3e0',
    }, this.zombieLook(z, a));
  }

  // A new hit on this one (z.hitN went up): it is thrown back from where it stood, slides the rest
  // of the way over a moment, twists, and bleeds. Only the drawing: where it really is is z.x, z.y.
  hitReaction(z, a, ox, oy) {
    if (a.slideX === undefined) Object.assign(a, { slideX: 0, slideY: 0, recoil: 0, twist: 1, hitN: z.hitN || 0 });
    if ((z.hitN || 0) !== a.hitN) {
      a.hitN = z.hitN || 0;
      a.recoil = 1;
      a.twist = Math.random() < 0.5 ? -1 : 1;
      const jx = ox - z.x;
      const jy = oy - z.y;
      if (Math.hypot(jx, jy) < 1.5) {
        a.slideX += jx;
        a.slideY += jy;
      }
      const d = z.hitDir || 0;
      for (let i = 0; i < 4; i++) {
        const ang = d + (Math.random() - 0.5) * 1.3;
        const v = 1.2 + Math.random() * 2.2;
        this.bits.push({ kind: 'blood', x: z.x + a.slideX, y: z.y + a.slideY, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, t: 0, life: 0.22 + Math.random() * 0.2, r: 0.025 + Math.random() * 0.025 });
      }
    }
    const decay = Math.exp(-this.dt * 11);
    a.slideX *= decay;
    a.slideY *= decay;
    a.recoil = Math.max(0, a.recoil - this.dt * 3.2);
  }

  drawZombies(ctx, view, canSee, time) {
    for (const z of this.game.zombies) {
      if (z.dead) continue;
      if (z.x < view.x0 || z.x > view.x1 || z.y < view.y0 || z.y > view.y1) continue;
      if (!canSee(z.x, z.y)) continue;
      this.drawZombie(ctx, z, time); // no marks over them: you cannot tell whether one has seen or heard you
    }
  }

  drawProjectiles(ctx) {
    for (const pr of this.game.projectiles) {
      const k = pr.travelled / Math.max(pr.dist, 0.01);
      const hgt = Math.sin(Math.PI * k) * 0.7;
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(pr.x, pr.y, 0.12, 0.08, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(pr.x, pr.y - hgt);
      ctx.rotate(pr.spin);
      ctx.fillStyle = ITEMS[pr.id].color;
      ctx.fillRect(-0.15, -0.055, 0.3, 0.11);
      ctx.restore();
    }
  }

  drawFuses(ctx, time) {
    for (const f of this.game.fuses) {
      ctx.fillStyle = ITEMS.firecracker.color;
      ctx.fillRect(f.x - 0.12, f.y - 0.05, 0.24, 0.1);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? '#ffd36a' : '#ff8a3d';
        ctx.fillRect(f.x + 0.12 + Math.sin(time * 40 + i) * 0.1, f.y + Math.cos(time * 33 + i * 2) * 0.1, 0.05, 0.05);
      }
      if (f.flash > 0) {
        ctx.fillStyle = `rgba(255, 220, 140, ${f.flash * 5})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawSwings(ctx, s) {
    for (const w of this.game.swings) {
      const a = 1 - w.t / 0.18;
      ctx.strokeStyle = `rgba(255, 245, 225, ${a * 0.7})`;
      ctx.lineWidth = 3 / s;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.reach * 0.8, w.angle - 1, w.angle + 1);
      ctx.stroke();
    }
  }

  drawCanopies(ctx, view, time) {
    if (!this.canopies.length) this.buildCanopies();
    const p = this.game.player;
    for (const t of this.game.map.treesNear(view.x0 - 2, view.y0 - 2, view.x1 + 2, view.y1 + 2)) {
      if (t.cx < view.x0 - 2 || t.cx > view.x1 + 2 || t.cy < view.y0 - 2 || t.cy > view.y1 + 2) continue;
      const near = Math.hypot(p.x - t.cx, p.y - t.cy) < 1.4;
      const sway = Math.sin(time * 0.7 + t.seed) * 0.05;
      const size = 3 * t.size;
      ctx.save();
      ctx.globalAlpha = near ? 0.4 : 0.96;
      ctx.translate(t.cx, t.cy);
      ctx.rotate(t.rot + sway);
      ctx.drawImage(this.canopies[t.variant], -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }

  buildCanopies() {
    for (let v = 0; v < 3; v++) {
      const c = document.createElement('canvas');
      const P = STATIC_PX;
      c.width = c.height = 3 * P;
      const g = c.getContext('2d');
      g.setTransform(P, 0, 0, P, 1.5 * P, 1.5 * P);
      const rng = mulberry32(500 + v);
      const n = 8 + v;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng() * 0.4;
        const len = 1.0 + rng() * 0.3;
        const bend = (rng() - 0.5) * 0.5;
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        const px = -uy;
        const py = ux;
        const at = t => ({ x: ux * len * t + px * bend * t * t, y: uy * len * t + py * bend * t * t });
        for (let k = 2; k <= 12; k++) {
          const t = k / 12;
          const m = at(t);
          const leaf = 0.3 * (1 - t) + 0.08;
          g.strokeStyle = k % 2 ? '#3e7a35' : '#2f6a2d';
          g.lineWidth = 0.07;
          g.lineCap = 'round';
          for (const side of [-1, 1]) {
            g.beginPath();
            g.moveTo(m.x, m.y);
            g.lineTo(m.x + (px * side + ux * 0.6) * leaf, m.y + (py * side + uy * 0.6) * leaf);
            g.stroke();
          }
        }
        g.strokeStyle = '#7d9a45';
        g.lineWidth = 0.035;
        g.beginPath();
        g.moveTo(0, 0);
        for (let k = 1; k <= 12; k++) {
          const m = at(k / 12);
          g.lineTo(m.x, m.y);
        }
        g.stroke();
      }
      g.fillStyle = '#4b6a2a';
      g.beginPath();
      g.arc(0, 0, 0.14, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#6b4f2a';
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(Math.cos(i * 2.1) * 0.09, Math.sin(i * 2.1) * 0.09, 0.07, 0, Math.PI * 2);
        g.fill();
      }
      this.canopies.push(c);
    }
  }

  // ================================================================ the pre-drawn town, in squares

  resetStatic() {
    this.chunks.clear();
    this.chunkBytes = 0;
    const map = this.game.map;
    this.decorCells = new Map();
    for (const d of map.decor) {
      const key = Math.floor(d.x / CHUNK) * 4096 + Math.floor(d.y / CHUNK);
      if (!this.decorCells.has(key)) this.decorCells.set(key, []);
      this.decorCells.get(key).push(d);
    }
    this.signs = map.buildings.filter(b => b.sign);
    this.roofs.clear();
    this.roofAlpha.clear();
  }

  // Draws the squares of town under the camera, pre-drawing any it has not seen yet.
  drawChunks(ctx, view, px) {
    // The least detailed level that is still sharp at this zoom.
    const P = CHUNK_LEVELS.find(l => l >= px * 0.9) || CHUNK_LEVELS[CHUNK_LEVELS.length - 1];
    this.chunkPx = P;
    this.frameNo++;
    let builds = 0;
    const map = this.game.map;
    const cx0 = Math.max(0, Math.floor(view.x0 / CHUNK));
    const cy0 = Math.max(0, Math.floor(view.y0 / CHUNK));
    const cx1 = Math.min(Math.ceil(map.w / CHUNK) - 1, Math.floor(view.x1 / CHUNK));
    const cy1 = Math.min(Math.ceil(map.h / CHUNK) - 1, Math.floor(view.y1 / CHUNK));
    const e = 0.5 / (px || 1); // a hair of overlap, so no seams show between squares
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = P * 16777216 + cx * 4096 + cy;
        let c = this.chunks.get(key);
        if (!c && builds < CHUNK_BUILDS_PER_FRAME) {
          builds++;
          c = { canvas: this.buildChunk(cx, cy, P), used: 0, bytes: (CHUNK * P) ** 2 * 4 };
          this.chunks.set(key, c);
          this.chunkBytes += c.bytes;
        }
        if (!c) {
          // Not drawn yet at this detail: use any other level we already have.
          for (const l of CHUNK_LEVELS) {
            c = this.chunks.get(l * 16777216 + cx * 4096 + cy);
            if (c) break;
          }
          if (!c) continue;
        }
        c.used = this.frameNo;
        ctx.drawImage(c.canvas, cx * CHUNK - e, cy * CHUNK - e, CHUNK + 2 * e, CHUNK + 2 * e);
      }
    }
    if (this.chunkBytes > CHUNK_MEMORY) {
      const oldest = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
      for (const [key, c] of oldest) {
        if (this.chunkBytes <= CHUNK_MEMORY * 0.85 || c.used === this.frameNo) break;
        this.chunks.delete(key);
        this.chunkBytes -= c.bytes;
      }
    }
  }

  buildChunk(cx, cy, P) {
    const map = this.game.map;
    const S = map.w;
    const c = document.createElement('canvas');
    c.width = c.height = CHUNK * P;
    const ctx = c.getContext('2d');
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const x1 = x0 + CHUNK;
    const y1 = y0 + CHUNK;
    const tx1 = Math.min(x1, map.w);
    const ty1 = Math.min(y1, map.h);
    ctx.setTransform(P, 0, 0, P, -x0 * P, -y0 * P);

    // The ground, the streets (smooth, with curbs) and their markings, roadblocks, the thick
    // growth at the edge of town. Under a street the tiles show the ground beside it, so the
    // smooth street edge has grass (or paving, or water) beyond it, not the tiles' steps.
    for (let y = y0; y < ty1; y++) {
      for (let x = x0; x < tx1; x++) if (map.bld[y * S + x] < 0) this.drawGround(ctx, map, x, y, this.underRoad(map, x, y));
    }
    this.drawRoads(ctx, x0, y0, x1, y1);
    this.drawRoadMarks(ctx, x0, y0, x1, y1);
    for (let y = y0; y < ty1; y++) {
      for (let x = x0; x < tx1; x++) {
        if (map.tiles[y * S + x] === T.BARRIER && !(map.cpTiles && map.cpTiles.has(y * S + x))) this.drawBarrier(ctx, x, y);
      }
    }
    for (let y = y0 - 1; y <= y1; y++) {
      for (let x = x0 - 1; x <= x1; x++) if (map.inside(x, y) && map.tiles[y * S + x] === T.JUNGLE) this.drawJungle(ctx, x, y);
    }

    // Shadows of trees and buildings.
    const trees = map.treesNear(x0 - 3, y0 - 3, x1 + 3, y1 + 3);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    for (const t of trees) {
      ctx.beginPath();
      ctx.ellipse(t.cx + 0.4, t.cy + 0.5, 1.1 * t.size, 0.95 * t.size, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let y = y0 - 2; y < ty1; y++) {
      for (let x = x0 - 2; x < tx1; x++) {
        if (!map.inside(x, y)) continue;
        const k = y * S + x;
        const t = map.tiles[k];
        if (map.bld[k] >= 0 && (t === T.WALL || t === T.WINDOW || t === T.DOOR)) ctx.fillRect(x + 0.2, y + 0.25, 1, 1);
      }
    }

    // Buildings: floors and walls, a lighter cap along the top of each wall, door frames.
    for (let y = y0; y < ty1; y++) {
      for (let x = x0; x < tx1; x++) {
        const k = y * S + x;
        const id = map.bld[k];
        if (id < 0) continue;
        const t = map.tiles[k];
        if (t === T.WALL || t === T.WINDOW) {
          ctx.fillStyle = map.inner[k] ? '#352e28' : '#2a2520';
          ctx.fillRect(x, y, 1.02, 1.02);
        } else {
          this.drawFloor(ctx, x, y, map.floorStyle(k));
        }
      }
    }
    // Rugs in living rooms and bedrooms.
    for (const rg of map.rugs) {
      if (rg.x > x1 || rg.x + rg.w < x0 || rg.y > y1 || rg.y + rg.h < y0) continue;
      ctx.fillStyle = rg.color;
      ctx.fillRect(rg.x, rg.y, rg.w, rg.h);
      ctx.strokeStyle = 'rgba(240, 230, 200, 0.45)';
      ctx.lineWidth = 0.05;
      ctx.strokeRect(rg.x + 0.12, rg.y + 0.12, rg.w - 0.24, rg.h - 0.24);
    }
    const joins = tt => tt === T.WALL || tt === T.WINDOW || tt === T.DOOR;
    ctx.fillStyle = '#4a4038';
    for (let y = y0 - 1; y <= ty1; y++) {
      for (let x = x0 - 1; x <= tx1; x++) {
        if (map.get(x, y) !== T.WALL || !map.inside(x, y) || map.bld[y * S + x] < 0) continue;
        ctx.fillRect(x + 0.3, y + 0.3, 0.4, 0.4);
        if (joins(map.get(x + 1, y))) ctx.fillRect(x + 0.5, y + 0.3, 0.52, 0.4);
        if (joins(map.get(x - 1, y))) ctx.fillRect(x, y + 0.3, 0.5, 0.4);
        if (joins(map.get(x, y + 1))) ctx.fillRect(x + 0.3, y + 0.5, 0.4, 0.52);
        if (joins(map.get(x, y - 1))) ctx.fillRect(x + 0.3, y, 0.4, 0.5);
      }
    }
    ctx.fillStyle = '#2a2520';
    for (let y = y0 - 1; y <= ty1; y++) {
      for (let x = x0 - 1; x <= tx1; x++) {
        if (map.get(x, y) !== T.DOOR) continue;
        const d = map.opening(x, y);
        if (d.horizontal) {
          ctx.fillRect(d.x - 0.02, d.y, 0.1, 1);
          ctx.fillRect(d.x + 0.92, d.y, 0.1, 1);
        } else {
          ctx.fillRect(d.x, d.y - 0.02, 1, 0.1);
          ctx.fillRect(d.x, d.y + 0.92, 1, 0.1);
        }
      }
    }

    // Doorways in the inside walls: a worn threshold, and a curtain across bedrooms and bathrooms.
    const curtains = ['#b8574a', '#4a7fa8', '#7aa05a', '#c9a64a', '#8a5aa0'];
    for (let y = y0; y < ty1; y++) {
      for (let x = x0; x < tx1; x++) {
        const k = y * S + x;
        if (!map.doorway[k]) continue;
        const across = map.tiles[k - 1] === T.WALL && map.tiles[k + 1] === T.WALL; // the wall runs left to right
        ctx.fillStyle = 'rgba(50, 38, 26, 0.45)';
        if (across) ctx.fillRect(x, y + 0.42, 1, 0.16);
        else ctx.fillRect(x + 0.42, y, 0.16, 1);
        const sides = across ? [k - S, k + S] : [k - 1, k + 1];
        const curtained = sides.some(n => map.roomAt[n] >= 0 && ['bedroom', 'bath', 'exam'].includes(map.rooms[map.roomAt[n]].kind));
        if (!curtained) continue;
        ctx.fillStyle = curtains[Math.floor(tileHash(x, y, 9) * curtains.length)];
        if (across) ctx.fillRect(x + 0.02, y + 0.37, 0.3, 0.26);
        else ctx.fillRect(x + 0.37, y + 0.02, 0.26, 0.3);
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        for (let i = 1; i < 3; i++) {
          if (across) ctx.fillRect(x + 0.02 + i * 0.1, y + 0.37, 0.02, 0.26);
          else ctx.fillRect(x + 0.37, y + 0.02 + i * 0.1, 0.26, 0.02);
        }
      }
    }

    // Plants, parked vehicles, tree trunks.
    for (let gy = cy - 1; gy <= cy + 1; gy++) {
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (const d of this.decorCells.get(gx * 4096 + gy) || []) this.drawDecor(ctx, d);
      }
    }
    for (const t of trees) {
      ctx.fillStyle = '#6b5236';
      ctx.beginPath();
      ctx.arc(t.x, t.y, 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4a3824';
      ctx.lineWidth = 0.04;
      ctx.stroke();
    }

    // Signs, drawn in plain pixels so the text stays crisp.
    ctx.setTransform(1, 0, 0, 1, -x0 * P, -y0 * P);
    for (const b of this.signs) {
      if (b.sign.x < x0 - 9 || b.sign.x > x1 + 9 || b.sign.y < y0 - 1 || b.sign.y > y1 + 1) continue;
      this.drawSign(ctx, b, P);
    }
    return c;
  }

  // The ground a street was laid over at (x, y): what is beside it. Undefined if no street is here.
  underRoad(map, x, y) {
    const k = map.idx(x, y);
    if (map.roadAt[k] < 0) return undefined;
    let t = map.tiles[k];
    if (t === T.VEHICLE) t = map.under[k];
    if (t !== T.ROAD && t !== T.PAVED && t !== T.DIRT && t !== T.BARRIER) return undefined;
    for (let r = 1; r <= 3; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !map.inside(x + dx, y + dy)) continue;
          const n = map.idx(x + dx, y + dy);
          if (map.roadAt[n] >= 0 || map.bld[n] >= 0) continue;
          const g = map.tiles[n];
          if (g === T.GRASS || g === T.PAVED || g === T.DIRT || g === T.COURT || g === T.PADDY || g === T.WATER) return g;
        }
      }
    }
    return T.GRASS;
  }

  // The streets as smooth strokes along their lines: dirt tracks, then a curb along every hard
  // street, then the surfaces (narrow first, so wide streets win where they meet).
  drawRoads(ctx, x0, y0, x1, y1) {
    const roads = this.game.map.roads.filter(r => !(r.bb.x1 < x0 - 1 || r.bb.x0 > x1 + 1 || r.bb.y1 < y0 - 1 || r.bb.y0 > y1 + 1));
    if (!roads.length) return;
    const path = r => {
      ctx.beginPath();
      r.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    };
    const stroke = (r, style, w) => {
      path(r);
      ctx.strokeStyle = style;
      ctx.lineWidth = w;
      ctx.stroke();
    };
    const tex = this.roadTextures();
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of roads) if (r.surface === 3) stroke(r, tex.dirt, r.width);
    const hard = roads.filter(r => r.surface !== 3).sort((a, b) => a.width - b.width);
    for (const r of hard) stroke(r, 'rgba(0, 0, 0, 0.28)', r.width + 0.8); // the curb's shadow
    for (const r of hard) stroke(r, '#aaa599', r.width + 0.56);           // the curb
    for (const r of hard) stroke(r, '#c4bfb3', r.width + 0.3);            // its top edge
    for (const r of hard) stroke(r, 'rgba(20, 20, 22, 0.55)', r.width + 0.08); // the gutter
    for (const r of hard) stroke(r, r.surface === 2 ? tex.paved : tex.asphalt, r.width - 0.1);
    ctx.restore();
  }

  // Asphalt, concrete and dirt as fine repeating textures (4 m square), made once.
  roadTextures() {
    if (this.roadTex) return this.roadTex;
    const make = (base, specks, n) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = base;
      g.fillRect(0, 0, 128, 128);
      let s = 7;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < n; i++) {
        g.fillStyle = specks[i % specks.length];
        g.fillRect(Math.floor(rnd() * 128), Math.floor(rnd() * 128), 2, 2);
      }
      const p = g.createPattern(c, 'repeat');
      p.setTransform(new DOMMatrix().scale(4 / 128));
      return p;
    };
    this.roadTex = {
      asphalt: make('#393c3f', ['#45484c', '#323538', '#3f4245'], 900),
      paved: make('#807c73', ['#8e8a80', '#74706a'], 500),
      dirt: make('#7b684a', ['#8b7757', '#6a5a3f'], 700),
    };
    return this.roadTex;
  }

  drawGround(ctx, map, x, y, over) {
    let t = over ?? map.get(x, y);
    if (t === T.VEHICLE) t = map.under[map.idx(x, y)]; // vehicles are drawn on their own, over the ground
    // A checkpoint's barriers and sandbags are drawn on their own too, over the ground they stand on.
    if (t === T.BARRIER) t = map.cpTiles && map.cpTiles.has(map.idx(x, y)) ? map.under[map.idx(x, y)] : T.ROAD;
    if (t === T.FURN && map.bld[map.idx(x, y)] < 0) t = T.GRASS;
    const h = tileHash(x, y);
    const speck = (colors, n) => {
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(x + tileHash(x, y, i + 1) * 0.92, y + tileHash(x, y, i + 9) * 0.92, 0.06, 0.06);
      }
    };
    switch (t) {
      case T.ROAD:
        ctx.fillStyle = h < 0.5 ? '#3a3d40' : '#383b3e';
        ctx.fillRect(x, y, 1.02, 1.02);
        speck(['#45484c', '#323538'], 5);
        break;
      case T.PAVED:
        ctx.fillStyle = h < 0.5 ? '#827e75' : '#7e7a71';
        ctx.fillRect(x, y, 1.02, 1.02);
        ctx.fillStyle = 'rgba(40, 38, 34, 0.22)';
        if (x % 2 === 0) ctx.fillRect(x, y, 0.025, 1.02);
        if (y % 2 === 0) ctx.fillRect(x, y, 1.02, 0.025);
        speck(['#8e8a80', '#74706a'], 3);
        break;
      case T.WATER: {
        ctx.fillStyle = h < 0.5 ? '#2c5662' : '#2a5360';
        ctx.fillRect(x, y, 1.02, 1.02);
        ctx.fillStyle = 'rgba(160, 210, 220, 0.16)';
        ctx.fillRect(x + 0.1 + tileHash(x, y, 4) * 0.4, y + 0.25 + tileHash(x, y, 5) * 0.5, 0.4, 0.04);
        ctx.fillStyle = 'rgba(24, 38, 30, 0.65)';
        if (map.get(x, y - 1) !== T.WATER) ctx.fillRect(x, y, 1.02, 0.14);
        if (map.get(x, y + 1) !== T.WATER) ctx.fillRect(x, y + 0.86, 1.02, 0.14);
        if (map.get(x - 1, y) !== T.WATER) ctx.fillRect(x, y, 0.14, 1.02);
        if (map.get(x + 1, y) !== T.WATER) ctx.fillRect(x + 0.86, y, 0.14, 1.02);
        break;
      }
      case T.DIRT:
        ctx.fillStyle = h < 0.5 ? '#7d6a4b' : '#79664a';
        ctx.fillRect(x, y, 1.02, 1.02);
        speck(['#8b7757', '#6a5a3f'], 6);
        break;
      case T.PADDY:
        ctx.fillStyle = '#3f5f4d';
        ctx.fillRect(x, y, 1.02, 1.02);
        ctx.fillStyle = 'rgba(120, 170, 160, 0.18)';
        ctx.fillRect(x, y + 0.3 + h * 0.3, 1, 0.08);
        ctx.strokeStyle = '#7aa457';
        ctx.lineWidth = 0.035;
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 3; j++) {
            const cx = x + 0.17 + i * 0.33;
            const cy = y + 0.2 + j * 0.33;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx - 0.06, cy - 0.12);
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + 0.06, cy - 0.12);
            ctx.stroke();
          }
        }
        break;
      case T.DIKE:
        ctx.fillStyle = '#6f6a43';
        ctx.fillRect(x, y, 1.02, 1.02);
        speck(['#7d7a4c', '#5e7a45'], 6);
        break;
      case T.COURT:
        ctx.fillStyle = '#a3633f';
        ctx.fillRect(x, y, 1.02, 1.02);
        break;
      default: {
        ctx.fillStyle = ['#46653a', '#4a6a3c', '#4d6d3e', '#43613a'][Math.floor(h * 4)];
        ctx.fillRect(x, y, 1.02, 1.02);
        ctx.strokeStyle = '#5a7d46';
        ctx.lineWidth = 0.035;
        for (let i = 0; i < 3; i++) {
          const gx = x + 0.15 + tileHash(x, y, i + 3) * 0.7;
          const gy = y + 0.25 + tileHash(x, y, i + 6) * 0.65;
          ctx.beginPath();
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx + 0.04, gy - 0.13);
          ctx.stroke();
        }
      }
    }
  }

  drawBarrier(ctx, x, y) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 0.12, y + 0.05, 0.76, 0.9);
    ctx.clip();
    ctx.fillStyle = '#c4bdaf';
    ctx.fillRect(x, y, 1, 1);
    ctx.strokeStyle = '#b8402f';
    ctx.lineWidth = 0.13;
    for (let i = -1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(x + i * 0.4, y + 1);
      ctx.lineTo(x + i * 0.4 + 1, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // A dashed yellow line down the middle of the main roads.
  drawRoadMarks(ctx, x0, y0, x1, y1) {
    ctx.save();
    ctx.strokeStyle = '#d8b23a';
    ctx.lineWidth = 0.12;
    ctx.setLineDash([1, 1]);
    for (const r of this.game.map.roads) {
      if (r.surface !== 1 || r.width < 8) continue;
      if (r.bb.x1 < x0 || r.bb.x0 > x1 || r.bb.y1 < y0 || r.bb.y0 > y1) continue;
      ctx.beginPath();
      r.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    ctx.restore();
  }

  drawJungle(ctx, x, y) {
    ctx.fillStyle = '#1d3820';
    ctx.fillRect(x, y, 1.02, 1.02);
    const cols = ['#21402a', '#264a2c', '#1a331d', '#2c5230'];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = cols[Math.floor(tileHash(x, y, 20 + i) * cols.length)];
      ctx.beginPath();
      ctx.arc(x + tileHash(x, y, 30 + i), y + tileHash(x, y, 40 + i), 0.35 + tileHash(x, y, 50 + i) * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawFloor(ctx, x, y, style) {
    const h = tileHash(x, y, 3);
    switch (style) {
      case 'wood':
        ctx.fillStyle = h < 0.5 ? '#7a5f45' : '#755b42';
        ctx.fillRect(x, y, 1.02, 1.02);
        ctx.strokeStyle = 'rgba(60, 40, 25, 0.35)';
        ctx.lineWidth = 0.02;
        for (let i = 1; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(x, y + i * 0.25);
          ctx.lineTo(x + 1, y + i * 0.25);
          ctx.stroke();
        }
        break;
      case 'bath': // small square tiles, white and pale blue
        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < 4; j++) {
            ctx.fillStyle = (i + j) % 2 ? '#dfe6e6' : '#c9d6da';
            ctx.fillRect(x + i * 0.25, y + j * 0.25, 0.26, 0.26);
          }
        }
        break;
      case 'clinic': // pale hospital tiles
        ctx.fillStyle = h < 0.5 ? '#d6dfda' : '#d1dbd5';
        ctx.fillRect(x, y, 1.02, 1.02);
        ctx.fillStyle = 'rgba(80, 110, 100, 0.12)';
        ctx.fillRect(x, y, 1.02, 0.03);
        ctx.fillRect(x, y, 0.03, 1.02);
        ctx.fillRect(x, y + 0.5, 1.02, 0.02);
        ctx.fillRect(x + 0.5, y, 0.02, 1.02);
        break;
      case 'carpet':
        ctx.fillStyle = h < 0.5 ? '#4d5866' : '#4a5562';
        ctx.fillRect(x, y, 1.02, 1.02);
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(x + h * 0.8, y + tileHash(x, y, 4) * 0.8, 0.1, 0.1);
        break;
      case 'concrete':
        ctx.fillStyle = h < 0.5 ? '#7c7870' : '#78746c';
        ctx.fillRect(x, y, 1.02, 1.02);
        ctx.fillStyle = 'rgba(0,0,0,0.08)';
        ctx.fillRect(x + h * 0.8, y + tileHash(x, y, 4) * 0.8, 0.12, 0.08);
        break;
      default: {
        const chapel = style === 'chapel';
        const a = chapel ? '#b3a289' : '#a39d8f';
        const b2 = chapel ? '#a89679' : '#9a9385';
        for (let i = 0; i < 2; i++) {
          for (let j = 0; j < 2; j++) {
            ctx.fillStyle = (i + j) % 2 ? a : b2;
            ctx.fillRect(x + i * 0.5, y + j * 0.5, 0.51, 0.51);
          }
        }
        ctx.strokeStyle = 'rgba(60, 55, 45, 0.25)';
        ctx.lineWidth = 0.015;
        ctx.strokeRect(x, y, 0.5, 0.5);
        ctx.strokeRect(x + 0.5, y + 0.5, 0.5, 0.5);
      }
    }
  }

  drawDecor(ctx, d) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot);
    if (d.kind === 'banana') {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.ellipse(0.12, 0.12, 0.55, 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i / 6) * Math.PI * 2);
        ctx.fillStyle = i % 2 ? '#5e9441' : '#558a3b';
        ctx.beginPath();
        ctx.ellipse(0.3, 0, 0.3, 0.1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#7fb359';
        ctx.lineWidth = 0.02;
        ctx.beginPath();
        ctx.moveTo(0.02, 0);
        ctx.lineTo(0.58, 0);
        ctx.stroke();
        ctx.restore();
      }
    } else if (d.kind === 'hibiscus') {
      ctx.fillStyle = '#2f5f2c';
      for (const [bx, by] of [[0, 0], [0.18, 0.1], [-0.12, 0.14]]) {
        ctx.beginPath();
        ctx.arc(bx, by, 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#d9343a';
      for (const [fx, fy] of [[0.05, -0.08], [0.2, 0.15], [-0.15, 0.1]]) {
        ctx.beginPath();
        ctx.arc(fx, fy, 0.055, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const cols = ['#e8a0c0', '#f2d35a', '#f4f0e6'];
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = cols[i % 3];
        ctx.beginPath();
        ctx.arc(Math.cos(i * 1.7) * 0.14, Math.sin(i * 1.7) * 0.14, 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // ================================================================ the evacuation camp

  drawCamp(ctx, view, time) {
    const g = this.game;
    const c = g.camp;
    if (!c || !g.outbreak) return;
    const R = CAMP.radius;
    if (c.x + R + 3 < view.x0 || c.x - R - 3 > view.x1 || c.y + R + 3 < view.y0 || c.y - R - 3 > view.y1) return;
    ctx.save();
    ctx.fillStyle = 'rgba(150, 132, 98, 0.3)'; // trampled ground
    ctx.beginPath();
    ctx.arc(c.x, c.y, R, 0, Math.PI * 2);
    ctx.fill();
    // Fence posts and wire all round, open at the gate.
    const gap = 0.3;
    ctx.strokeStyle = 'rgba(205, 210, 214, 0.6)';
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.arc(c.x, c.y, R, c.gate + gap, c.gate + Math.PI * 2 - gap);
    ctx.stroke();
    ctx.fillStyle = '#4a4d50';
    for (let a = c.gate + gap; a <= c.gate + Math.PI * 2 - gap + 0.001; a += 0.16) {
      ctx.fillRect(c.x + Math.cos(a) * R - 0.07, c.y + Math.sin(a) * R - 0.07, 0.14, 0.14);
    }
    // Sandbags either side of the gate.
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.strokeStyle = '#a8956a';
      ctx.lineWidth = 0.55;
      ctx.beginPath();
      ctx.arc(c.x, c.y, R - 0.5, c.gate + side * gap, c.gate + side * (gap + 0.32), side < 0);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(60, 48, 30, 0.35)';
      ctx.lineWidth = 0.04;
      for (let k = 0; k <= 4; k++) {
        const a = c.gate + side * (gap + (k / 4) * 0.32);
        ctx.beginPath();
        ctx.moveTo(c.x + Math.cos(a) * (R - 0.78), c.y + Math.sin(a) * (R - 0.78));
        ctx.lineTo(c.x + Math.cos(a) * (R - 0.22), c.y + Math.sin(a) * (R - 0.22));
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
    for (const t of c.tents) this.drawTent(ctx, t);
    this.drawCrate(ctx, c.crate); // the ammo crate
    for (const sup of c.supplies) this.drawSupply(ctx, sup);
    if (c.radio) this.drawRadio(ctx, c.radio, time);
    // Floodlights on poles.
    const night = g.daylight() < 0.8;
    for (const l of c.lights) {
      ctx.fillStyle = '#3c3f42';
      ctx.fillRect(l.x - 0.12, l.y - 0.12, 0.24, 0.24);
      ctx.fillStyle = night ? '#fff6cc' : '#9a9d9f';
      ctx.beginPath();
      ctx.arc(l.x, l.y, 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
    // The flag, stirring.
    const fx = c.x + Math.cos(c.gate) * 3.2;
    const fy = c.y + Math.sin(c.gate) * 3.2;
    ctx.fillStyle = '#8a8d90';
    ctx.beginPath();
    ctx.arc(fx, fy, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(-0.6 + Math.sin(time * 1.7) * 0.12);
    ctx.fillStyle = '#2f55a8';
    ctx.fillRect(0, -0.3, 1.0, 0.3);
    ctx.fillStyle = '#c7322d';
    ctx.fillRect(0, 0, 1.0, 0.3);
    ctx.fillStyle = '#f2f0ea';
    ctx.beginPath();
    ctx.moveTo(0, -0.3);
    ctx.lineTo(0.45, 0);
    ctx.lineTo(0, 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // A sign at the gate.
    const gx = c.x + Math.cos(c.gate) * (R + 1.1);
    const gy = c.y + Math.sin(c.gate) * (R + 1.1);
    const s = this.scale;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.scale(1 / s, 1 / s);
    ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
    const text = 'EVACUATION CAMP';
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-tw / 2 - 7, -9, tw + 16, 22);
    ctx.fillStyle = '#2f6b3a';
    ctx.fillRect(-tw / 2 - 8, -11, tw + 16, 22);
    ctx.fillStyle = '#f2f0ea';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
    ctx.restore();
  }

  drawTent(ctx, t) {
    const L = 3.2;
    const W = 2.6;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-L / 2 + 0.12, -W / 2 + 0.16, L, W);
    ctx.strokeStyle = 'rgba(40, 36, 30, 0.5)';
    ctx.lineWidth = 0.025;
    ctx.beginPath(); // guy ropes
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.moveTo(sx * L / 2, sy * W / 2);
        ctx.lineTo(sx * (L / 2 + 0.35), sy * (W / 2 + 0.35));
      }
    }
    ctx.stroke();
    ctx.fillStyle = t.medical ? '#e4e2d8' : '#6b7350';
    ctx.fillRect(-L / 2, -W / 2, L, W);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(-L / 2, 0, L, W / 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.moveTo(-L / 2, 0);
    ctx.lineTo(L / 2, 0);
    ctx.stroke();
    if (t.medical) {
      ctx.fillStyle = '#c7322d';
      ctx.fillRect(-0.35, -0.11, 0.7, 0.22);
      ctx.fillRect(-0.11, -0.35, 0.22, 0.7);
    }
    ctx.restore();
  }

  // Soldiers: walking about their post, turning to shoot, falling; their bodies until they rise.
  drawSoldiers(ctx, view, canSee, time) {
    const g = this.game;
    for (const s of g.soldiers) {
      if (s.x < view.x0 - 1 || s.x > view.x1 + 1 || s.y < view.y0 - 1 || s.y > view.y1 + 1) continue;
      if (s.dead) {
        if (s.risen) continue;
        this.drawFallen(ctx, s.x, s.y, s.fallAngle, Math.min(1, s.deadT / 0.5), s.police ? POLICE_LOOK : SOLDIER_LOOK, Math.min(1, s.deadT / 2.5));
        continue;
      }
      if (!canSee(s.x, s.y)) continue;
      const a = this.stepAnim(s, (Math.PI * 2) / 0.8);
      a.stride += (clamp(a.speed / 1.5, 0, 1.2) - a.stride) * Math.min(1, this.dt * 8);
      const kick = s.shotT > 0 ? s.shotT / 0.16 : 0;
      // Soldiers carry a long gun; police officers a pistol in both hands.
      const hands = s.police
        ? [{ x: 0.36 - kick * 0.06, y: -0.035 }, { x: 0.4 - kick * 0.06, y: 0.04 }]
        : [{ x: 0.44 - kick * 0.06, y: 0.035 }, { x: 0.14 - kick * 0.04, y: 0.07 }];
      this.drawFigure(ctx, s.x, s.y, {
        angle: a.body, sway: Math.sin(a.phase * 0.5) * 0.05 * a.stride, phase: a.phase, stride: a.stride,
        lean: 0.03 - kick * 0.05, crouch: 0, breathe: a.speed < 0.2 ? Math.sin(time * 2 + s.post.x) * 0.01 : 0,
        hands, item: s.police ? { id: 'pistol', angle: -0.05 - kick * 0.4 } : { id: 'shotgun', angle: -0.08 }, head: { x: 0, turn: 0 },
        flash: s.hurtT > 0 ? 1 : 0, flashColor: '#ff8a7a',
      }, s.police ? POLICE_LOOK : SOLDIER_LOOK);
      if (s.shotT > 0) {
        ctx.fillStyle = `rgba(255, 236, 170, ${0.9 * kick})`;
        ctx.beginPath();
        ctx.arc(s.x + Math.cos(s.angle) * 0.95, s.y + Math.sin(s.angle) * 0.95, 0.22 * kick + 0.05, 0, Math.PI * 2);
        ctx.fill();
      }
      // A thin health bar once he is hurt.
      if (s.hp < SOLDIER.hp) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(s.x - 0.4, s.y - 0.72, 0.8, 0.1);
        ctx.fillStyle = s.hp > 40 ? '#8fbf7a' : '#e45a4a';
        ctx.fillRect(s.x - 0.4, s.y - 0.72, 0.8 * Math.max(0, s.hp) / SOLDIER.hp, 0.1);
      }
    }
  }

  // Checkpoints: concrete barriers across the street, sandbag bunkers beside it, an ammo crate in
  // the middle, traffic cones at a police one, and a sign.
  drawCheckpoints(ctx, view) {
    const g = this.game;
    for (const cp of g.checkpoints) {
      const r = cp.hw + 8;
      if (cp.x + r < view.x0 || cp.x - r > view.x1 || cp.y + r < view.y0 || cp.y - r > view.y1) continue;
      for (const pc of cp.pieces) {
        if (pc.kind === 'barrier') this.drawJersey(ctx, pc);
        else this.drawSandbags(ctx, pc);
      }
      if (cp.kind === 'police') {
        const ux = Math.cos(cp.angle);
        const uy = Math.sin(cp.angle);
        const R = CHECKPOINT.row;
        const G = CHECKPOINT.gap;
        // Cones lead each lane to its row's gap.
        for (const [f, s] of [[-R - 1.3, cp.hw - G - 0.1], [-R - 2.6, cp.hw - G - 0.1], [R + 1.3, -cp.hw + G + 0.1], [R + 2.6, -cp.hw + G + 0.1]]) {
          this.drawCone(ctx, cp.x + ux * f - uy * s, cp.y + uy * f + ux * s);
        }
      }
      this.drawCrate(ctx, cp.crate);
      const police = cp.kind === 'police';
      this.drawTag(ctx, cp.x, cp.y - cp.hw - 3.2, police ? 'POLICE CHECKPOINT' : 'ARMY CHECKPOINT', police ? '#1f4fa8' : '#4d5a3a');
    }
  }

  // A run of concrete road barriers, block by block, from (x0, y0) to (x1, y1).
  drawJersey(ctx, pc) {
    const L = Math.hypot(pc.x1 - pc.x0, pc.y1 - pc.y0);
    const n = Math.max(1, Math.round(L / 1.25));
    const step = L / n;
    ctx.save();
    ctx.translate(pc.x0, pc.y0);
    ctx.rotate(Math.atan2(pc.y1 - pc.y0, pc.x1 - pc.x0));
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0.06, -0.24, L, 0.62); // the shadow
    for (let i = 0; i < n; i++) {
      const x = i * step + 0.04;
      const w = step - 0.08;
      ctx.fillStyle = '#b9b4a9';
      ctx.fillRect(x, -0.31, w, 0.62); // the wide foot
      ctx.fillStyle = '#d3cfc5';
      ctx.fillRect(x + 0.04, -0.13, w - 0.08, 0.26); // the narrow top
      ctx.fillStyle = i % 2 ? '#d84a2a' : '#f0ede4'; // red and white reflective bands
      ctx.fillRect(x + w / 2 - 0.18, -0.13, 0.36, 0.26);
      ctx.strokeStyle = 'rgba(60, 56, 50, 0.55)';
      ctx.lineWidth = 0.03;
      ctx.strokeRect(x, -0.31, w, 0.62);
    }
    ctx.restore();
  }

  // A wall of sandbags, two staggered courses, from (x0, y0) to (x1, y1).
  drawSandbags(ctx, pc) {
    const L = Math.hypot(pc.x1 - pc.x0, pc.y1 - pc.y0);
    ctx.save();
    ctx.translate(pc.x0, pc.y0);
    ctx.rotate(Math.atan2(pc.y1 - pc.y0, pc.x1 - pc.x0));
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.roundRect(-0.2, -0.26, L + 0.5, 0.66, 0.2);
    ctx.fill();
    const tones = ['#b39d6d', '#a8925f', '#bca779', '#9f8a5a'];
    for (const [row, y, off] of [[0, -0.31, 0], [1, 0.02, 0.27]]) {
      for (let x = -0.27 + off, i = 0; x < L; x += 0.54, i++) {
        ctx.fillStyle = tones[Math.floor(tileHash(Math.round(pc.x0 * 7) + i, row, Math.round(pc.y0 * 7)) * tones.length)];
        ctx.beginPath();
        ctx.roundRect(x, y, 0.52, 0.29, 0.1);
        ctx.fill();
        ctx.strokeStyle = 'rgba(70, 55, 35, 0.55)';
        ctx.lineWidth = 0.03;
        ctx.stroke();
        ctx.fillStyle = 'rgba(70, 55, 35, 0.35)'; // the tied end
        ctx.fillRect(x + 0.42, y + 0.06, 0.05, 0.17);
      }
    }
    ctx.restore();
  }

  drawCone(ctx, x, y) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x - 0.16, y - 0.12, 0.36, 0.36);
    ctx.fillStyle = '#e8641e';
    ctx.fillRect(x - 0.2, y - 0.2, 0.4, 0.4);
    ctx.beginPath();
    ctx.arc(x, y, 0.13, 0, Math.PI * 2);
    ctx.fillStyle = '#f1efe8';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 0.07, 0, Math.PI * 2);
    ctx.fillStyle = '#e8641e';
    ctx.fill();
  }

  // The radio table: a field radio, and the flare gun beside it once headquarters asks for it.
  drawRadio(ctx, r, time) {
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(-0.4, -0.5, 0.9, 1.1);
    ctx.fillStyle = '#6b5a43';
    ctx.fillRect(-0.45, -0.55, 0.9, 1.1);
    ctx.strokeStyle = '#3d3226';
    ctx.lineWidth = 0.04;
    ctx.strokeRect(-0.45, -0.55, 0.9, 1.1);
    // The radio, its antenna and handset, and a light that blinks while it is on.
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(-0.24, -0.4);
    ctx.lineTo(-0.5, -0.78);
    ctx.stroke();
    ctx.fillStyle = '#4a5233';
    ctx.fillRect(-0.3, -0.44, 0.44, 0.5);
    ctx.strokeStyle = '#2a2f22';
    ctx.strokeRect(-0.3, -0.44, 0.44, 0.5);
    ctx.fillStyle = '#2a2f22';
    ctx.fillRect(-0.24, -0.36, 0.32, 0.14);
    ctx.fillStyle = Math.sin(time * 4) > 0 ? '#7fd38a' : '#2f4a30';
    ctx.beginPath();
    ctx.arc(0.04, -0.1, 0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1e1f21';
    ctx.fillRect(0.2, -0.4, 0.1, 0.28);
    if (r.gun) {
      ctx.fillStyle = '#e06a2a';
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.roundRect(-0.22, 0.16, 0.44, 0.14, 0.04);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(-0.22, 0.2, 0.12, 0.26, 0.03);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // The camp's supply boxes: a weapon rack, a medical box, a food box. Emptier as you take from them.
  drawSupply(ctx, sup) {
    ctx.save();
    ctx.translate(sup.x, sup.y);
    ctx.rotate(sup.angle);
    const n = sup.items.length;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    if (sup.kind === 'weapons') {
      ctx.fillRect(-0.3, -0.62, 0.72, 1.36);
      ctx.fillStyle = '#3c4430';
      ctx.fillRect(-0.36, -0.68, 0.72, 1.36);
      ctx.strokeStyle = '#2a2f22';
      ctx.lineWidth = 0.05;
      ctx.strokeRect(-0.36, -0.68, 0.72, 1.36);
      // What is left on it.
      sup.items.forEach((id, i) => {
        const y = -0.42 + i * 0.42;
        ctx.fillStyle = id === 'machete' ? '#c7ccd1' : '#55595f';
        ctx.fillRect(-0.26, y - 0.05, id === 'pistol' ? 0.3 : 0.52, 0.1);
        if (id === 'shotgun') {
          ctx.fillStyle = '#7a5534';
          ctx.fillRect(0.1, y - 0.06, 0.16, 0.12);
        }
      });
    } else {
      const medical = sup.kind === 'medical';
      ctx.fillRect(-0.36, -0.3, 0.8, 0.66);
      ctx.fillStyle = medical ? '#e9e6dc' : '#b08a58';
      ctx.fillRect(-0.42, -0.36, 0.84, 0.66);
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 0.04;
      ctx.strokeRect(-0.42, -0.36, 0.84, 0.66);
      if (medical) {
        ctx.fillStyle = '#c7322d';
        ctx.fillRect(-0.18, -0.08, 0.36, 0.1);
        ctx.fillRect(-0.05, -0.21, 0.1, 0.36);
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(-0.42, -0.06, 0.84, 0.06); // the tape across the lid
      }
      if (!n) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(-0.42, -0.36, 0.84, 0.66);
      }
    }
    ctx.restore();
  }

  drawCrate(ctx, k) {
    ctx.save();
    ctx.translate(k.x, k.y);
    ctx.rotate(k.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(-0.42, -0.3, 0.95, 0.7);
    ctx.fillStyle = '#4e5a38';
    ctx.fillRect(-0.48, -0.36, 0.96, 0.72);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 0.04;
    ctx.strokeRect(-0.48, -0.36, 0.96, 0.72);
    ctx.fillStyle = k.t > 0 ? 'rgba(230, 220, 170, 0.35)' : '#e6c24f';
    ctx.fillRect(-0.3, -0.07, 0.6, 0.14);
    ctx.restore();
  }

  // A small sign that stays the same size on screen.
  drawTag(ctx, x, y, text, color) {
    const s = this.scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 / s, 1 / s);
    ctx.font = '700 11px "Segoe UI", Arial, sans-serif';
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-tw / 2 - 6, -8, tw + 14, 20);
    ctx.fillStyle = color;
    ctx.fillRect(-tw / 2 - 7, -10, tw + 14, 20);
    ctx.fillStyle = '#f2f0ea';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  // ================================================================ vehicles
  // Drawn every frame, since any of them can drive off.

  drawVehicles(ctx, view, time) {
    for (const v of this.game.map.vehicles) {
      const r = VEHICLE_TYPES[v.kind].len / 2 + 0.5;
      if (v.cx + r < view.x0 || v.cx - r > view.x1 || v.cy + r < view.y0 || v.cy - r > view.y1) continue;
      this.drawVehicle(ctx, v, time);
    }
  }

  drawVehicle(ctx, v, time) {
    const g = this.game;
    const def = VEHICLE_TYPES[v.kind];
    const L = def.len;
    const W = def.wid;
    const c = Math.cos(v.angle);
    const s = Math.sin(v.angle);
    let st = this.vanims.get(v);
    if (!st) {
      st = { seed: Math.random() * 10, exhaustT: 0, smokeT: 0 };
      this.vanims.set(v, st);
    }
    // A running engine shudders the body and puffs at the tailpipe, more when it is pushed.
    let jx = 0;
    let jy = 0;
    if (v.running) {
      const amp = v.kind === 'jeepney' ? 0.02 : 0.012;
      jx = Math.sin(time * 47 + st.seed) * amp;
      jy = Math.cos(time * 39 + st.seed) * amp * 0.6;
      st.exhaustT -= this.dt;
      if (st.exhaustT <= 0) {
        st.exhaustT = Math.max(0.05, 0.22 + Math.random() * 0.15 - Math.abs(v.speed) * 0.012);
        const side = v.kind === 'tricycle' ? -0.3 : 0.45;
        this.puff(v.cx - c * (L / 2 + 0.1) - s * side * 0.6, v.cy - s * (L / 2 + 0.1) + c * side * 0.6, 0.06 + Math.random() * 0.04, 0.55);
      }
    }
    // Badly hurt, it smokes from under the hood.
    if (v.hp < def.hp * 0.35) {
      st.smokeT -= this.dt;
      if (st.smokeT <= 0) {
        st.smokeT = v.hp <= 0 ? 0.15 : 0.35;
        const hx = v.cx + c * (L / 2 - 0.7) + (Math.random() - 0.5) * 0.3;
        const hy = v.cy + s * (L / 2 - 0.7) + (Math.random() - 0.5) * 0.3;
        this.puff(hx, hy, 0.16 + Math.random() * 0.1, 1.4, true);
      }
    }
    ctx.save();
    ctx.translate(v.cx + 0.14, v.cy + 0.2);
    ctx.rotate(v.angle);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.roundRect(-L / 2, -W / 2, L, W, 0.25);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(v.cx + jx, v.cy + jy);
    ctx.rotate(v.angle + Math.PI); // the art has its nose at x = 0
    ctx.translate(-L / 2, -W / 2);
    const driven = g.player.vehicle === v;
    // A police mobile flashes red, then blue, twice each, while its officers are up or you drive it.
    st.red = false;
    st.blue = false;
    if (v.kind === 'police' && (driven || g.soldiers.some(q => !q.dead && q.group && q.group.vehicle === v))) {
      const ph = (time * 1.6 + st.seed) % 1;
      st.red = ph < 0.1 || (ph > 0.16 && ph < 0.26);
      st.blue = (ph > 0.5 && ph < 0.6) || (ph > 0.66 && ph < 0.76);
    }
    this.drawVehicleBody(ctx, v, L, W, {
      head: v.running && g.daylight() < 0.8,
      brake: driven && (v.braking || v.speed < -0.3),
      red: st.red,
      blue: st.blue,
    });
    ctx.restore();
  }

  // After dark (and faintly by day): the police mobiles' red and blue wash over the street. Drawn
  // over the dark, so you can see them flashing from far off.
  drawPoliceLights(ctx, view, light) {
    const k = 0.3 + 0.7 * Math.max(0, 1 - light.daylight);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const v of this.game.map.vehicles) {
      if (v.kind !== 'police') continue;
      const st = this.vanims.get(v);
      if (!st || !(st.red || st.blue)) continue;
      if (v.cx + 8 < view.x0 || v.cx - 8 > view.x1 || v.cy + 8 < view.y0 || v.cy - 8 > view.y1) continue;
      const rgb = st.red ? '255, 46, 40' : '40, 110, 255';
      const grad = ctx.createRadialGradient(v.cx, v.cy, 0, v.cx, v.cy, 6);
      grad.addColorStop(0, `rgba(${rgb}, ${0.5 * k})`);
      grad.addColorStop(0.35, `rgba(${rgb}, ${0.2 * k})`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(v.cx, v.cy, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Art: the nose is at x = 0 and the tail at x = w; y runs across the body, 0 to h.
  drawVehicleBody(ctx, v, w, h, lit) {
    if (v.kind === 'jeepney') {
      ctx.fillStyle = '#b9bec4';
      ctx.fillRect(0.06, 0.12, w - 0.12, h - 0.24);
      ctx.fillStyle = v.color;
      ctx.fillRect(0.9, 0.12, w - 1.0, 0.16);
      ctx.fillRect(0.9, h - 0.28, w - 1.0, 0.16);
      ctx.fillStyle = v.accent;
      ctx.fillRect(0.9, 0.28, w - 1.0, 0.05);
      ctx.fillRect(0.9, h - 0.33, w - 1.0, 0.05);
      ctx.fillStyle = '#e8e4da';
      ctx.fillRect(1.0, 0.38, w - 1.25, h - 0.76);
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.lineWidth = 0.03;
      for (let i = 1; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(1.0 + i * ((w - 1.25) / 6), 0.38);
        ctx.lineTo(1.0 + i * ((w - 1.25) / 6), h - 0.38);
        ctx.stroke();
      }
      ctx.fillStyle = '#2b3a44';
      ctx.fillRect(0.7, 0.2, 0.18, h - 0.4);
      ctx.fillStyle = '#9aa0a6';
      ctx.fillRect(0.08, 0.2, 0.6, h - 0.4);
      ctx.fillStyle = '#d8dde2';
      ctx.fillRect(0.2, h / 2 - 0.05, 0.3, 0.1);
      ctx.fillStyle = '#1c1c1c';
      ctx.beginPath();
      ctx.arc(w - 0.08, h / 2, 0.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (v.kind === 'car') {
      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.roundRect(0.04, 0.06, w - 0.08, h - 0.12, 0.3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 0.03;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(0.2, h / 2 - 0.04, 0.85, 0.08); // a crease down the hood
      ctx.fillStyle = '#25323a';
      ctx.beginPath(); // windshield
      ctx.moveTo(1.1, 0.22);
      ctx.lineTo(1.55, 0.3);
      ctx.lineTo(1.55, h - 0.3);
      ctx.lineTo(1.1, h - 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath(); // rear window
      ctx.moveTo(2.9, 0.3);
      ctx.lineTo(3.25, 0.24);
      ctx.lineTo(3.25, h - 0.24);
      ctx.lineTo(2.9, h - 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      ctx.fillRect(1.55, 0.3, 1.35, h - 0.6); // roof
      ctx.fillStyle = v.accent;
      ctx.fillRect(1.15, 0.0, 0.14, 0.09); // mirrors
      ctx.fillRect(1.15, h - 0.09, 0.14, 0.09);
      ctx.fillStyle = '#e8e2c0';
      ctx.fillRect(0.06, 0.24, 0.07, 0.3);
      ctx.fillRect(0.06, h - 0.54, 0.07, 0.3);
      ctx.fillStyle = '#7d1a14';
      ctx.fillRect(w - 0.12, 0.22, 0.07, 0.28);
      ctx.fillRect(w - 0.12, h - 0.5, 0.07, 0.28);
    } else if (v.kind === 'police') {
      // White, a blue band down each side, POLICE across the hood, a light bar on the roof.
      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.roundRect(0.04, 0.06, w - 0.08, h - 0.12, 0.32);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 0.03;
      ctx.stroke();
      ctx.fillStyle = v.accent;
      ctx.fillRect(0.3, 0.1, w - 0.6, 0.13);
      ctx.fillRect(0.3, h - 0.23, w - 0.6, 0.13);
      ctx.fillStyle = '#25323a';
      ctx.beginPath(); // windshield
      ctx.moveTo(1.25, 0.24);
      ctx.lineTo(1.7, 0.32);
      ctx.lineTo(1.7, h - 0.32);
      ctx.lineTo(1.25, h - 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath(); // rear window
      ctx.moveTo(3.2, 0.32);
      ctx.lineTo(3.6, 0.26);
      ctx.lineTo(3.6, h - 0.26);
      ctx.lineTo(3.2, h - 0.32);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.05)';
      ctx.fillRect(1.7, 0.32, 1.5, h - 0.64); // roof
      // The light bar: red on one side, blue on the other, bright when it flashes.
      ctx.fillStyle = '#1e2126';
      ctx.fillRect(2.2, 0.28, 0.34, h - 0.56);
      ctx.fillStyle = lit.red ? '#ff4a3a' : '#7a2420';
      ctx.fillRect(2.24, 0.32, 0.26, h / 2 - 0.36);
      ctx.fillStyle = lit.blue ? '#5aa0ff' : '#1d3466';
      ctx.fillRect(2.24, h / 2 + 0.04, 0.26, h / 2 - 0.36);
      ctx.save(); // POLICE across the hood
      ctx.translate(0.66, h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.scale(0.018, 0.018);
      ctx.font = '800 20px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = v.accent;
      ctx.fillText('POLICE', 0, 0);
      ctx.restore();
      ctx.fillStyle = '#2b2d31';
      ctx.fillRect(1.25, 0.0, 0.14, 0.09); // mirrors
      ctx.fillRect(1.25, h - 0.09, 0.14, 0.09);
      ctx.fillStyle = '#e8e2c0';
      ctx.fillRect(0.06, 0.26, 0.07, 0.3);
      ctx.fillRect(0.06, h - 0.56, 0.07, 0.3);
      ctx.fillStyle = '#7d1a14';
      ctx.fillRect(w - 0.12, 0.24, 0.07, 0.28);
      ctx.fillRect(w - 0.12, h - 0.52, 0.07, 0.28);
    } else if (v.kind === 'truck') {
      // Olive drab: the cab at the nose, a canvas cover over the bed, a white star on top.
      ctx.fillStyle = '#1c1d1a';
      ctx.fillRect(0.5, 0, 0.7, h); // front wheels, peeking out
      ctx.fillRect(w - 2.1, 0, 1.5, h); // the rear pair
      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.roundRect(0.04, 0.12, 1.85, h - 0.24, 0.18); // the cab
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 0.03;
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let i = 0; i < 4; i++) ctx.fillRect(0.1 + i * 0.1, 0.4, 0.04, h - 0.8); // the grille
      ctx.fillStyle = '#25323a';
      ctx.fillRect(0.72, 0.3, 0.26, h - 0.6); // windshield
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(1.0, 0.3, 0.8, h - 0.6); // the cab roof
      ctx.fillStyle = '#5c6a45';
      ctx.beginPath();
      ctx.roundRect(1.98, 0.05, w - 2.02, h - 0.1, 0.12); // the canvas
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 0.05;
      for (let x = 2.6; x < w - 0.2; x += 0.75) {
        ctx.beginPath();
        ctx.moveTo(x, 0.08);
        ctx.lineTo(x, h - 0.08);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(2.0, h / 2 - 0.1, w - 2.06, 0.2);
      // The star.
      ctx.fillStyle = '#e6e2cf';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? 0.14 : 0.34;
        const sx = w - 1.7 + Math.cos(a) * rr;
        const sy = h / 2 + Math.sin(a) * rr;
        if (i) ctx.lineTo(sx, sy);
        else ctx.moveTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2b2d2a';
      ctx.fillRect(0.82, 0.02, 0.14, 0.12); // mirrors
      ctx.fillRect(0.82, h - 0.14, 0.14, 0.12);
      ctx.fillStyle = '#7d1a14';
      ctx.fillRect(w - 0.1, 0.2, 0.07, 0.3);
      ctx.fillRect(w - 0.1, h - 0.5, 0.07, 0.3);
    } else {
      // A motorcycle with a sidecar beside it, both under one canopy.
      const my = 0.32;
      ctx.fillStyle = '#151515';
      ctx.fillRect(0.02, my - 0.06, 0.32, 0.12); // front tyre
      ctx.fillStyle = '#2b2b2b';
      ctx.fillRect(0.26, my - 0.1, 0.44, 0.2);
      ctx.strokeStyle = '#c8ccd0';
      ctx.lineWidth = 0.05;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0.44, my - 0.3);
      ctx.lineTo(0.44, my + 0.3);
      ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(0.4, my - 0.36, 0.08, 0.1);
      ctx.fillRect(0.4, my + 0.26, 0.08, 0.1);
      ctx.fillStyle = v.accent;
      ctx.beginPath();
      ctx.roundRect(0.3, 0.6, 1.85, 0.74, [0.3, 0.05, 0.05, 0.3]); // the sidecar
      ctx.fill();
      ctx.fillStyle = '#151515';
      ctx.fillRect(1.3, h - 0.07, 0.32, 0.07);
      ctx.fillRect(2.06, my - 0.06, 0.14, 0.12); // rear tyre
      ctx.fillStyle = v.color;
      ctx.fillRect(0.64, 0.05, 1.5, h - 0.1); // canopy
      ctx.fillStyle = v.accent;
      ctx.fillRect(0.64, 0.05, 1.5, 0.08);
      ctx.fillRect(0.64, h - 0.13, 1.5, 0.08);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0.78, 0.22, 1.2, 0.1);
      ctx.fillStyle = '#e8e2c0';
      ctx.fillRect(0.0, my - 0.05, 0.06, 0.1); // headlamp
    }

    if (lit.head) {
      ctx.fillStyle = '#fff4c4';
      if (v.kind === 'tricycle') ctx.fillRect(-0.02, 0.26, 0.08, 0.12);
      else {
        ctx.fillRect(0.02, 0.2, 0.1, 0.34);
        ctx.fillRect(0.02, h - 0.54, 0.1, 0.34);
      }
    }
    if (lit.brake) {
      ctx.fillStyle = '#ff3a2a';
      if (v.kind === 'tricycle') ctx.fillRect(w - 0.1, 0.26, 0.08, 0.12);
      else {
        ctx.fillRect(w - 0.12, 0.16, 0.1, 0.32);
        ctx.fillRect(w - 0.12, h - 0.48, 0.1, 0.32);
      }
    }

    // Dents, then scorch, as it takes a beating.
    const def = VEHICLE_TYPES[v.kind];
    const hurt = 1 - Math.max(0, v.hp) / def.hp;
    if (hurt > 0.3) {
      ctx.fillStyle = 'rgba(30, 26, 22, 0.28)';
      const n = Math.min(6, Math.floor(hurt * 8));
      for (let i = 0; i < n; i++) {
        const hx = tileHash(v.id, i, 3) * (w - 0.6) + 0.3;
        const hy = tileHash(v.id, i, 5) * (h - 0.4) + 0.2;
        ctx.beginPath();
        ctx.ellipse(hx, hy, 0.18, 0.11, tileHash(v.id, i, 7) * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (v.hp <= 0) {
      ctx.fillStyle = 'rgba(22, 19, 17, 0.6)';
      ctx.fillRect(0.04, 0.06, w - 0.08, h - 0.12);
    }
  }

  // Crashes and hits from the game: shake, sparks, blood.
  processFx() {
    const g = this.game;
    for (const e of g.fx) {
      if (e.kind === 'crash') {
        const amp = Math.min(0.35, 0.06 + e.power * 0.025);
        if (amp >= this.shakeAmp * (this.shakeT / this.shakeDur)) {
          this.shakeT = this.shakeDur = 0.3;
          this.shakeAmp = amp;
        }
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 1.5 + Math.random() * 3;
          this.bits.push({ kind: 'spark', x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: 0.2 + Math.random() * 0.2 });
        }
        this.puff(e.x, e.y, 0.25, 0.8);
      } else if (e.kind === 'blood') {
        this.shakeT = this.shakeDur = 0.12;
        this.shakeAmp = 0.06;
        for (let i = 0; i < 8; i++) {
          const a = e.angle + (Math.random() - 0.5) * 1.4;
          const sp = 2 + Math.random() * 3;
          this.bits.push({ kind: 'blood', x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: 0.3 + Math.random() * 0.25, r: 0.035 + Math.random() * 0.035 });
        }
      }
    }
    g.fx.length = 0;
  }

  drawSign(ctx, b, P) {
    const [bg, fg] = SIGN_STYLE[b.type] || ['#e9e3d1', '#2a2a2a'];
    ctx.font = `700 ${Math.round(0.3 * P)}px "Segoe UI", Arial, sans-serif`;
    const tw = ctx.measureText(b.sign.text).width;
    const pw = tw + 0.4 * P;
    const ph = 0.46 * P;
    const cx = b.sign.x * P;
    const cy = b.sign.y * P;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(cx - pw / 2 + 3, cy - ph / 2 + 4, pw, ph);
    ctx.fillStyle = bg;
    ctx.fillRect(cx - pw / 2, cy - ph / 2, pw, ph);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - pw / 2, cy - ph / 2, pw, ph);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.sign.text, cx, cy + 1);
  }
}
