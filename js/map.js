'use strict';
// The town, built from a real map: data/<town>.js, made from OpenStreetMap by tools/build-town.js.
// Roads, buildings with doors and windows, furniture and trees. 1 tile = 1 metre.

// ---------- small random helpers (seeded, so the town is the same every time) ----------

function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

function randInt(rng, a, b) {
  return a + Math.floor(rng() * (b - a + 1));
}

function pickWeighted(rng, table) {
  let total = 0;
  for (const [, w] of table) total += w;
  let r = rng() * total;
  for (const [value, w] of table) {
    r -= w;
    if (r <= 0) return value;
  }
  return table[table.length - 1][0];
}

function shuffle(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- doors and windows ----------

class Opening {
  constructor(kind, x, y, building, nx, ny) {
    this.kind = kind;            // 'door' | 'window'
    this.x = x;
    this.y = y;
    this.building = building;
    this.nx = nx;                // outward normal
    this.ny = ny;
    this.open = false;           // a door you walk through; a window you climb through
    this.broken = false;
    this.boards = 0;
    this.hp = kind === 'door' ? 8 : 3; // seconds of bashing by one zombie
  }

  get horizontal() { return this.ny !== 0; } // sits in a top or bottom wall

  isClosed() {
    if (this.boards > 0) return true;
    if (this.kind === 'door') return !this.open && !this.broken;
    return !this.broken;
  }

  blocksSight() {
    return this.boards > 0 || (this.kind === 'door' && !this.open && !this.broken);
  }

  soundFactor() {
    if (this.boards > 0) return 0.6;
    if (this.kind === 'door') return this.open || this.broken ? 1 : 0.6;
    return this.broken || this.open ? 1 : 0.8;
  }
}

// The solid part of a piece of furniture, in tiles: { x0, y0, x1, y1 }. Pieces against a wall
// (face set) are measured in their own frame (across the wall, out into the room) and turned.
const BODY_FULL_DEPTH = new Set(['bed', 'bunk', 'sofa', 'dining', 'cot', 'hbed', 'exambed', 'optable', 'aisle', 'firetruck', 'stockbox', 'bench']);
const BODY_ROUND = new Set(['drum', 'hose', 'ivstand', 'wheelchair', 'cart']);
function furnitureBody(f) {
  if (f.kind === 'bars') {
    return f.dir === 'h' ? { x0: f.x, y0: f.y + 0.4, x1: f.x + f.w, y1: f.y + 0.6 } : { x0: f.x + 0.4, y0: f.y, x1: f.x + 0.6, y1: f.y + f.h };
  }
  if (f.face === undefined) {
    const inset = { table: 0.12, desk: 0.14, tomb: 0.14, pew: 0.25, hoop: 0.35, ref: 0.1 }[f.kind] ?? 0.07;
    const ix = f.kind === 'pew' ? 0.04 : inset;
    return { x0: f.x + ix, y0: f.y + inset, x1: f.x + f.w - ix, y1: f.y + f.h - inset };
  }
  const side = f.face === 1 || f.face === 3;
  const W = side ? f.h : f.w;
  const D = side ? f.w : f.h;
  // In the piece's frame: across from -W/2 to W/2, from the wall at -D/2 out to +D/2.
  let a0 = -W / 2 + 0.06;
  let a1 = W / 2 - 0.06;
  let d0 = -D / 2 + 0.04;
  let d1 = D / 2 - (BODY_FULL_DEPTH.has(f.kind) ? 0.06 : 0.25);
  if (BODY_ROUND.has(f.kind)) {
    a0 = -0.3; a1 = 0.3; d0 = -D / 2 + 0.1; d1 = D / 2 - 0.15;
  }
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const c = Math.round(Math.cos((f.face * Math.PI) / 2));
  const s = Math.round(Math.sin((f.face * Math.PI) / 2));
  const xs = [];
  const ys = [];
  for (const [u, v] of [[a0, d0], [a1, d0], [a0, d1], [a1, d1]]) {
    xs.push(cx + u * c - v * s);
    ys.push(cy + u * s + v * c);
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

// ---------- the map ----------

const GROUND = new Set([T.GRASS, T.ROAD, T.DIRT, T.PAVED, T.COURT, T.PADDY]);
const DIRS4 = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const BORDER = 3;     // thick growth and roadblocks around the edge of the map
const TREE_CELL = 16; // trees are filed in squares this big, so only nearby ones get drawn

class TownMap {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    const n = w * h;
    this.tiles = new Uint8Array(n);
    this.bld = new Int32Array(n).fill(-1);
    this.furnAt = new Int32Array(n).fill(-1);
    this.roadAt = new Int16Array(n).fill(-1);
    this.zone = new Uint8Array(n); // 1 park, 2 woods, 3 cemetery
    this.under = new Uint8Array(n); // the ground beneath a parked vehicle
    this.roomAt = new Int32Array(n).fill(-1); // which room each floor tile is in
    this.inner = new Uint8Array(n);   // 1 where a wall is an inside wall between rooms
    this.doorway = new Uint8Array(n); // 1 where an inside wall has its opening
    this.rooms = [];
    this.rugs = [];
    this.openings = new Map();
    this.buildings = [];
    this.furniture = [];
    this.trees = [];
    this.treeCells = new Map();
    this.vehicles = [];
    this.decor = [];
    this.roads = [];
    this.waters = [];
    this.town = null;
    this.home = null;
    this.homeBed = null; // your bed at home (other houses have beds too)
  }

  idx(x, y) { return y * this.w + x; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  get(x, y) { return this.inside(x, y) ? this.tiles[y * this.w + x] : T.JUNGLE; }
  set(x, y, t) { if (this.inside(x, y)) this.tiles[y * this.w + x] = t; }
  opening(x, y) { return this.openings.get(y * this.w + x) || null; }
  roomAtTile(x, y) {
    if (!this.inside(x, y)) return null;
    const id = this.roomAt[y * this.w + x];
    return id >= 0 ? this.rooms[id] : null;
  }
  // How a floor tile looks: its room's floor, or the building's.
  floorStyle(k) {
    const r = this.roomAt[k];
    if (r >= 0) return ROOM_INFO[this.rooms[r].kind].floor;
    return this.buildings[this.bld[k]].floor;
  }
  furnitureAt(x, y) {
    if (!this.inside(x, y)) return null;
    const id = this.furnAt[y * this.w + x];
    return id >= 0 ? this.furniture[id] : null;
  }

  // What is solid on a furniture tile: the piece as it is drawn, not the whole tile, so you can
  // squeeze through the gaps between things. Null on any other tile (all of it is solid).
  solidRect(x, y) {
    if (this.get(x, y) !== T.FURN) return null;
    const f = this.furnitureAt(x, y);
    if (!f) return null;
    return f.body || (f.body = furnitureBody(f));
  }
  buildingAt(x, y) {
    if (!this.inside(x, y)) return null;
    const id = this.bld[y * this.w + x];
    return id >= 0 ? this.buildings[id] : null;
  }

  blocksMove(x, y) {
    switch (this.get(x, y)) {
      case T.WALL: case T.JUNGLE: case T.TREE: case T.FURN: case T.VEHICLE: case T.BARRIER: case T.WATER:
        return true;
      case T.DOOR: case T.WINDOW:
        return this.opening(x, y).isClosed();
      default:
        return false;
    }
  }

  blocksSight(x, y) {
    const t = this.get(x, y);
    if (t === T.WALL) return true;
    if (t === T.DOOR || t === T.WINDOW) return this.opening(x, y).blocksSight();
    return false;
  }

  soundFactor(x, y) {
    const t = this.get(x, y);
    if (t === T.WALL) return 0.45;
    if (t === T.DOOR || t === T.WINDOW) return this.opening(x, y).soundFactor();
    return 1;
  }

  isOutdoorWalkable(x, y) {
    return GROUND.has(this.get(x, y)) && this.bld[this.idx(x, y)] === -1;
  }

  // Where you are, in words: a named building, or the nearest named street.
  placeName(x, y) {
    x = Math.floor(x);
    y = Math.floor(y);
    const b = this.buildingAt(x, y);
    if (b) {
      // A building without a name goes by its sign: "Pharmacy · Stockroom".
      const sign = b.signText ? b.signText.charAt(0) + b.signText.slice(1).toLowerCase() : null;
      const base = b === this.home ? 'Home' : b.name || (b.type === 'house' ? 'A house' : sign);
      const room = this.roomAtTile(x, y);
      return room ? (base ? base + ' · ' : '') + ROOM_INFO[room.kind].label : base;
    }
    let best = null;
    let bestD = Infinity;
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        if (!this.inside(x + dx, y + dy)) continue;
        const r = this.roadAt[(y + dy) * this.w + x + dx];
        if (r < 0 || !this.roads[r].name) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = this.roads[r].name;
        }
      }
    }
    return best;
  }

  treesNear(x0, y0, x1, y1) {
    const out = [];
    for (let cy = Math.floor(y0 / TREE_CELL); cy <= Math.floor(y1 / TREE_CELL); cy++) {
      for (let cx = Math.floor(x0 / TREE_CELL); cx <= Math.floor(x1 / TREE_CELL); cx++) {
        const list = this.treeCells.get(cx * 4096 + cy);
        if (list) for (const t of list) out.push(t);
      }
    }
    return out;
  }
}

