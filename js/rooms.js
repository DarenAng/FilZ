'use strict';
// Rooms. Houses are split into a living room, kitchen, dining room, bathroom and bedrooms (a small
// house gets fewer); the police station and the jail get a front desk, offices, holding cells, a
// locker room and an armory; the fire station an engine bay with its fire truck, crew quarters and
// a bathroom; the hospital a reception, exam room, dispensary, ward, operating room and bathroom;
// a clinic a waiting room, exam room and dispensary; a pharmacy a shop floor with its counter at the
// back, a stockroom and a bathroom. Inside walls are ordinary wall tiles with an open doorway in each, so moving, seeing
// and hearing work as they do everywhere else. Then each room is furnished, and nothing is placed
// that would shut off any part of the floor or any piece of furniture.

const ROOM_INFO = {
  studio:  { label: 'Main room',     floor: 'wood' },
  main:    { label: 'Living room',   floor: 'wood' }, // living room and kitchen in one
  living:  { label: 'Living room',   floor: 'wood' },
  kitchen: { label: 'Kitchen',       floor: 'tile' },
  dining:  { label: 'Dining room',   floor: 'tile' },
  bath:    { label: 'Bathroom',      floor: 'bath' },
  bedroom: { label: 'Bedroom',       floor: 'wood' },
  lobby:   { label: 'Front desk',    floor: 'tile' },
  office:  { label: 'Office',        floor: 'carpet' },
  cells:   { label: 'Holding cells', floor: 'concrete' },
  lockers: { label: 'Locker room',   floor: 'tile' },
  armory:  { label: 'Armory',        floor: 'concrete' },
  bay:     { label: 'Engine bay',    floor: 'concrete' },
  crew:    { label: 'Crew quarters', floor: 'wood' },
  reception:  { label: 'Reception',      floor: 'tile' },
  waiting:    { label: 'Waiting room',   floor: 'tile' },
  exam:       { label: 'Exam room',      floor: 'clinic' },
  dispensary: { label: 'Dispensary',     floor: 'clinic' },
  ward:       { label: 'Ward',           floor: 'clinic' },
  surgery:    { label: 'Operating room', floor: 'clinic' },
  shopfloor:  { label: 'Shop floor',     floor: 'tile' },
  stockroom:  { label: 'Stockroom',      floor: 'concrete' },
};

// How each kind of building is split. Side a of a split is the one toward the way in.
// frac: side a's share of the floor. min: with less floor than this the split is skipped and the
// whole space becomes `or`.
const HOUSE_PLANS = [
  [24, 'studio'],
  [50, { frac: 0.58, or: 'studio', a: 'main', b: { frac: 0.66, min: 15, or: 'bedroom', a: 'bedroom', b: 'bath' } }],
  [100, { frac: 0.56, or: 'studio',
    a: { frac: 0.55, min: 26, or: 'main', a: 'living', b: 'kitchen' },
    b: { frac: 0.68, min: 14, or: 'bedroom', a: 'bedroom', b: 'bath' } }],
  [Infinity, { frac: 0.55, or: 'studio',
    a: { frac: 0.5, min: 40, or: 'main', a: 'living', b: { frac: 0.5, min: 26, or: 'kitchen', a: 'dining', b: 'kitchen' } },
    b: { frac: 0.62, min: 30, or: 'bedroom', a: 'bedroom', b: { frac: 0.62, min: 16, or: 'bedroom', a: 'bedroom', b: 'bath' } } }],
];
const POLICE_PLAN = { frac: 0.42, or: 'lobby',
  a: { frac: 0.45, min: 40, or: 'lobby', a: 'lobby', b: { frac: 0.5, min: 30, or: 'office', a: 'office', b: 'office' } },
  b: { frac: 0.55, min: 50, or: 'cells', a: 'cells', b: { frac: 0.5, min: 24, or: 'armory', a: 'lockers', b: 'armory' } } };
const JAIL_PLAN = { frac: 0.36, min: 40, or: 'cells', a: 'office', b: 'cells' };
const FIRE_PLAN = { frac: 0.55, min: 40, or: 'bay', a: 'bay', b: { frac: 0.66, min: 14, or: 'crew', a: 'crew', b: 'bath' } };

const HOSPITAL_PLAN = { frac: 0.4, or: 'reception',
  a: { frac: 0.55, min: 40, or: 'reception', a: 'reception', b: { frac: 0.5, min: 24, or: 'exam', a: 'exam', b: 'dispensary' } },
  b: { frac: 0.6, min: 60, or: 'ward', a: 'ward', b: { frac: 0.42, min: 24, or: 'surgery', a: 'bath', b: 'surgery' } } };
const CLINIC_PLAN = { frac: 0.5, min: 36, or: 'exam', a: 'waiting', b: { frac: 0.62, min: 18, or: 'exam', a: 'exam', b: 'dispensary' } };
const PHARMACY_PLAN = { frac: 0.68, min: 50, or: 'shopfloor', a: 'shopfloor',
  b: { frac: 0.68, min: 24, or: 'stockroom', a: 'stockroom', b: 'bath' } };

