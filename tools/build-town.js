'use strict';
// Turns OpenStreetMap data for a real town into a map file FilZ can load.
//
//   node tools/build-town.js            builds every town listed below
//   node tools/build-town.js nasugbu    builds one
//
// The first run downloads the area (one request to the OpenStreetMap API) and keeps it in
// tools/cache/, so later runs work offline. Delete the cache file to download fresh data.
// Map data © OpenStreetMap contributors, available under the Open Database License (ODbL).

const fs = require('fs');
const path = require('path');
const https = require('https');

const TOWNS = {
  nasugbu: {
    name: 'Nasugbu',
    province: 'Batangas',
    lat: 14.0725, lon: 120.6317, // between the municipal hall and the public market
    size: 1000,                   // metres across; 1 tile = 1 metre
    // At least this many of each kind of place, so a run is always possible.
    // Real places come first; the rest are given to ordinary buildings on main streets.
    minimums: { pharmacy: 4, hardware: 3, health: 2, store: 14, eatery: 6 },
  },
};

const CACHE_DIR = path.join(__dirname, 'cache');
const OUT_DIR = path.join(__dirname, '..', 'data');

// ------------------------------------------------------------------ small helpers

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function download(url, file) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'filz-town-builder/0.1' } }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`OpenStreetMap answered ${res.statusCode}`));
        return;
      }
      const tmp = file + '.part';
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => out.close(() => { fs.renameSync(tmp, file); resolve(); }));
    }).on('error', reject);
  });
}

function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(a) / 2;
}

function centroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    a += f;
    cx += (pts[j][0] + pts[i][0]) * f;
    cy += (pts[j][1] + pts[i][1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = pts.length;
    return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToPolyline(px, py, pts, closed) {
  let best = Infinity;
  const n = pts.length;
  for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    best = Math.min(best, distToSegment(px, py, a[0], a[1], b[0], b[1]));
  }
  return best;
}

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

// Join the outer member ways of a multipolygon into closed rings of node ids.
function joinRings(memberWays) {
  const parts = memberWays.map(w => w.nodes.slice());
  const rings = [];
  while (parts.length) {
    let ring = parts.shift();
    let grew = true;
    while (ring[0] !== ring[ring.length - 1] && grew) {
      grew = false;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const end = ring[ring.length - 1];
        if (p[0] === end) ring = ring.concat(p.slice(1));
        else if (p[p.length - 1] === end) ring = ring.concat(p.slice(0, -1).reverse());
        else continue;
        parts.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (ring.length > 3 && ring[0] === ring[ring.length - 1]) rings.push(ring);
  }
  return rings;
}

// ------------------------------------------------------------------ what OpenStreetMap tags mean in the game

// Kinds of place, from a set of tags. Returns [type, sign text, keep the real name?] or null.
const HALLS = {
  townhall: 'TOWN HALL', police: 'POLICE', fire_station: 'FIRE STATION', post_office: 'POST OFFICE',
  courthouse: 'COURTHOUSE', bank: 'BANK', library: 'LIBRARY', community_centre: 'COMMUNITY CENTER', prison: 'JAIL',
};
const PUBLIC_NAMES = new Set([
  'townhall', 'police', 'fire_station', 'courthouse', 'library', 'community_centre', 'prison',
  'school', 'kindergarten', 'college', 'university', 'place_of_worship', 'marketplace', 'hospital',
]);

// Names shown in the game are in English: "Barangay 4 Hall" becomes "Village 4 Hall".
function englishName(name) {
  if (!name) return null;
  return name
    .replace(/\bBarangay\b|\bBrgy\.?(?=\s)/gi, 'Village')
    .replace(/^Ospital ng (.+)$/i, '$1 Hospital'); // "Ospital ng Nasugbu" is Nasugbu Hospital
}

function placeKind(t) {
  const a = t.amenity, sh = t.shop;
  const pub = a && PUBLIC_NAMES.has(a);
  if (a === 'pharmacy' || sh === 'chemist' || t.healthcare === 'pharmacy') return ['pharmacy', 'PHARMACY', false];
  if (['hardware', 'doityourself', 'trade', 'building_materials'].includes(sh)) return ['hardware', 'HARDWARE', false];
  if (a === 'hospital') return ['health', 'HOSPITAL', true];
  if (['clinic', 'doctors', 'dentist'].includes(a) || t.healthcare) return ['health', 'CLINIC', false];
  if (a === 'marketplace') return ['market', 'PUBLIC MARKET', true];
  if (a === 'place_of_worship') return ['chapel', 'CHURCH', true];
  if (a === 'school' || a === 'kindergarten') return ['school', 'SCHOOL', true];
  if (a === 'college' || a === 'university') return ['school', 'COLLEGE', true];
  if (HALLS[a]) return ['hall', HALLS[a], pub];
  if (t.office === 'government') return ['hall', 'OFFICE', false];
  if (['restaurant', 'fast_food', 'cafe', 'food_court'].includes(a)) return ['eatery', a === 'cafe' ? 'CAFE' : 'EATERY', false];
  if (sh === 'supermarket') return ['store', 'SUPERMARKET', false];
  if (sh === 'department_store' || sh === 'mall') return ['store', 'DEPARTMENT STORE', false];
  if (sh === 'bakery') return ['store', 'BAKERY', false];
  if (['convenience', 'variety_store', 'general', 'kiosk', 'grocery'].includes(sh)) return ['store', 'CORNER STORE', false];
  if (['butcher', 'seafood', 'greengrocer'].includes(sh)) return ['market', 'MARKET STALLS', false];
  if (sh) return ['store', 'SHOP', false];
  return null;
}

function buildingTagKind(t) {
  switch (t.building) {
    case 'church': case 'cathedral': return ['chapel', 'CHURCH', true];
    case 'chapel': return ['chapel', 'CHAPEL', true];
    case 'school': return ['school', 'SCHOOL', true];
    case 'college': case 'university': return ['school', 'COLLEGE', true];
    case 'hospital': return ['health', 'HOSPITAL', true];
    case 'retail': case 'commercial': case 'supermarket': case 'kiosk': return ['store', 'STORE', false];
    case 'public': case 'government': case 'civic': return ['hall', 'OFFICE', false];
    default: return null;
  }
}

const KIND_RANK = ['pharmacy', 'hardware', 'health', 'market', 'store', 'eatery', 'hall', 'school', 'chapel'];

function areaKind(t) {
  if (t.natural === 'water' || t.leisure === 'swimming_pool' || t.waterway === 'riverbank' ||
      t.landuse === 'reservoir' || t.landuse === 'basin') return 'water';
  if (t.amenity === 'parking' || t.amenity === 'marketplace' || t.amenity === 'bus_station' || t.amenity === 'fuel' ||
      t.highway === 'pedestrian' || t.place === 'square' || t.landuse === 'retail' || t.landuse === 'commercial') return 'paved';
  if (t.leisure === 'pitch') return 'court';
  if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub' || t.landuse === 'orchard') return 'wood';
  if (t.landuse === 'farmland' || t.landuse === 'paddy') return 'farm';
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return 'cemetery';
  if (t.natural === 'beach' || t.natural === 'sand') return 'sand';
  if (t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'grass' || t.landuse === 'meadow' ||
      t.landuse === 'village_green' || t.natural === 'grassland') return 'park';
  return null;
}

// [surface, width in metres]. Surface: 1 asphalt road, 2 paved walkway, 3 dirt path.
const ROAD_KINDS = {
  motorway: [1, 12], trunk: [1, 11], primary: [1, 11], secondary: [1, 9], tertiary: [1, 8],
  motorway_link: [1, 7], trunk_link: [1, 7], primary_link: [1, 7], secondary_link: [1, 7], tertiary_link: [1, 6],
  unclassified: [1, 6], residential: [1, 6], living_street: [1, 5], road: [1, 6], service: [1, 4],
  pedestrian: [2, 5], footway: [2, 2], steps: [2, 2], cycleway: [2, 2], track: [3, 3], path: [3, 2],
};

const WATERWAYS = { river: 12, canal: 6, stream: 3 };

// ------------------------------------------------------------------ the build

async function buildTown(id) {
  const town = TOWNS[id];
  if (!town) throw new Error(`No town called "${id}". Known: ${Object.keys(TOWNS).join(', ')}`);
  const { lat: lat0, lon: lon0, size } = town;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110574;

  // 1. Get the data: enough around the centre that the turned square still fits.
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cacheFile = path.join(CACHE_DIR, `${id}.osm.json`);
  if (!fs.existsSync(cacheFile)) {
    const reach = (size / 2) * Math.SQRT2 + 80;
    const dLat = reach / ky;
    const dLon = reach / kx;
    const bb = [lon0 - dLon, lat0 - dLat, lon0 + dLon, lat0 + dLat].map(v => v.toFixed(5)).join(',');
    console.log(`Downloading ${town.name} from OpenStreetMap...`);
    await download(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${bb}`, cacheFile);
  }
  const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  const nodes = new Map();
  const ways = new Map();
  const relations = [];
  for (const e of raw.elements) {
    if (e.type === 'node') nodes.set(e.id, e);
    else if (e.type === 'way') ways.set(e.id, e);
    else if (e.type === 'relation') relations.push(e);
  }

  // 2. Local metres around the centre, y pointing south.
  const local = n => [(n.lon - lon0) * kx, -(n.lat - lat0) * ky];

  // 3. Turn the map so most walls run along the tile grid (towns are rarely built facing north).
  let rotation = town.rotation;
  if (rotation === undefined) {
    const hist = new Float64Array(90);
    for (const w of ways.values()) {
      if (!w.tags || !w.tags.building) continue;
      const pts = w.nodes.map(i => nodes.get(i)).filter(Boolean).map(local);
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0];
        const dy = pts[i][1] - pts[i - 1][1];
        if (Math.hypot(pts[i][0], pts[i][1]) > size * 0.6) continue;
        const a = (((Math.atan2(dy, dx) * 180) / Math.PI) % 90 + 90) % 90;
        hist[Math.floor(a)] += Math.hypot(dx, dy);
      }
    }
    let best = 0, bestW = -1;
    for (let i = 0; i < 90; i++) {
      let s = 0;
      for (let k = -2; k <= 2; k++) s += hist[(i + k + 90) % 90];
      if (s > bestW) { bestW = s; best = i + 0.5; }
    }
    rotation = ((((-best % 90) + 90) % 90) + 45) % 90 - 45;
  }
  const rc = Math.cos((rotation * Math.PI) / 180);
  const rs = Math.sin((rotation * Math.PI) / 180);
  const half = size / 2;
  const projCache = new Map();
  const P = nodeId => {
    let p = projCache.get(nodeId);
    if (p) return p;
    const n = nodes.get(nodeId);
    if (!n) return null;
    const [x, y] = local(n);
    p = [x * rc - y * rs + half, x * rs + y * rc + half];
    projCache.set(nodeId, p);
    return p;
  };
  const ptsOf = ids => ids.map(P).filter(Boolean);
  const inMap = b => b.x1 >= -20 && b.y1 >= -20 && b.x0 <= size + 20 && b.y0 <= size + 20;

  // 4. Gather closed shapes (ways and multipolygons) and lines.
  const shapes = [];
  const lines = [];
  for (const w of ways.values()) {
    const t = w.tags || {};
    if (!Object.keys(t).length) continue;
    const closed = w.nodes.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1];
    const pts = ptsOf(closed ? w.nodes.slice(0, -1) : w.nodes);
    if (pts.length < 2) continue;
    const b = bbox(pts);
    if (!inMap(b)) continue;
    if (closed) shapes.push({ id: 'w' + w.id, tags: t, pts, b });
    lines.push({ id: 'w' + w.id, tags: t, pts, b, closed });
  }
  for (const r of relations) {
    const t = r.tags || {};
    if (t.type !== 'multipolygon') continue;
    const outer = r.members.filter(m => m.type === 'way' && m.role !== 'inner').map(m => ways.get(m.ref)).filter(Boolean);
    for (const ring of joinRings(outer)) {
      const pts = ptsOf(ring.slice(0, -1));
      if (pts.length < 3) continue;
      const b = bbox(pts);
      if (inMap(b)) shapes.push({ id: 'r' + r.id, tags: t, pts, b });
    }
  }

  // 5. Buildings.
  const buildings = [];
  for (const s of shapes) {
    const t = s.tags;
    if (!t.building || t.building === 'no' || t.building === 'roof') continue;
    const area = polygonArea(s.pts);
    if (area < 6) continue;
    const c = centroid(s.pts);
    const own = placeKind(t);
    buildings.push({
      pts: s.pts, b: s.b, area, c,
      kind: own ? own[0] : null, sign: own ? own[1] : null,
      name: own && own[2] ? englishName(t.name) : null,
      tagKind: buildingTagKind(t),
      tagName: englishName(t.name),
    });
  }

  // A coarse grid of buildings, for quick lookups by position.
  const CELL = 20;
  const grid = new Map();
  const cellKey = (cx, cy) => cx * 100000 + cy;
  buildings.forEach((bd, i) => {
    for (let cy = Math.floor(bd.b.y0 / CELL); cy <= Math.floor(bd.b.y1 / CELL); cy++) {
      for (let cx = Math.floor(bd.b.x0 / CELL); cx <= Math.floor(bd.b.x1 / CELL); cx++) {
        const k = cellKey(cx, cy);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
    }
  });
  const near = (x, y, r) => {
    const out = new Set();
    for (let cy = Math.floor((y - r) / CELL); cy <= Math.floor((y + r) / CELL); cy++) {
      for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
        for (const i of grid.get(cellKey(cx, cy)) || []) out.add(i);
      }
    }
    return [...out];
  };

  // Places marked as points: give each to the building it sits in, or the nearest one.
  const claims = new Map(); // building index -> [kind, sign, name]
  const better = (a, b) => !b || KIND_RANK.indexOf(a[0]) < KIND_RANK.indexOf(b[0]);
  for (const n of nodes.values()) {
    const t = n.tags;
    if (!t) continue;
    const k = placeKind(t);
    if (!k) continue;
    const p = P(n.id);
    if (!p || p[0] < 0 || p[1] < 0 || p[0] > size || p[1] > size) continue;
    let target = -1;
    let bestD = 10;
    for (const i of near(p[0], p[1], 10)) {
      const bd = buildings[i];
      if (pointInPolygon(p[0], p[1], bd.pts)) { target = i; bestD = 0; break; }
      const d = distToPolyline(p[0], p[1], bd.pts, true);
      if (d < bestD) { bestD = d; target = i; }
    }
    if (target < 0) continue;
    const claim = [k[0], k[1], k[2] ? englishName(t.name) : null];
    if (better(claim, claims.get(target))) claims.set(target, claim);
  }

  // Places marked as areas (school grounds, the market, a church compound).
  const placeAreas = [];
  for (const s of shapes) {
    if (s.tags.building) continue;
    const k = placeKind(s.tags);
    if (k) placeAreas.push({ s, k, name: k[2] ? englishName(s.tags.name) : null });
  }

  for (let i = 0; i < buildings.length; i++) {
    const bd = buildings[i];
    const claim = claims.get(i);
    if (bd.kind) {
      // A hospital marked as a point beats the clinic tag on its own building (in Nasugbu the
      // hospital and the rural health unit share one building).
      if (claim && claim[1] === 'HOSPITAL' && bd.sign === 'CLINIC') [bd.kind, bd.sign, bd.name] = claim;
      continue;
    }
    if (claim) {
      [bd.kind, bd.sign, bd.name] = claim;
      continue;
    }
    const area = placeAreas.find(a => pointInPolygon(bd.c[0], bd.c[1], a.s.pts));
    if (area && bd.area >= 40) {
      bd.kind = area.k[0];
      bd.sign = area.k[1];
      bd.name = area.name;
      continue;
    }
    if (bd.tagKind) {
      [bd.kind, bd.sign] = bd.tagKind;
      bd.name = bd.tagKind[2] ? bd.tagName : null;
      continue;
    }
    bd.kind = 'house';
  }
  // Inside one compound only the biggest building carries the sign.
  const signSeen = new Map();
  for (const bd of [...buildings].sort((a, b) => b.area - a.area)) {
    if (!bd.name) continue;
    if (signSeen.has(bd.name)) bd.sign = null;
    else signSeen.set(bd.name, true);
  }

  // 6. Roads, rivers, areas and trees.
  const roads = [];
  const waters = [];
  const areas = [];
  const trees = [];
  for (const l of lines) {
    const t = l.tags;
    if (t.highway && ROAD_KINDS[t.highway] && t.area !== 'yes' && !l.closed) {
      const [surface, width0] = ROAD_KINDS[t.highway];
      const w = parseFloat(t.width);
      const width = Number.isFinite(w) ? Math.max(2, Math.min(16, w)) : width0;
      roads.push({ surface, width, name: englishName(t.name), pts: l.pts });
    } else if (t.highway && ROAD_KINDS[t.highway] && l.closed && t.area !== 'yes') {
      const [surface, width] = ROAD_KINDS[t.highway];
      roads.push({ surface, width, name: englishName(t.name), pts: l.pts.concat([l.pts[0]]) });
    }
    if (t.waterway && WATERWAYS[t.waterway] && t.tunnel !== 'culvert' && t.tunnel !== 'yes') {
      const w = parseFloat(t.width);
      waters.push({ width: Number.isFinite(w) ? Math.max(1.5, Math.min(40, w)) : WATERWAYS[t.waterway], pts: l.pts });
    }
    if (t.natural === 'tree_row') {
      for (let i = 1; i < l.pts.length; i++) {
        const [ax, ay] = l.pts[i - 1];
        const [bx, by] = l.pts[i];
        const n = Math.floor(Math.hypot(bx - ax, by - ay) / 7);
        for (let k = 0; k <= n; k++) trees.push([ax + ((bx - ax) * k) / Math.max(1, n), ay + ((by - ay) * k) / Math.max(1, n)]);
      }
    }
  }
  for (const s of shapes) {
    if (s.tags.building) continue;
    const k = areaKind(s.tags);
    if (k) areas.push({ kind: k, pts: s.pts, area: polygonArea(s.pts) });
  }
  areas.sort((a, b) => b.area - a.area); // big first, so smaller areas inside them win
  for (const n of nodes.values()) {
    if (!n.tags || n.tags.natural !== 'tree') continue;
    const p = P(n.id);
    if (p) trees.push(p);
  }

  // 7. Make sure there is enough of what a run needs.
  const rng = mulberry32(hashString(id));
  const margin = 40;
  const inPlay = bd => bd.c[0] > margin && bd.c[1] > margin && bd.c[0] < size - margin && bd.c[1] < size - margin;
  const mainRoads = roads.filter(r => r.surface === 1 && r.width >= 6);
  const onMainRoad = bd => mainRoads.some(r => {
    const rb = bbox(r.pts);
    const reach = Math.sqrt(bd.area) / 2 + r.width / 2 + 5;
    if (bd.c[0] < rb.x0 - reach || bd.c[0] > rb.x1 + reach || bd.c[1] < rb.y0 - reach || bd.c[1] > rb.y1 + reach) return false;
    return distToPolyline(bd.c[0], bd.c[1], r.pts, false) < reach;
  });
  const signFor = { pharmacy: 'PHARMACY', hardware: 'HARDWARE', health: 'CLINIC', store: 'CORNER STORE', eatery: 'EATERY' };
  const candidates = buildings.filter(bd => bd.kind === 'house' && bd.area >= 50 && bd.area <= 400 && inPlay(bd) && onMainRoad(bd));
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const added = {};
  for (const [kind, min] of Object.entries(town.minimums || {})) {
    const have = buildings.filter(bd => bd.kind === kind && inPlay(bd));
    let need = min - have.length;
    const spacing = kind === 'store' || kind === 'eatery' ? 70 : 150;
    for (const bd of candidates) {
      if (need <= 0) break;
      if (bd.kind !== 'house') continue;
      if (have.some(o => Math.hypot(o.c[0] - bd.c[0], o.c[1] - bd.c[1]) < spacing)) continue;
      bd.kind = kind;
      bd.sign = signFor[kind];
      have.push(bd);
      need--;
      added[kind] = (added[kind] || 0) + 1;
    }
  }

  // 8. Write it out, rounded to 10 cm.
  const strings = [];
  const str = s => {
    if (s == null) return -1;
    let i = strings.indexOf(s);
    if (i < 0) { i = strings.length; strings.push(s); }
    return i;
  };
  const flat = pts => pts.flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  const north = [Math.round(rs * 1000) / 1000, Math.round(-rc * 1000) / 1000];
  const data = {
    id, name: town.name, province: town.province, size,
    rotation: Math.round(rotation * 10) / 10, north,
    center: [lat0, lon0],
    attribution: 'Map data © OpenStreetMap contributors',
    strings,
    buildings: buildings.map(bd => [bd.kind, str(bd.sign), str(bd.name), ...flat(bd.pts)]),
    roads: roads.map(r => [r.surface, r.width, str(r.name), ...flat(r.pts)]),
    waters: waters.map(w => [w.width, ...flat(w.pts)]),
    areas: areas.map(a => [a.kind, ...flat(a.pts)]),
    trees: flat(trees.filter(([x, y]) => x >= 0 && y >= 0 && x < size && y < size)),
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outFile = path.join(OUT_DIR, `${id}.js`);
  fs.writeFileSync(outFile,
    '// Generated by tools/build-town.js. Do not edit by hand.\n' +
    '// Map data © OpenStreetMap contributors, ODbL 1.0: https://www.openstreetmap.org/copyright\n' +
    'window.TOWNS = window.TOWNS || {};\n' +
    `window.TOWNS[${JSON.stringify(id)}] = ${JSON.stringify(data)};\n`);

  const count = {};
  for (const bd of buildings) if (inPlay(bd)) count[bd.kind] = (count[bd.kind] || 0) + 1;
  console.log(`${town.name}: turned ${data.rotation}°, ${buildings.length} buildings, ${roads.length} roads, ` +
    `${waters.length} waterways, ${areas.length} areas, ${trees.length} trees`);
  console.log('  places inside the play area:', count);
  if (Object.keys(added).length) console.log('  given to ordinary buildings to reach the minimums:', added);
  console.log(`  wrote ${path.relative(process.cwd(), outFile)} (${Math.round(fs.statSync(outFile).size / 1024)} KB)`);
}

(async () => {
  const ids = process.argv.slice(2);
  for (const id of ids.length ? ids : Object.keys(TOWNS)) await buildTown(id);
})().catch(err => {
  console.error(err.message);
  process.exit(1);
});