// ---------- drawing shapes onto the tile grid ----------

// Calls fn(x, y) for every tile whose centre lies inside the polygon.
function fillPolygon(S, pts, fn) {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    if (p[1] < y0) y0 = p[1];
    if (p[1] > y1) y1 = p[1];
  }
  const ty0 = Math.max(0, Math.floor(y0));
  const ty1 = Math.min(S - 1, Math.ceil(y1));
  const xs = [];
  const n = pts.length;
  for (let ty = ty0; ty <= ty1; ty++) {
    const cy = ty + 0.5;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > cy) !== (yj > cy)) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5));
      const xb = Math.min(S - 1, Math.floor(xs[k + 1] - 0.5));
      for (let tx = xa; tx <= xb; tx++) fn(tx, ty);
    }
  }
}

// Calls fn(x, y) for every tile whose centre lies within width/2 of the line.
function strokeLine(S, pts, width, fn) {
  const r = width / 2;
  const r2 = r * r;
  for (let i = 0; i + 1 < pts.length; i++) {
    const ax = pts[i][0], ay = pts[i][1], bx = pts[i + 1][0], by = pts[i + 1][1];
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r));
    const x1 = Math.min(S - 1, Math.ceil(Math.max(ax, bx) + r));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r));
    const y1 = Math.min(S - 1, Math.ceil(Math.max(ay, by) + r));
    const dx = bx - ax;
    const dy = by - ay;
    const L = dx * dx + dy * dy;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const px = tx + 0.5 - ax;
        const py = ty + 0.5 - ay;
        let t = L ? (px * dx + py * dy) / L : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = px - t * dx;
        const qy = py - t * dy;
        if (qx * qx + qy * qy <= r2) fn(tx, ty);
      }
    }
  }
}

function pairsOf(arr, from) {
  const pts = [];
  for (let i = from; i + 1 < arr.length; i += 2) pts.push([arr[i], arr[i + 1]]);
  return pts;
}

// How far an outline's sides are turned from the grid, in radians (-45° to 45°), and how much its
// sides agree on it (1: every side square to the others; near 0: a round or ragged shape).
function gridAngle(pts) {
  let c = 0;
  let s = 0;
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    c += len * Math.cos(4 * t);
    s += len * Math.sin(4 * t);
    total += len;
  }
  return { angle: Math.atan2(s, c) / 4, agree: total ? Math.hypot(c, s) / total : 0 };
}

// The outline turned by angle about its middle, and scaled.
function turnOutline(pts, angle, scale) {
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p[0];
    my += p[1];
  }
  mx /= pts.length;
  my /= pts.length;
  const co = Math.cos(angle) * scale;
  const si = Math.sin(angle) * scale;
  return pts.map(([x, y]) => [mx + (x - mx) * co - (y - my) * si, my + (x - mx) * si + (y - my) * co]);
}

// The area inside an outline.
function outlineArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(a) / 2;
}