function roomPlan(b) {
  if (b.type === 'health') return b.signText === 'HOSPITAL' && b.floors.length >= 200 ? HOSPITAL_PLAN : CLINIC_PLAN;
  if (b.type === 'pharmacy') return PHARMACY_PLAN;
  if (b.signText === 'POLICE') return b.floors.length >= 200 ? POLICE_PLAN : JAIL_PLAN;
  if (b.signText === 'JAIL') return JAIL_PLAN;
  if (b.signText === 'FIRE STATION') return FIRE_PLAN;
  if (b.type !== 'house') return null;
  for (const [max, plan] of HOUSE_PLANS) if (b.floors.length < max) return plan;
  return null;
}

// What goes in each room, most important first: [kind, w, h, where, loot, extra].
// where: 'wall' (its back against a wall), 'mid' (out in the room) or 'back' (a counter: one step out from
// the wall furthest from the way in, with room behind it to stand). With a loot table it can be searched.
const ROOM_FURNITURE = {
  studio:  [['bed', 2, 1, 'wall'], ['stove', 1, 1, 'wall'], ['sink', 1, 1, 'wall', 'kitchen'], ['table', 2, 1, 'mid'],
            ['cabinet', 1, 1, 'wall', 'living']],
  main:    [['sofa', 2, 1, 'wall'], ['tv', 1, 1, 'wall'], ['stove', 1, 1, 'wall'], ['sink', 1, 1, 'wall', 'kitchen'],
            ['ref', 1, 1, 'wall', 'kitchen'], ['dining', 2, 1, 'mid'], ['shelf', 1, 1, 'wall', 'living']],
  living:  [['sofa', 2, 1, 'wall'], ['tv', 1, 1, 'wall'], ['lowtable', 1, 1, 'mid'], ['shelf', 1, 1, 'wall', 'living']],
  kitchen: [['stove', 1, 1, 'wall'], ['sink', 1, 1, 'wall', 'kitchen'], ['ref', 1, 1, 'wall', 'kitchen'],
            ['dining', 2, 1, 'mid'], ['cabinet', 1, 1, 'wall', 'kitchen']],
  dining:  [['dining', 2, 1, 'mid'], ['cabinet', 1, 1, 'wall', 'kitchen']],
  bath:    [['toilet', 1, 1, 'wall'], ['basin', 1, 1, 'wall', 'bath'], ['drum', 1, 1, 'wall']],
  bedroom: [['bed', 2, 1, 'wall'], ['wardrobe', 1, 1, 'wall', 'wardrobe'], ['drawer', 1, 1, 'wall', 'bedroom']],
  lobby:   [['counter', 3, 1, 'mid', 'office', { alt: [[2, 1]] }], ['bench', 2, 1, 'wall'], ['bench', 2, 1, 'wall'],
            ['filing', 1, 1, 'wall', 'office']],
  office:  [['desk', 1, 1, 'mid', 'office'], ['desk', 1, 1, 'mid', 'office'], ['desk', 1, 1, 'mid', 'office'],
            ['filing', 1, 1, 'wall', 'office'], ['filing', 1, 1, 'wall', 'office']],
  cells:   [['cot', 2, 1, 'wall'], ['cot', 2, 1, 'wall'], ['bench', 2, 1, 'wall']], // when there is no room for barred cells
  cellsOut: [['desk', 1, 1, 'mid', 'office'], ['bench', 2, 1, 'wall'], ['bench', 2, 1, 'wall']], // in front of the cells
  lockers: [['locker', 1, 1, 'wall', 'lockers'], ['locker', 1, 1, 'wall', 'lockers'], ['locker', 1, 1, 'wall', 'lockers'],
            ['locker', 1, 1, 'wall', 'lockers'], ['bench', 2, 1, 'mid']],
  armory:  [['gunlocker', 1, 1, 'wall', 'armory'], ['gunlocker', 1, 1, 'wall', 'armory'], ['ammobox', 1, 1, 'wall', 'ammo'],
            ['ammobox', 1, 1, 'wall', 'ammo'], ['rack', 1, 1, 'wall', 'armory']],
  bay:     [['firetruck', 2, 5, 'mid', 'truck', { alt: [[2, 4]], fixed: ['axe', 'gascan', 'bandage'] }],
            ['gear', 1, 1, 'wall', 'fire'], ['gear', 1, 1, 'wall', 'fire'], ['hose', 1, 1, 'wall']],
  crew:    [['bunk', 2, 1, 'wall'], ['bunk', 2, 1, 'wall'], ['locker', 1, 1, 'wall', 'fire'], ['dining', 2, 1, 'mid'],
            ['stove', 1, 1, 'wall']],
  reception:  [['counter', 3, 1, 'back', 'clinic', { alt: [[2, 1]], keepBehind: true }], ['bench', 2, 1, 'wall'], ['bench', 2, 1, 'wall'],
               ['bench', 2, 1, 'wall'], ['wheelchair', 1, 1, 'wall'], ['filing', 1, 1, 'wall', 'office']],
  waiting:    [['counter', 2, 1, 'back', 'clinic', { keepBehind: true }], ['bench', 2, 1, 'wall'], ['bench', 2, 1, 'wall'], ['wheelchair', 1, 1, 'wall']],
  exam:       [['exambed', 2, 1, 'wall'], ['medcab', 1, 1, 'wall', 'medical'], ['desk', 1, 1, 'mid', 'clinic'],
               ['sink', 1, 1, 'wall'], ['ivstand', 1, 1, 'wall']],
  dispensary: [['medshelf', 1, 1, 'wall', 'dispensary'], ['medshelf', 1, 1, 'wall', 'dispensary'], ['medfridge', 1, 1, 'wall', 'dispensary'],
               ['medshelf', 1, 1, 'wall', 'dispensary'], ['desk', 1, 1, 'mid', 'clinic']],
  ward:       [['hbed', 2, 1, 'wall'], ['hbed', 2, 1, 'wall'], ['hbed', 2, 1, 'wall'], ['bedside', 1, 1, 'wall', 'ward'],
               ['bedside', 1, 1, 'wall', 'ward']], // when the beds cannot go in rows
  wardOut:    [['desk', 1, 1, 'mid', 'clinic'], ['cart', 1, 1, 'wall', 'medical'], ['wheelchair', 1, 1, 'wall']],
  surgery:    [['optable', 2, 1, 'mid'], ['cart', 1, 1, 'wall', 'surgery'], ['monitor', 1, 1, 'wall'], ['medcab', 1, 1, 'wall', 'medical'],
               ['sink', 1, 1, 'wall']],
  shopfloor:  [['counter', 3, 1, 'back', 'pharmacy', { alt: [[2, 1]] }], ['medshelf', 1, 1, 'wall', 'pharmacy'],
               ['medshelf', 1, 1, 'wall', 'pharmacy'], ['aisle', 3, 1, 'mid', 'pharmacy', { alt: [[2, 1]], clear: true }],
               ['medshelf', 1, 1, 'wall', 'pharmacy'], ['aisle', 3, 1, 'mid', 'pharmacy', { alt: [[2, 1]], clear: true }],
               ['medshelf', 1, 1, 'wall', 'pharmacy']],
  stockroom:  [['medshelf', 1, 1, 'wall', 'dispensary'], ['stockbox', 1, 1, 'wall', 'pharmacy'], ['medfridge', 1, 1, 'wall', 'dispensary'],
               ['stockbox', 1, 1, 'wall', 'pharmacy'], ['medshelf', 1, 1, 'wall', 'dispensary']],
};