// The smallest rectangle round an outline, at whatever angle: { cx, cy, w, h, angle }.
function boundingRect(pts) {
  const s = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  const hi = [];
  for (const p of s) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  for (let i = s.length - 1; i >= 0; i--) {
    const p = s[i];
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
    hi.push(p);
  }
  const hull = lo.slice(0, -1).concat(hi.slice(0, -1));
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(t);
    const si = Math.sin(t);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of hull) {
      const u = x * c + y * si;
      const v = -x * si + y * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const mu = (u0 + u1) / 2;
      const mv = (v0 + v1) / 2;
      best = { area, w: u1 - u0, h: v1 - v0, angle: t, cx: mu * c - mv * si, cy: mu * si + mv * c };
    }
  }
  return best;
}

// A building outline made ready to lay on the grid without stepped walls: turned so its sides run
// along the grid and its corners snapped square. A shape that is not all right angles (a slanted
// side, a curve) becomes a plain rectangle of the same floor area. Gives the outline and the angle
// it was turned by.
function squaredOutline(pts) {
  const g = gridAngle(pts);
  const angleOff = (t, ref) => {
    let d = (t - ref) % (Math.PI / 2);
    if (d > Math.PI / 4) d -= Math.PI / 2;
    if (d < -Math.PI / 4) d += Math.PI / 2;
    return Math.abs(d);
  };
  const square = g.agree > 0.6 && pts.every((a, i) => {
    const b = pts[(i + 1) % pts.length];
    return Math.hypot(b[0] - a[0], b[1] - a[1]) < 1.2 || angleOff(Math.atan2(b[1] - a[1], b[0] - a[0]), g.angle) < (6 * Math.PI) / 180;
  });
  if (square) return { pts, angle: g.angle, rect: false };
  const r = boundingRect(pts);
  const k = Math.min(1, Math.sqrt(outlineArea(pts) / Math.max(1e-6, r.w * r.h)));
  const w = (r.w * k) / 2;
  const h = (r.h * k) / 2;
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  const rect = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([u, v]) => [r.cx + u * c - v * s, r.cy + u * s + v * c]);
  return { pts: rect, angle: gridAngle(rect).angle, rect: true };
}

// After turning: sides that are nearly level made level, nearly upright made upright.
function snapSquare(pts) {
  const out = pts.map(p => p.slice());
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      const b = out[(i + 1) % out.length];
      if (Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])) a[1] = b[1] = (a[1] + b[1]) / 2;
      else a[0] = b[0] = (a[0] + b[0]) / 2;
    }
  }
  return out;
}

// ---------- building the town ----------

const AREA_TILES = { water: T.WATER, paved: T.PAVED, court: T.COURT, farm: T.PADDY, sand: T.DIRT };
const AREA_ZONES = { park: 1, wood: 2, cemetery: 3 };
const ROAD_SURFACE = { 1: T.ROAD, 2: T.PAVED, 3: T.DIRT };