const RUG_COLORS = ['#8c3b32', '#2f5a6e', '#6b5a2e', '#4f6b3a', '#7a4a6b'];

// Scratch marks for flood fills: a stamp per pass instead of clearing an array.
const Marks = {
  a: null, b: null, sa: 0, sb: 0,
  ensure(n) {
    if (this.a && this.a.length >= n) return;
    this.a = new Int32Array(n);
    this.b = new Int32Array(n);
    this.sa = this.sb = 0;
  },
};

// Tiles an inside wall must not touch: doors, windows, and the doorways of other inside walls.
function wallBlocked(map, k) {
  const S = map.w;
  for (let j = 0; j < 4; j++) {
    const n = j === 0 ? k - 1 : j === 1 ? k + 1 : j === 2 ? k - S : k + S;
    const t = map.tiles[n];
    if (t === T.DOOR || t === T.WINDOW || map.doorway[n]) return true;
  }
  return false;
}

// The connected pieces of a region once the tiles of a wall line are taken out of it.
function regionParts(map, tiles, line, rs) {
  const S = map.w;
  const inR = Marks.a;
  const seen = Marks.b;
  const ss = ++Marks.sb;
  for (const k of line) seen[k] = ss;
  const parts = [];
  for (const start of tiles) {
    if (seen[start] === ss) continue;
    const part = [start];
    seen[start] = ss;
    for (let i = 0; i < part.length; i++) {
      const k = part[i];
      for (let j = 0; j < 4; j++) {
        const n = j === 0 ? k - 1 : j === 1 ? k + 1 : j === 2 ? k - S : k + S;
        if (inR[n] !== rs || seen[n] === ss) continue;
        seen[n] = ss;
        part.push(n);
      }
    }
    parts.push(part);
    if (parts.length > 2) return parts;
  }
  return parts;
}

function partDist(part, p, S) {
  let best = Infinity;
  for (const k of part) best = Math.min(best, Math.abs(k % S - p.x) + Math.abs(((k / S) | 0) - p.y));
  return best;
}

// Split a region with a straight wall, side a taking about `frac` of it. Null if no wall fits.
function splitRegion(map, tiles, frac, anchor, rng) {
  const S = map.w;
  Marks.ensure(map.w * map.h);
  const inR = Marks.a;
  const rs = ++Marks.sa;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of tiles) {
    inR[k] = rs;
    const x = k % S;
    const y = (k / S) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const byX = Array.from({ length: w }, () => []);
  const byY = Array.from({ length: h }, () => []);
  for (const k of tiles) {
    byX[k % S - x0].push(k);
    byY[((k / S) | 0) - y0].push(k);
  }
  const options = [];
  for (const vertical of [true, false]) {
    const buckets = vertical ? byX : byY;
    const span = buckets.length;
    const across = vertical ? h : w;
    const pos = vertical ? k => (k / S) | 0 : k => k % S;
    const step = vertical ? S : 1;
    let before = 0;
    for (let i = 0; i < span; i++) {
      const line = buckets[i];
      const share0 = before / (tiles.length - line.length);
      before += line.length;
      if (i < 2 || i > span - 3 || line.length < 2) continue;
      line.sort((p, q) => pos(p) - pos(q));
      let straight = true;
      for (let j = 1; j < line.length && straight; j++) if (pos(line[j]) !== pos(line[j - 1]) + 1) straight = false;
      if (!straight) continue;
      if (map.tiles[line[0] - step] !== T.WALL || map.tiles[line[line.length - 1] + step] !== T.WALL) continue;
      if (line.some(k => wallBlocked(map, k))) continue;
      // Which side is a: guess from the anchor's side of the line (checked properly below).
      const anchorLow = (vertical ? anchor.x : anchor.y) < (vertical ? x0 : y0) + i;
      const share = anchorLow ? share0 : 1 - share0;
      const score = Math.abs(share - frac) + (span < across ? 0.12 : 0) + rng() * 0.03;
      options.push({ score, line, vertical, i });
    }
  }
  options.sort((p, q) => p.score - q.score);
  for (const o of options) {
    if (o.score > 0.32) break;
    const parts = regionParts(map, tiles, o.line, rs);
    if (parts.length !== 2 || parts[0].length < 4 || parts[1].length < 4) continue;
    const side = o.vertical ? 1 : S; // across the wall
    const doors = [];
    for (let j = 0; j < o.line.length; j++) {
      if (o.line.length >= 3 && (j === 0 || j === o.line.length - 1)) continue;
      const k = o.line[j];
      if (inR[k - side] === rs && inR[k + side] === rs) doors.push(k);
    }
    if (!doors.length) continue;
    const [pa, pb] = partDist(parts[0], anchor, S) <= partDist(parts[1], anchor, S) ? parts : [parts[1], parts[0]];
    const door = doors[Math.min(doors.length - 1, Math.floor((0.2 + rng() * 0.6) * doors.length))];
    return { a: pa, b: pb, wall: o.line.filter(k => k !== door), door };
  }
  return null;
}

function layRooms(map, node, tiles, anchor, rng, out, made) {
  if (typeof node === 'string') {
    out.push({ kind: node, tiles });
    return;
  }
  if (tiles.length < (node.min || 0)) {
    out.push({ kind: node.or, tiles });
    return;
  }
  const s = splitRegion(map, tiles, node.frac, anchor, rng);
  if (!s) {
    out.push({ kind: node.or, tiles });
    return;
  }
  for (const k of s.wall) {
    map.tiles[k] = T.WALL;
    map.inner[k] = 1;
    made.walls.push(k);
  }
  map.doorway[s.door] = 1;
  made.doors.push(s.door);
  layRooms(map, node.a, s.a, anchor, rng, out, made);
  layRooms(map, node.b, s.b, { x: s.door % map.w, y: (s.door / map.w) | 0 }, rng, out, made);
}

function addRoom(map, b, kind, tiles) {
  const S = map.w;
  const room = { id: map.rooms.length, kind, building: b.id, tiles, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, cx: 0, cy: 0 };
  for (const k of tiles) {
    const x = k % S;
    const y = (k / S) | 0;
    map.roomAt[k] = room.id;
    room.x0 = Math.min(room.x0, x);
    room.y0 = Math.min(room.y0, y);
    room.x1 = Math.max(room.x1, x);
    room.y1 = Math.max(room.y1, y);
    room.cx += x + 0.5;
    room.cy += y + 0.5;
  }
  room.cx /= tiles.length;
  room.cy /= tiles.length;
  map.rooms.push(room);
  return room;
}