// Builds a fresh town. homeIndex is the building you live in (-1 while you are still choosing).
function buildTownFromData(data, homeIndex = -1) {
  const S = data.size;
  const map = new TownMap(S, S);
  map.town = data;
  const rng = mulberry32(hashString(data.id));
  const str = i => (i >= 0 ? data.strings[i] : null);
  const tiles = map.tiles;
  tiles.fill(T.GRASS);

  // Ground: parks, plazas and parking, ponds. Big areas first, so smaller ones inside them win.
  for (const a of data.areas) {
    const tile = AREA_TILES[a[0]];
    const zone = AREA_ZONES[a[0]] || 0;
    fillPolygon(S, pairsOf(a, 1), (x, y) => {
      const k = y * S + x;
      if (tile !== undefined) tiles[k] = tile;
      if (zone) map.zone[k] = zone;
    });
  }

  // Rivers and streams.
  for (const w of data.waters) {
    const pts = pairsOf(w, 1);
    map.waters.push({ width: w[0], pts });
    strokeLine(S, pts, w[0], (x, y) => { tiles[y * S + x] = T.WATER; });
  }

  // Streets, narrow ones first so the wide ones win where they meet. Streets cross water as bridges.
  map.roads = data.roads.map(r => {
    const pts = pairsOf(r, 3);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const m = r[1] / 2 + 1;
    return { surface: r[0], width: r[1], name: str(r[2]), pts, bb: { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m } };
  });
  const order = map.roads.map((r, i) => i).sort((a, b) => map.roads[a].width - map.roads[b].width);
  for (const i of order) {
    const r = map.roads[i];
    const t = ROAD_SURFACE[r.surface] ?? T.ROAD;
    strokeLine(S, r.pts, r.width, (x, y) => {
      const k = y * S + x;
      if (t === T.DIRT && (tiles[k] === T.ROAD || tiles[k] === T.PAVED)) return;
      tiles[k] = t;
      if (r.name || map.roadAt[k] < 0) map.roadAt[k] = i;
    });
  }

  // The edge of the map: thick growth, and a roadblock across every street that leaves town.
  const inBorder = (x, y) => x < BORDER || y < BORDER || x >= S - BORDER || y >= S - BORDER;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (!inBorder(x, y)) continue;
      const k = y * S + x;
      const t = tiles[k];
      const ring = Math.min(x, y, S - 1 - x, S - 1 - y);
      if (t === T.ROAD || t === T.PAVED || t === T.DIRT) {
        if (ring === BORDER - 1) tiles[k] = T.BARRIER;
      } else if (t !== T.WATER) {
        tiles[k] = T.JUNGLE;
      }
    }
  }

  // Buildings: every tile inside the outline belongs to it; the outermost ring becomes wall.
  // A building set at an angle to the grid would come out with stepped walls and a cramped inside,
  // so it is turned about its own middle until its sides run along the grid: if it then fits as
  // well as it did (no more street, water or neighbour under it), a little smaller if need be.
  const outlines = data.buildings.map(raw => pairsOf(raw, 3));
  // The streets as they are drawn, curbs and a little room included: no building goes on them.
  const onRoad = new Uint8Array(S * S);
  for (const r of map.roads) strokeLine(S, r.pts, r.width + 1.8, (x, y) => { onRoad[y * S + x] = 1; });
  map.offRoad = 0; // buildings moved or cut back off a street
  const firstOwner = new Int32Array(S * S).fill(-1);
  outlines.forEach((pts, i) => fillPolygon(S, pts, (x, y) => {
    const k = y * S + x;
    if (firstOwner[k] === -1) firstOwner[k] = i;
  }));
  // How badly an outline fits: road (tiles on a street, never allowed) and bad (water, the edge,
  // a neighbour, other hard ground: a little more of it than before is fine).
  const misfit = (pts, i) => {
    let bad = 0;
    let road = 0;
    let n = 0;
    fillPolygon(S, pts, (x, y) => {
      n++;
      const k = y * S + x;
      const t = tiles[k];
      if (onRoad[k]) road++;
      else if (inBorder(x, y) || map.bld[k] !== -1 || (firstOwner[k] > i)
        || t === T.ROAD || t === T.PAVED || t === T.DIRT || t === T.WATER || t === T.BARRIER) bad++;
    });
    return { bad, road, n };
  };
  // Small steps to slide a building off a street, nearest first.
  const SLIDES = [];
  for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) if (ox || oy) SLIDES.push([ox, oy]);
  SLIDES.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
  // Every building goes on square to the grid (see squaredOutline), as big as it can be without
  // spreading over more street or a neighbour than it did.
  map.squared = 0;
  map.rected = 0;
  for (const raw of data.buildings) {
    const type = BUILDING_TYPES[raw[0]] ? raw[0] : 'house';
    const id = map.buildings.length;
    const own = [];
    const before = misfit(outlines[id], id);
    const sq = squaredOutline(outlines[id]);
    let pts = sq.pts;
    let best = null;
    // Nothing on a street; a sliver more over a neighbour's edge than before is fine: a step-free
    // building is worth it.
    const fits = m => m.road === 0 && m.bad <= before.bad + Math.max(2, m.n * 0.03);
    const worse = (a, b) => (a.road - b.road) * 4 + (a.bad - b.bad);
    let moved = false;
    search: for (const scale of [1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58, 0.52]) {
      const turned = snapSquare(turnOutline(sq.pts, -sq.angle, scale));
      const after = misfit(turned, id);
      if (after.n < 4) break;
      if (fits(after)) {
        best = turned;
        break;
      }
      if (after.road) {
        // Slide it off the street by a step or two.
        for (const [ox, oy] of SLIDES) {
          const slid = turned.map(([x, y]) => [x + ox, y + oy]);
          const m = misfit(slid, id);
          if (fits(m)) {
            best = slid;
            moved = true;
            break search;
          }
        }
      }
      if (!best || worse(after, best.fit) < 0) best = Object.assign(turned, { fit: after });
    }
    if (best) {
      pts = best;
      map.squared++;
      if (sq.rect) map.rected++;
      if (moved || before.road) map.offRoad++;
    }
    // A gap of at least one tile from any other building: houses that are not joined do not touch.
    fillPolygon(S, pts, (x, y) => {
      if (inBorder(x, y)) return;
      const k = y * S + x;
      if (map.bld[k] !== -1 || onRoad[k]) return; // never on a street, even if nothing fit
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const o = map.bld[k + dy * S + dx];
          if (o !== -1 && o !== id) return;
        }
      }
      map.bld[k] = id;
      own.push(k);
    });
    map.buildings.push({
      id, type, signText: str(raw[1]), name: str(raw[2]), floor: BUILDING_TYPES[type].floor,
      tiles: own, floors: [], doors: [], windows: [], sign: null, solid: false, canHome: false,
      homePlan: null, spawn: null, x0: 0, y0: 0, x1: 0, y1: 0, cx: 0, cy: 0,
    });
  }
  for (const b of map.buildings) shapeBuilding(map, b);
  for (const b of map.buildings) if (!b.solid) addOpenings(map, b, rng);
  // Rooms: houses, the police station, the jail, the fire station.
  for (const b of map.buildings) if (!b.solid) planRooms(map, b, rng);

  // Which houses could be home, and where the bed would go.
  for (const b of map.buildings) {
    if (b.type !== 'house' || b.solid || !b.doors.length) continue;
    const n = (b.floorsBefore || b.floors).length;
    if (n < 16 || n > 260) continue;
    if (b.cx < 30 || b.cy < 30 || b.cx > S - 30 || b.cy > S - 30) continue;
    b.homePlan = planHome(map, b);
    if (!b.homePlan && b.made && b.made.walls.length) {
      revertRooms(map, b); // no room for your bed and the rest with the inside walls up
      b.homePlan = planHome(map, b);
    }
    b.canHome = !!b.homePlan;
  }

  addVehicles(map, rng);

  // Furniture: home first, then shelves, stalls and cabinets everywhere else.
  for (const b of map.buildings) {
    if (b.solid) continue;
    if (b.id === homeIndex && b.homePlan) {
      furnishHome(map, b);
      furnishRooms(map, b, rng, true);
      continue;
    }
    if (b.rooms) {
      furnishRooms(map, b, rng, false);
      continue;
    }
    if (b.type === 'market') gridFurniture(map, b, 'stall', 5, 4, true, 18);
    else if (b.type === 'chapel') gridFurniture(map, b, 'pew', 4, 2, false, 40);
    else if (b.type === 'school') gridFurniture(map, b, 'desk', 3, 3, false, 40, 1);
    autoContainers(map, b, rng);
    if (b.type === 'house' && b.floors.length > 30) placeTable(map, b);
  }

  addCemetery(map, rng);
  addTrees(map, data, rng);
  addDecor(map, rng);
  return map;
}

function shapeBuilding(map, b) {
  const S = map.w;
  if (!b.tiles.length) {
    b.solid = true;
    return;
  }
  let x0 = S, y0 = S, x1 = 0, y1 = 0, sx = 0, sy = 0;
  for (const k of b.tiles) {
    const x = k % S;
    const y = (k / S) | 0;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
    sx += x + 0.5;
    sy += y + 0.5;
    let edge = false;
    for (let dy = -1; dy <= 1 && !edge; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= S || ny >= S || map.bld[ny * S + nx] !== b.id) {
          edge = true;
          break;
        }
      }
    }
    map.tiles[k] = edge ? T.WALL : T.FLOOR;
    if (!edge) b.floors.push(k);
  }
  Object.assign(b, { x0, y0, x1, y1, cx: sx / b.tiles.length, cy: sy / b.tiles.length });
  if (b.floors.length < 4) {
    for (const k of b.floors) map.tiles[k] = T.WALL;
    b.floors = [];
    b.solid = true;
  }
}