function planRooms(map, b, rng) {
  const plan = roomPlan(b);
  if (!plan || !b.doors.length) return;
  const d = b.doors[0];
  const out = [];
  const made = { walls: [], doors: [] };
  b.floorsBefore = b.floors;
  layRooms(map, plan, b.floors.slice(), { x: d.x - d.nx, y: d.y - d.ny }, rng, out, made);
  b.made = made;
  b.floors = b.floors.filter(k => map.tiles[k] === T.FLOOR);
  if (made.walls.length && floodFromDoors(map, b) !== b.floors.length) {
    revertRooms(map, b);
    return;
  }
  b.rooms = out.map(r => addRoom(map, b, r.kind, r.tiles));
}

// Back to one open room (when the split left no room for what a home needs).
function revertRooms(map, b) {
  for (const k of b.made.walls) {
    map.tiles[k] = T.FLOOR;
    map.inner[k] = 0;
  }
  for (const k of b.made.doors) map.doorway[k] = 0;
  b.made = { walls: [], doors: [] };
  b.floors = b.floorsBefore;
  for (const k of b.floors) map.roomAt[k] = -1;
  b.rooms = b.type === 'house' ? [addRoom(map, b, 'studio', b.floors.slice())] : null;
}

// ---------- furnishing ----------

// Flood the free floor from the doors. Returns how many tiles it reached; they are left marked
// in Marks.b with the stamp Marks.sb.
function floodFromDoors(map, b) {
  const S = map.w;
  Marks.ensure(map.w * map.h);
  const seen = Marks.b;
  const ss = ++Marks.sb;
  const tiles = map.tiles;
  const bld = map.bld;
  const queue = [];
  for (const d of b.doors) {
    const k = (d.y - d.ny) * S + (d.x - d.nx);
    if (tiles[k] === T.FLOOR && bld[k] === b.id && seen[k] !== ss) {
      seen[k] = ss;
      queue.push(k);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i];
    for (let j = 0; j < 4; j++) {
      const n = j === 0 ? k - 1 : j === 1 ? k + 1 : j === 2 ? k - S : k + S;
      if (seen[n] === ss || tiles[n] !== T.FLOOR || bld[n] !== b.id) continue;
      seen[n] = ss;
      queue.push(n);
    }
  }
  return queue.length;
}

// Remember which floor can be reached from the doors before anything is put in (an odd-shaped
// building can have a corner nobody gets to); furniture only goes there, and must keep all of it reachable.
function markReach(map, b) {
  if (!map.reach) map.reach = new Uint8Array(map.w * map.h);
  floodFromDoors(map, b);
  b.reachKeys = [];
  for (const k of b.floors) {
    if (Marks.b[k] === Marks.sb) {
      map.reach[k] = 1;
      b.reachKeys.push(k);
    }
  }
}

// Every bit of floor still reachable from the doors, and every piece of furniture beside some of it.
function interiorOk(map, b) {
  const reached = floodFromDoors(map, b);
  let free = 0;
  for (const k of b.reachKeys || b.floors) if (map.tiles[k] === T.FLOOR) free++;
  if (reached !== free) return false;
  const S = map.w;
  const seen = Marks.b;
  const ss = Marks.sb;
  for (const id of b.furn || []) {
    const f = map.furniture[id];
    if (f.kind === 'bars') continue;
    let ok = false;
    for (let y = f.y; y < f.y + f.h && !ok; y++) {
      for (let x = f.x; x < f.x + f.w && !ok; x++) {
        const k = y * S + x;
        if (seen[k - 1] === ss || seen[k + 1] === ss || seen[k - S] === ss || seen[k + S] === ss) ok = true;
      }
    }
    if (!ok) return false;
  }
  return true;
}

function removeFurniture(map, f) {
  for (let y = f.y; y < f.y + f.h; y++) {
    for (let x = f.x; x < f.x + f.w; x++) {
      map.set(x, y, T.FLOOR);
      map.furnAt[map.idx(x, y)] = -1;
    }
  }
  const b = map.buildings[f.building];
  if (b && b.furn) b.furn.pop();
  map.furniture.pop();
}

// Free floor in this room, clear of doorways and doors (and windows, unless allowed).
function fitsAt(map, room, x, y, w, h, reserved, windows) {
  const S = map.w;
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) {
      const k = ty * S + tx;
      if (map.roomAt[k] !== room.id || map.tiles[k] !== T.FLOOR || map.doorway[k] || !map.reach[k] || (reserved.size && reserved.has(k))) return false;
      for (let j = 0; j < 4; j++) {
        const n = j === 0 ? k - 1 : j === 1 ? k + 1 : j === 2 ? k - S : k + S;
        const t = map.tiles[n];
        if (map.doorway[n] || t === T.DOOR || (t === T.WINDOW && !windows)) return false;
      }
    }
  }
  return true;
}

// Which side of this spot has a solid wall all along its long side: 0 above, 1 right, 2 below, 3 left.
function wallFace(map, x, y, w, h, rng) {
  const solid = (x0, y0, dx, dy, n) => {
    for (let i = 0; i < n; i++) if (map.get(x0 + dx * i, y0 + dy * i) !== T.WALL) return false;
    return true;
  };
  const faces = [];
  if (w >= h && solid(x, y - 1, 1, 0, w)) faces.push(0);
  if (h >= w && solid(x + w, y, 0, 1, h)) faces.push(1);
  if (w >= h && solid(x, y + h, 1, 0, w)) faces.push(2);
  if (h >= w && solid(x - 1, y, 0, 1, h)) faces.push(3);
  return faces.length ? faces[Math.floor(rng() * faces.length)] : -1;
}

// Nothing else right next to it (shop shelves keep an aisle around them).
function clearAround(map, x, y, w, h) {
  for (let ty = y - 1; ty <= y + h; ty++) {
    for (let tx = x - 1; tx <= x + w; tx++) if (map.get(tx, ty) === T.FURN) return false;
  }
  return true;
}

// A counter's place: its long side one free step from a wall (room to stand behind it). Which wall, or -1.
function backFace(map, room, x, y, w, h) {
  const S = map.w;
  const wall = (tx, ty) => map.get(tx, ty) === T.WALL;
  const gap = (tx, ty) => {
    const k = ty * S + tx;
    return map.roomAt[k] === room.id && map.tiles[k] === T.FLOOR && !map.doorway[k];
  };
  const run = (x0, y0, dx, dy, n, test) => {
    for (let i = 0; i < n; i++) if (!test(x0 + dx * i, y0 + dy * i)) return false;
    return true;
  };
  if (w >= h && run(x, y - 1, 1, 0, w, gap) && run(x, y - 2, 1, 0, w, wall)) return 0;
  if (w >= h && run(x, y + h, 1, 0, w, gap) && run(x, y + h + 1, 1, 0, w, wall)) return 2;
  if (h >= w && run(x + w, y, 0, 1, h, gap) && run(x + w + 1, y, 0, 1, h, wall)) return 1;
  if (h >= w && run(x - 1, y, 0, 1, h, gap) && run(x - 2, y, 0, 1, h, wall)) return 3;
  return -1;
}

function tryPlace(map, b, room, spec, rng, reserved, home) {
  const [kind, w0, h0, where, loot, extra = {}] = spec;
  const S = map.w;
  const door = b.doors[0];
  const turns = (w, h) => (w === h ? [[w, h]] : [[w, h], [h, w]]);
  const groups = [turns(w0, h0)].concat((extra.alt || []).map(([w, h]) => turns(w, h)));
  for (const group of groups) {
    const cands = [];
    for (const [w, h] of group) {
      for (const k of room.tiles) {
        const x = k % S;
        const y = (k / S) | 0;
        if (!fitsAt(map, room, x, y, w, h, reserved, false)) continue;
        if (extra.clear && !clearAround(map, x, y, w, h)) continue;
        let face = h > w ? 1 : 0; // out in the room: drawn with its long side across
        if (where === 'wall') {
          face = wallFace(map, x, y, w, h, rng);
          if (face < 0) continue;
        } else if (where === 'back') {
          face = backFace(map, room, x, y, w, h);
          if (face < 0) continue;
        }
        const score = where === 'mid' ? Math.hypot(x + w / 2 - room.cx, y + h / 2 - room.cy) + rng() * 0.8
          : where === 'back' ? -Math.hypot(x + w / 2 - door.x, y + h / 2 - door.y) + rng() * 0.8
          : rng();
        cands.push({ x, y, w, h, face, score });
      }
    }
    cands.sort((p, q) => p.score - q.score);
    for (let i = 0; i < cands.length && i < 14; i++) {
      const c = cands[i];
      const f = placeFurniture(map, b.id, {
        x: c.x, y: c.y, w: c.w, h: c.h, kind,
        container: !home && (!!loot || !!extra.fixed), fixed: home ? null : extra.fixed || null,
      });
      f.face = c.face;
      f.loot = home ? null : loot || null;
      f.room = room.id;
      if (interiorOk(map, b)) {
        if (extra.keepBehind) { // the nurse's side of the desk stays clear
          const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][c.face];
          for (let ty = c.y; ty < c.y + c.h; ty++) {
            for (let tx = c.x; tx < c.x + c.w; tx++) reserved.add((ty + dy * (c.face === 2 ? c.h : 1)) * S + tx + dx * (c.face === 1 ? c.w : 1));
          }
        }
        return f;
      }
      removeFurniture(map, f);
    }
  }
  return null;
}