// Wall tiles that could hold a door or window: floor of this building on one side, outside on the other.
function openingSpots(map, b) {
  const S = map.w;
  const out = [];
  for (const k of b.tiles) {
    if (map.tiles[k] !== T.WALL) continue;
    const x = k % S;
    const y = (k / S) | 0;
    for (const [dx, dy] of DIRS4) {
      const ik = (y - dy) * S + (x - dx);
      const ok = (y + dy) * S + (x + dx);
      if (map.tiles[ik] !== T.FLOOR || map.bld[ik] !== b.id || map.bld[ok] !== -1) continue;
      const ot = map.tiles[ok];
      const pa = (y + dx) * S + (x + dy);
      const pb = (y - dx) * S + (x - dy);
      const straight = map.bld[pa] === b.id && map.tiles[pa] === T.WALL && map.bld[pb] === b.id && map.tiles[pb] === T.WALL;
      const o2 = map.get(x + 2 * dx, y + 2 * dy);
      const room = GROUND.has(o2) && map.bld[map.idx(x + 2 * dx, y + 2 * dy)] === -1;
      out.push({ x, y, nx: dx, ny: dy, ground: GROUND.has(ot), water: ot === T.WATER, straight, room });
    }
  }
  return out;
}

// How many steps out from a door to the nearest street.
function streetDistance(map, x, y, dx, dy) {
  for (let i = 1; i <= 14; i++) {
    const t = map.get(x + dx * i, y + dy * i);
    if (t === T.ROAD || t === T.PAVED) return i;
    if (t === T.WALL || t === T.WATER || t === T.JUNGLE) return 20 + i;
  }
  return 18;
}

function addOpening(map, b, kind, s) {
  const o = new Opening(kind, s.x, s.y, b.id, s.nx, s.ny);
  map.set(s.x, s.y, kind === 'door' ? T.DOOR : T.WINDOW);
  map.openings.set(map.idx(s.x, s.y), o);
  (kind === 'door' ? b.doors : b.windows).push(o);
  return o;
}

function addOpenings(map, b, rng) {
  const spots = openingSpots(map, b);
  let doorSpots = spots.filter(s => s.ground && s.straight && s.room);
  if (!doorSpots.length) doorSpots = spots.filter(s => s.ground);
  if (!doorSpots.length) {
    // Boxed in on every side by its neighbours: nobody gets in or out.
    for (const k of b.floors) map.tiles[k] = T.WALL;
    b.floors = [];
    b.solid = true;
    return;
  }
  for (const s of doorSpots) s.score = streetDistance(map, s.x, s.y, s.nx, s.ny) + rng() * 1.5;
  doorSpots.sort((a, c) => a.score - c.score);
  addOpening(map, b, 'door', doorSpots[0]);
  if (b.floors.length > 160) {
    const first = doorSpots[0];
    const second = doorSpots.find(s => Math.abs(s.x - first.x) + Math.abs(s.y - first.y) >= 8 && s.score < 18);
    if (second) addOpening(map, b, 'door', second);
  }

  const near = (s, list, r) => list.some(o => Math.max(Math.abs(o.x - s.x), Math.abs(o.y - s.y)) <= r);
  for (const s of shuffle(rng, spots.filter(sp => sp.straight && (sp.ground || sp.water)))) {
    if (map.get(s.x, s.y) !== T.WALL || rng() < 0.2) continue;
    if (near(s, b.doors, 2) || near(s, b.windows, 2)) continue;
    addOpening(map, b, 'window', s);
  }

  if (b.signText) {
    const d = b.doors[0];
    b.sign = { text: b.signText, x: (b.x0 + b.x1 + 1) / 2, y: d.ny > 0 ? b.y1 + 1.32 : b.y0 - 0.32 };
  }
}

// ---------- furniture ----------

function placeFurniture(map, buildingId, f) {
  const item = {
    id: map.furniture.length, x: f.x, y: f.y, w: f.w || 1, h: f.h || 1, kind: f.kind,
    container: !!f.container, fixed: f.fixed || null, items: [], searched: false, building: buildingId,
  };
  const b = map.buildings[buildingId];
  if (b) (b.furn || (b.furn = [])).push(item.id);
  for (let y = item.y; y < item.y + item.h; y++) {
    for (let x = item.x; x < item.x + item.w; x++) {
      map.set(x, y, T.FURN);
      map.furnAt[map.idx(x, y)] = item.id;
    }
  }
  map.furniture.push(item);
  return item;
}

function nearFurniture(map, x, y, r) {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) if (map.get(x + dx, y + dy) === T.FURN) return true;
  }
  return false;
}

// The tiles just inside each door, which must stay clear.
function doorFronts(b) {
  return b.doors.map(d => ({ x: d.x - d.nx, y: d.y - d.ny }));
}

function farFrom(points, x, y, r) {
  return points.every(p => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) > r);
}

function isFreeFloor(map, b, x, y) {
  return map.get(x, y) === T.FLOOR && map.bld[map.idx(x, y)] === b.id;
}

function wallBeside(map, x, y) {
  return DIRS4.some(([dx, dy]) => map.get(x + dx, y + dy) === T.WALL);
}

function openingBeside(map, x, y) {
  return DIRS4.some(([dx, dy]) => {
    const t = map.get(x + dx, y + dy);
    return t === T.DOOR || t === T.WINDOW;
  });
}

// Floor tiles you can still walk to from the doors, if the given tiles were blocked.
function reachableFloor(map, b, blocked) {
  const S = map.w;
  const block = new Set(blocked.map(([x, y]) => y * S + x));
  const seen = new Set();
  const queue = [];
  for (const f of doorFronts(b)) {
    const k = f.y * S + f.x;
    if (!block.has(k) && isFreeFloor(map, b, f.x, f.y)) {
      seen.add(k);
      queue.push(k);
    }
  }
  while (queue.length) {
    const k = queue.pop();
    const x = k % S;
    const y = (k / S) | 0;
    for (const [dx, dy] of DIRS4) {
      const n = (y + dy) * S + (x + dx);
      if (seen.has(n) || block.has(n) || !isFreeFloor(map, b, x + dx, y + dy)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return seen;
}

// Where your bed, the cabinet, a table and you would go if this house were home. Null if it won't fit.
function planHome(map, b) {
  const S = map.w;
  const fronts = doorFronts(b);
  const free = (x, y) => isFreeFloor(map, b, x, y);
  let bed = null;
  let best = -Infinity;
  for (const k of b.floors) {
    const x = k % S;
    const y = (k / S) | 0;
    if (!free(x, y) || !free(x + 1, y)) continue;
    if (!wallBeside(map, x, y) && !wallBeside(map, x + 1, y)) continue;
    if (openingBeside(map, x, y) || openingBeside(map, x + 1, y)) continue;
    if (!farFrom(fronts, x, y, 1) || !farFrom(fronts, x + 1, y, 1)) continue;
    if (!(free(x, y - 1) && free(x + 1, y - 1)) && !(free(x, y + 1) && free(x + 1, y + 1))) continue;
    // In a bedroom if there is one; never in the bathroom or the kitchen.
    const room = map.roomAtTile(x, y);
    const fit = !room ? 0 : room.kind === 'bedroom' || room.kind === 'studio' ? 1000
      : room.kind === 'bath' || room.kind === 'kitchen' ? -1000 : 0;
    const d = Math.min(...fronts.map(f => Math.abs(f.x - x) + Math.abs(f.y - y))) + fit;
    if (d > best) {
      best = d;
      bed = { x, y };
    }
  }
  if (!bed) return null;
  const used = [[bed.x, bed.y], [bed.x + 1, bed.y]];
  const clearOf = (x, y, r) => used.every(([ux, uy]) => Math.max(Math.abs(ux - x), Math.abs(uy - y)) > r);
  const reaches = (reach, x, y, w) => {
    for (let i = 0; i < w; i++) {
      if (DIRS4.some(([dx, dy]) => reach.has((y + dy) * S + x + i + dx))) return true;
    }
    return false;
  };

  let cab = null;
  best = Infinity;
  for (const k of b.floors) {
    const x = k % S;
    const y = (k / S) | 0;
    if (!free(x, y) || !wallBeside(map, x, y) || openingBeside(map, x, y)) continue;
    if (!farFrom(fronts, x, y, 1) || !clearOf(x, y, 1)) continue;
    const d = Math.abs(x - bed.x) + Math.abs(y - bed.y);
    if (d < best) {
      best = d;
      cab = { x, y };
    }
  }
  if (!cab) return null;
  used.push([cab.x, cab.y]);
  let reach = reachableFloor(map, b, used);
  if (!reaches(reach, bed.x, bed.y, 2) || !reaches(reach, cab.x, cab.y, 1)) return null;

  let table = null;
  best = Infinity;
  for (const k of b.floors) {
    const x = k % S;
    const y = (k / S) | 0;
    let ok = free(x, y) && free(x + 1, y) && farFrom(fronts, x, y, 2) && farFrom(fronts, x + 1, y, 2) &&
      clearOf(x, y, 1) && clearOf(x + 1, y, 1);
    for (const [dx, dy] of DIRS4) {
      if (ok && (!free(x + dx, y + dy) || !free(x + 1 + dx, y + dy))) ok = false;
    }
    if (!ok) continue;
    const d = Math.hypot(x + 1 - b.cx, y + 0.5 - b.cy);
    if (d < best) {
      best = d;
      table = { x, y };
    }
  }
  if (table) {
    const withTable = reachableFloor(map, b, used.concat([[table.x, table.y], [table.x + 1, table.y]]));
    if (reaches(withTable, bed.x, bed.y, 2) && reaches(withTable, cab.x, cab.y, 1)) {
      used.push([table.x, table.y], [table.x + 1, table.y]);
      reach = withTable;
    } else {
      table = null;
    }
  }

  let spawn = null;
  best = Infinity;
  for (const k of reach) {
    const x = k % S;
    const y = (k / S) | 0;
    if (!clearOf(x, y, 0)) continue;
    const d = Math.abs(Math.hypot(x - bed.x - 0.5, y - bed.y) - 2);
    if (d < best) {
      best = d;
      spawn = { x: x + 0.5, y: y + 0.5 };
    }
  }
  if (!spawn) return null;
  return { bed, cab, table, spawn };
}

function furnishHome(map, b) {
  const plan = b.homePlan;
  b.type = 'home';
  b.floor = BUILDING_TYPES.home.floor;
  b.spawn = plan.spawn;
  map.homeBed = placeFurniture(map, b.id, { x: plan.bed.x, y: plan.bed.y, w: 2, kind: 'bed' });
  placeFurniture(map, b.id, { x: plan.cab.x, y: plan.cab.y, kind: 'cabinet', container: true, fixed: ['sardines', 'water'] });
  if (plan.table) placeFurniture(map, b.id, { x: plan.table.x, y: plan.table.y, w: 2, kind: 'table' });
  map.home = b;
}

// Shelves, cabinets and the like against the walls.
function autoContainers(map, b, rng) {
  const info = BUILDING_TYPES[b.type];
  if (!info.containers) return;
  const S = map.w;
  const fronts = doorFronts(b);
  const n = b.type === 'house'
    ? clamp(Math.round(b.floors.length / 22), 1, 4)
    : clamp(Math.round(info.containers * Math.sqrt(b.floors.length / 50)), 1, 12);
  const cands = [];
  for (const k of b.floors) {
    const x = k % S;
    const y = (k / S) | 0;
    if (map.tiles[k] !== T.FLOOR || !wallBeside(map, x, y) || openingBeside(map, x, y)) continue;
    if (!farFrom(fronts, x, y, 1)) continue;
    cands.push({ x, y });
  }
  shuffle(rng, cands);
  let placed = 0;
  for (const c of cands) {
    if (placed >= n) break;
    if (nearFurniture(map, c.x, c.y, 1)) continue;
    const kind = info.kinds[Math.floor(rng() * info.kinds.length)];
    placeFurniture(map, b.id, { x: c.x, y: c.y, kind, container: true });
    placed++;
  }
}

// Rows of stalls, pews or desks in the open middle of a big room.
function gridFurniture(map, b, kind, stepX, stepY, container, cap, w = 2) {
  const S = map.w;
  const fronts = doorFronts(b);
  let placed = 0;
  for (const k of b.floors) {
    if (placed >= cap) break;
    const x = k % S;
    const y = (k / S) | 0;
    if ((x - b.x0) % stepX !== 2 || (y - b.y0) % stepY !== 2) continue;
    let ok = true;
    for (let dy = -1; dy <= 1 && ok; dy++) {
      for (let dx = -1; dx <= w && ok; dx++) if (!isFreeFloor(map, b, x + dx, y + dy)) ok = false;
    }
    if (!ok || !farFrom(fronts, x, y, 2) || !farFrom(fronts, x + w - 1, y, 2)) continue;
    placeFurniture(map, b.id, { x, y, w, kind, container });
    placed++;
  }
}

function placeTable(map, b) {
  const S = map.w;
  const fronts = doorFronts(b);
  const spots = b.floors.map(k => ({ x: k % S, y: (k / S) | 0 }))
    .sort((p, q) => Math.hypot(p.x - b.cx, p.y - b.cy) - Math.hypot(q.x - b.cx, q.y - b.cy));
  for (const { x, y } of spots) {
    let ok = farFrom(fronts, x, y, 2) && farFrom(fronts, x + 1, y, 2);
    for (let dy = -1; dy <= 1 && ok; dy++) {
      for (let dx = -1; dx <= 2 && ok; dx++) if (!isFreeFloor(map, b, x + dx, y + dy)) ok = false;
    }
    if (!ok) continue;
    placeFurniture(map, b.id, { x, y, w: 2, kind: 'table' });
    return;
  }
}

// ---------- the street: parked jeepneys and tricycles ----------

const JEEPNEY_COLORS = [['#c23b2a', '#f2c230'], ['#2a6fb3', '#e94e3c'], ['#3f8f4a', '#f2f2f2'], ['#7a3fa0', '#f2c230'], ['#d8d8d0', '#2a6fb3']];
const CAR_COLORS = [['#d9d9d4', '#2c2f33'], ['#a61f24', '#2c2f33'], ['#2f3a48', '#c9cfd6'], ['#8c9399', '#2c2f33'], ['#e7e2d4', '#7a1f1f'], ['#1d1f22', '#c9cfd6']];
const TRIKE_COLORS = [['#2f8f5a', '#f2f2f2'], ['#d0a030', '#3a3a3a'], ['#2a5ea8', '#f2f2f2'], ['#c23b2a', '#f2f2f2'], ['#3a3a3a', '#d0a030']];

function vehicleFits(map, x, y, w, h) {
  for (let yy = y - 1; yy <= y + h; yy++) {
    for (let xx = x - 1; xx <= x + w; xx++) {
      const t = map.get(xx, yy);
      const inside = xx >= x && xx < x + w && yy >= y && yy < y + h;
      if (inside && (t !== T.ROAD || map.bld[map.idx(xx, yy)] !== -1)) return false;
      if (!inside && (t === T.VEHICLE || t === T.DOOR || t === T.BARRIER || t === T.JUNGLE)) return false;
    }
  }
  return true;
}

function addVehicles(map, rng) {
  for (const r of map.roads) {
    if (r.surface !== 1 || r.width < 6) continue;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [ax, ay] = r.pts[i];
      const [bx, by] = r.pts[i + 1];
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 16) continue;
      const ux = (bx - ax) / L;
      const uy = (by - ay) / L;
      const horiz = Math.abs(uy) < 0.12;
      const vert = Math.abs(ux) < 0.12;
      if (!horiz && !vert) continue;
      for (let t = 8; t < L - 8; t += 9 + rng() * 22) {
        if (rng() > 0.4 || map.vehicles.length >= 80) continue;
        const roll = rng();
        const kind = r.width >= 8
          ? (roll < 0.45 ? 'jeepney' : roll < 0.75 ? 'car' : 'tricycle')
          : (roll < 0.15 ? 'jeepney' : roll < 0.45 ? 'car' : 'tricycle');
        const len = kind === 'jeepney' ? 5 : kind === 'car' ? 4 : 2;
        const thick = kind === 'tricycle' ? 1 : 2;
        const side = rng() < 0.5 ? -1 : 1;
        const off = r.width / 2 - thick / 2 - 0.5;
        const cx = ax + ux * t - uy * off * side;
        const cy = ay + uy * t + ux * off * side;
        const w = horiz ? len : thick;
        const h = horiz ? thick : len;
        const x = Math.round(cx - w / 2);
        const y = Math.round(cy - h / 2);
        if (!vehicleFits(map, x, y, w, h)) continue;
        const palette = kind === 'jeepney' ? JEEPNEY_COLORS : kind === 'car' ? CAR_COLORS : TRIKE_COLORS;
        const [color, accent] = palette[Math.floor(rng() * palette.length)];
        const flip = rng() < 0.5;
        const v = {
          id: map.vehicles.length, kind, color, accent,
          cx: x + w / 2, cy: y + h / 2,
          angle: (flip ? 0 : Math.PI) + (vert ? Math.PI / 2 : 0), // the way its nose points
          speed: 0, steer: 0, running: false, braking: false, noiseT: 0,
          hp: VEHICLE_TYPES[kind].hp,
          fuel: rng() < 0.2 ? 0 : 0.12 + rng() * 0.5, // some were run dry in the first days
          tiles: null,
        };
        map.vehicles.push(v);
        parkVehicle(map, v);
      }
    }
  }
}

// The tiles a vehicle's body covers, by tile centre.
function vehicleTiles(v) {
  const def = VEHICLE_TYPES[v.kind];
  const c = Math.cos(v.angle);
  const s = Math.sin(v.angle);
  const hl = def.len / 2;
  const hw = def.wid / 2;
  const R = Math.hypot(hl, hw);
  const out = [];
  for (let y = Math.floor(v.cy - R); y <= Math.floor(v.cy + R); y++) {
    for (let x = Math.floor(v.cx - R); x <= Math.floor(v.cx + R); x++) {
      const dx = x + 0.5 - v.cx;
      const dy = y + 0.5 - v.cy;
      if (Math.abs(dx * c + dy * s) < hl && Math.abs(-dx * s + dy * c) < hw) out.push([x, y]);
    }
  }
  return out;
}

// A parked vehicle is solid: people walk around it and bullets stop in it.
function parkVehicle(map, v) {
  v.tiles = [];
  for (const [x, y] of vehicleTiles(v)) {
    const t = map.get(x, y);
    if (!GROUND.has(t) || map.bld[map.idx(x, y)] >= 0) continue;
    const k = map.idx(x, y);
    map.under[k] = t;
    map.tiles[k] = T.VEHICLE;
    v.tiles.push(k);
  }
}

// Driving off: the ground underneath is open again.
function unparkVehicle(map, v) {
  if (!v.tiles) return;
  for (const k of v.tiles) if (map.tiles[k] === T.VEHICLE) map.tiles[k] = map.under[k];
  v.tiles = null;
}

// ---------- green things ----------

function addCemetery(map, rng) {
  const S = map.w;
  for (let y = BORDER; y < S - BORDER; y++) {
    for (let x = BORDER; x < S - BORDER; x++) {
      const k = y * S + x;
      if (map.zone[k] !== 3 || x % 3 || y % 2 || rng() > 0.85) continue;
      if (map.tiles[k] !== T.GRASS || DIRS4.some(([dx, dy]) => map.get(x + dx, y + dy) !== T.GRASS)) continue;
      placeFurniture(map, -1, { x, y, kind: 'tomb' });
    }
  }
}

function plantTree(map, rng, x, y) {
  map.set(x, y, T.TREE);
  const t = {
    x: x + 0.5, y: y + 0.5,
    cx: x + 0.5 + (rng() - 0.5) * 0.5, cy: y + 0.5 + (rng() - 0.5) * 0.5,
    size: 0.95 + rng() * 0.35, rot: rng() * Math.PI * 2, variant: randInt(rng, 0, 2), seed: rng() * 10,
  };
  map.trees.push(t);
  const key = Math.floor(t.cx / TREE_CELL) * 4096 + Math.floor(t.cy / TREE_CELL);
  if (!map.treeCells.has(key)) map.treeCells.set(key, []);
  map.treeCells.get(key).push(t);
}

function addTrees(map, data, rng) {
  const S = map.w;
  const roomy = t => t === T.GRASS || t === T.JUNGLE || t === T.PADDY;
  const clearAround = (x, y, r) => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) if (!roomy(map.get(x + dx, y + dy))) return false;
    }
    return true;
  };
  // Trees on the map first, then coconut palms scattered on open ground.
  for (let i = 0; i + 1 < data.trees.length; i += 2) {
    const x = Math.floor(data.trees[i]);
    const y = Math.floor(data.trees[i + 1]);
    if (map.get(x, y) === T.GRASS && map.bld[map.idx(x, y)] === -1 && clearAround(x, y, 1)) plantTree(map, rng, x, y);
  }
  const chance = [0.012, 0.05, 0.16, 0.008];
  for (let y = BORDER; y < S - BORDER; y++) {
    for (let x = BORDER; x < S - BORDER; x++) {
      const k = y * S + x;
      if (map.tiles[k] !== T.GRASS || map.bld[k] !== -1) continue;
      if (rng() > (chance[map.zone[k]] || 0.012)) continue;
      if (clearAround(x, y, 2)) plantTree(map, rng, x, y);
    }
  }
}