// A hospital ward: beds in a row along a wall, head to the wall, with a bedside cabinet or an IV
// stand between each two; a second row along the opposite wall when the room is deep enough.
// Only where there is wall behind (a doorway or an opening in the wall just leaves a gap in the row).
function makeWard(map, b, room, rng) {
  const box = biggestRect(map, room);
  if (!box.area) return false;
  const { x0, y0, x1, y1 } = box;
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  const none = new Set();
  const isWall = ([x, y]) => {
    const t = map.get(x, y);
    return t === T.WALL || t === T.WINDOW;
  };
  const sides = [0, 1, 2, 3].map(side => {
    const along = side % 2 === 0 ? W : H;
    const deep = side % 2 === 0 ? H : W;
    // (u, v): u along the wall, v out from it.
    const at = (u, v) => side === 0 ? [x0 + u, y0 + v] : side === 2 ? [x1 - u, y1 - v] : side === 1 ? [x1 - v, y0 + u] : [x0 + v, y1 - u];
    let backed = rng() * 0.5;
    for (let u = 0; u < along; u++) if (isWall(at(u, -1))) backed++;
    return { side, along, deep, at, backed };
  }).sort((p, q) => q.backed - p.backed); // the wall with the most room for beds first
  for (const { side, along, deep, at } of sides) {
    if (along < 3 || deep < 4) continue;
    const rows = [{ near: true, face: side }];
    if (deep >= 7) rows.push({ near: false, face: (side + 2) % 4 });
    const placed = [];
    let beds = 0;
    for (const row of rows) {
      for (let u = 0; u < along; u++) {
        const bed = u % 2 === 0;
        const kind = bed ? 'hbed' : u % 4 === 1 ? 'bedside' : 'ivstand';
        const lv = bed ? 2 : 1;
        const v = row.near ? 0 : deep - lv; // the far row sits against the far wall
        if (!isWall(at(u, row.near ? -1 : deep))) continue;
        const [ax, ay] = at(u, v);
        const [bx, by] = at(u, v + lv - 1);
        const r = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax) + 1, h: Math.abs(by - ay) + 1 };
        if (!fitsAt(map, room, r.x, r.y, r.w, r.h, none, true)) continue;
        const f = placeFurniture(map, b.id, { ...r, kind, container: kind === 'bedside' });
        f.face = row.face;
        f.room = room.id;
        f.loot = kind === 'bedside' ? 'ward' : null;
        if (!interiorOk(map, b)) {
          removeFurniture(map, f);
          continue;
        }
        placed.push(f);
        if (bed) beds++;
      }
    }
    if (beds >= 2) return true;
    for (let i = placed.length - 1; i >= 0; i--) removeFurniture(map, placed[i]);
  }
  return false;
}

// The biggest rectangle of a room's floor.
function biggestRect(map, room) {
  const S = map.w;
  const W = room.x1 - room.x0 + 1;
  const hgt = new Array(W).fill(0);
  let best = { area: 0 };
  for (let y = room.y0; y <= room.y1; y++) {
    for (let i = 0; i < W; i++) hgt[i] = map.roomAt[y * S + room.x0 + i] === room.id ? hgt[i] + 1 : 0;
    for (let i = 0; i < W; i++) {
      let h = Infinity;
      for (let j = i; j < W; j++) {
        h = Math.min(h, hgt[j]);
        if (!h) break;
        if (h * (j - i + 1) > best.area) best = { area: h * (j - i + 1), x0: room.x0 + i, x1: room.x0 + j, y0: y - h + 1, y1: y };
      }
    }
  }
  return best;
}

// Holding cells along one wall: a barred front with a gap for each cell door, a cot and a toilet in
// each. The cells' back must be wall all along.
function makeCells(map, b, room, rng) {
  const box = biggestRect(map, room);
  if (!box.area) return false;
  const { x0, y0, x1, y1 } = box;
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  const none = new Set();
  const attempts = [];
  for (const side of shuffle(rng, [0, 1, 2, 3])) {
    const along = side % 2 === 0 ? W : H;
    const deep = side % 2 === 0 ? H : W;
    if (deep < 5) continue;
    // (u, v): u along the back wall, v out from it.
    const at = (u, v) => side === 0 ? [x0 + u, y0 + v] : side === 2 ? [x1 - u, y1 - v] : side === 1 ? [x1 - v, y0 + u] : [x0 + v, y1 - u];
    // As many cells as fit; if they do not fill the wall, the block sits at one end and a barred side closes it.
    for (let n = Math.floor((along + 1) / 3); n >= 1; n--) {
      const width = 3 * n - 1;
      const starts = width === along ? [0] : width + 1 <= along ? [0, along - width] : [];
      for (const u0 of starts) attempts.push({ side, at, n, u0, width, along, cells: n });
    }
  }
  attempts.sort((p, q) => q.cells - p.cells); // the most cells first, whichever wall
  for (const { side, at, n, u0, width, along } of attempts) {
    const lo = u0 > 0 ? u0 - 1 : u0;               // with the closing side
    const hi = u0 + width < along ? u0 + width : u0 + width - 1;
    let backed = true;
    for (let u = lo; u <= hi && backed; u++) {
      const t = map.get(...at(u, -1));
      backed = t === T.WALL || t === T.WINDOW;
    }
    if (!backed) continue;
    const pieces = [];
    for (let i = 0; i < n; i++) {
      const u = u0 + i * 3;
      pieces.push({ u, v: 0, lu: 1, lv: 2, kind: 'cot' }, { u: u + 1, v: 0, lu: 1, lv: 1, kind: 'toilet' });
      if (i < n - 1) pieces.push({ u: u + 2, v: 0, lu: 1, lv: 1, kind: 'bars', line: 'v' }, { u: u + 2, v: 1, lu: 1, lv: 1, kind: 'bars', line: 'v' });
    }
    for (const u of [lo, hi]) {
      if (u >= u0 && u < u0 + width) continue;
      pieces.push({ u, v: 0, lu: 1, lv: 1, kind: 'bars', line: 'v' }, { u, v: 1, lu: 1, lv: 1, kind: 'bars', line: 'v' });
    }
    const gaps = new Set(Array.from({ length: n }, (_, i) => u0 + i * 3 + 1));
    for (let u = lo; u <= hi; u++) if (!gaps.has(u)) pieces.push({ u, v: 2, lu: 1, lv: 1, kind: 'bars', line: 'u' });
    // The free tile in each cell must not open onto a door or another room's doorway.
    let shut = true;
    for (let i = 0; i < n && shut; i++) {
      const [cx, cy] = at(u0 + i * 3 + 1, 1);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = (cy + dy) * map.w + cx + dx;
        if (map.tiles[k] === T.DOOR || map.doorway[k]) shut = false;
      }
    }
    if (!shut) continue;
    const rects = pieces.map(pc => {
      const [ax, ay] = at(pc.u, pc.v);
      const [bx, by] = at(pc.u + pc.lu - 1, pc.v + pc.lv - 1);
      return { pc, x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax) + 1, h: Math.abs(by - ay) + 1 };
    });
    if (!rects.every(r => fitsAt(map, room, r.x, r.y, r.w, r.h, none, true))) continue;
    const placed = [];
    for (const r of rects) {
      const f = placeFurniture(map, b.id, { x: r.x, y: r.y, w: r.w, h: r.h, kind: r.pc.kind });
      f.face = side;
      f.room = room.id;
      if (r.pc.kind === 'bars') f.dir = (r.pc.line === 'u') === (side % 2 === 0) ? 'h' : 'v';
      placed.push(f);
    }
    if (interiorOk(map, b)) return true;
    for (let i = placed.length - 1; i >= 0; i--) removeFurniture(map, placed[i]);
  }
  return false;
}

// A rug under the middle of a living room or bedroom.
function addRug(map, room, rng) {
  const w = Math.min(3, room.x1 - room.x0 - 1);
  const h = Math.min(2, room.y1 - room.y0 - 1);
  if (w < 2 || h < 2) return;
  const x = Math.round(room.cx - w / 2);
  const y = Math.round(room.cy - h / 2);
  const S = map.w;
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) if (map.roomAt[ty * S + tx] !== room.id) return;
  }
  map.rugs.push({ x: x + 0.15, y: y + 0.15, w: w - 0.3, h: h - 0.3, color: RUG_COLORS[Math.floor(rng() * RUG_COLORS.length)] });
}

// Furnish every room of a building. At home, nothing is searchable (it has been) and the spots
// around your bed, the cabinet, the table and where you wake up stay clear.
function furnishRooms(map, b, rng, home) {
  if (!b.rooms) return;
  const S = map.w;
  const reserved = new Set();
  const taken = new Set(); // rooms that already have a bed or a table from the home plan
  if (home) {
    for (const id of b.furn || []) {
      const f = map.furniture[id];
      for (let y = f.y - 1; y <= f.y + f.h; y++) {
        for (let x = f.x - 1; x <= f.x + f.w; x++) reserved.add(y * S + x);
      }
      if (f.kind === 'bed' || f.kind === 'table') taken.add(map.roomAt[f.y * S + f.x] + ':' + f.kind);
    }
    if (b.spawn) reserved.add(Math.floor(b.spawn.y) * S + Math.floor(b.spawn.x));
  }
  markReach(map, b);
  const hasDining = b.rooms.some(r => r.kind === 'dining');
  for (const room of b.rooms) {
    if (room.kind === 'living' || room.kind === 'main' || (room.kind === 'bedroom' && rng() < 0.6)) addRug(map, room, rng);
    const cells = room.kind === 'cells' && makeCells(map, b, room, rng);
    const ward = room.kind === 'ward' && makeWard(map, b, room, rng);
    for (const spec of ROOM_FURNITURE[cells ? 'cellsOut' : ward ? 'wardOut' : room.kind] || []) {
      const kind = spec[0];
      if (kind === 'dining' && room.kind === 'kitchen' && hasDining) continue; // they eat in the dining room
      if (home && (taken.has(room.id + ':bed') && kind === 'bed')) continue;
      if (home && (taken.has(room.id + ':table') && (kind === 'table' || kind === 'dining'))) continue;
      tryPlace(map, b, room, spec, rng, reserved, home);
    }
  }
}