function addDecor(map, rng) {
  const S = map.w;
  for (let y = BORDER; y < S - BORDER; y++) {
    for (let x = BORDER; x < S - BORDER; x++) {
      const k = y * S + x;
      if (map.tiles[k] !== T.GRASS || map.bld[k] !== -1 || rng() > 0.025) continue;
      const roll = rng();
      const kind = roll < 0.4 ? 'banana' : roll < 0.7 ? 'hibiscus' : 'flowers';
      map.decor.push({ x: x + 0.2 + rng() * 0.6, y: y + 0.2 + rng() * 0.6, kind, rot: rng() * Math.PI * 2, seed: rng() });
    }
  }
}

// ---------- picking a home ----------

// Where a run starts: any house people live in, within 400 m of the town centre.
function randomHomeIndex(map) {
  const list = map.buildings.filter(b => b.canHome && Math.hypot(b.cx - map.w / 2, b.cy - map.h / 2) < 400);
  if (!list.length) return defaultHomeIndex(map);
  return list[Math.floor(Math.random() * list.length)].id;
}

// A good first home: a house a couple of blocks from the town centre.
function defaultHomeIndex(map) {
  let best = -1;
  let bestD = Infinity;
  for (const b of map.buildings) {
    if (!b.canHome) continue;
    const d = Math.abs(Math.hypot(b.cx - map.w / 2, b.cy - map.h / 2) - 140);
    if (d < bestD) {
      bestD = d;
      best = b.id;
    }
  }
  return best;
}

// Fill every container with random loot for a new run.
function stockLoot(map, rng) {
  for (const f of map.furniture) {
    if (!f.container) continue;
    f.searched = false;
    if (f.fixed) {
      f.items = f.fixed.slice();
      continue;
    }
    const b = map.buildings[f.building];
    const loot = (f.loot && LOOT[f.loot]) || LOOT[b.signText === 'POLICE' ? 'police' : b.signText === 'BANK' ? 'bank' : b.type] || LOOT.house;
    const rolls = randInt(rng, loot.rolls[0], loot.rolls[1]);
    f.items = [];
    for (let i = 0; i < rolls; i++) {
      const item = pickWeighted(rng, loot.table);
      if (item) f.items.push(item);
    }
  }
  // The police station's gun lockers are never empty.
  for (const b of map.buildings) {
    if (b.signText !== 'POLICE') continue;
    const all = map.furniture.filter(f => f.container && f.building === b.id);
    const guns = all.filter(f => f.kind === 'gunlocker');
    const boxes = guns.length ? guns : all;
    if (!boxes.length) continue;
    boxes[0].items.push('pistol', 'rounds', 'rounds');
    boxes[1 % boxes.length].items.push('shotgun', 'shells', 'shells');
  }
}
