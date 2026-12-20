'use strict';
// Choosing a home: the whole town from above. Click a house: that is where you start.

const PICK_GROUND = {
  [T.GRASS]: [62, 87, 52], [T.JUNGLE]: [27, 51, 32], [T.TREE]: [47, 79, 42], [T.ROAD]: [96, 99, 101],
  [T.BARRIER]: [168, 74, 60], [T.VEHICLE]: [96, 99, 101], [T.PAVED]: [122, 118, 108], [T.DIRT]: [110, 94, 68],
  [T.WATER]: [43, 88, 102], [T.PADDY]: [63, 95, 77], [T.COURT]: [143, 90, 58], [T.DIKE]: [111, 106, 67],
  [T.FURN]: [62, 87, 52],
};
const PICK_WALL = [38, 33, 29];
const PICK_FLOOR = {
  house: [128, 113, 95], home: [128, 113, 95], store: [217, 178, 74], pharmacy: [63, 170, 110],
  market: [200, 84, 66], school: [74, 120, 184], chapel: [224, 214, 191], hall: [93, 122, 154],
  health: [236, 230, 220], hardware: [214, 126, 54], eatery: [205, 140, 60],
};
const PLACE_NAMES = {
  house: 'House', home: 'House', store: 'Store', pharmacy: 'Pharmacy', market: 'Market', school: 'School',
  chapel: 'Church', hall: 'Office', health: 'Clinic', hardware: 'Hardware store', eatery: 'Eatery',
};
// Places marked on the map, most useful first.
const PICK_MARKS = [
  { type: 'pharmacy', color: '#3faa6e', label: 'Pharmacy' },
  { type: 'health', color: '#ece6dc', label: 'Clinic' },
  { type: 'hardware', color: '#d67e36', label: 'Hardware' },
  { type: 'market', color: '#c85442', label: 'Market' },
  { type: 'hall', sign: 'POLICE', color: '#5b8de0', label: 'Police' },
  { type: 'store', color: '#d9b24a', label: 'Store' },
];

const Picker = {
  canvas: null,
  ctx: null,
  game: null,
  image: null,
  imageStamp: -1,
  view: { x: 0, y: 0, s: 1 }, // the map tile at the middle of the screen, and pixels per tile
  cssW: 1,
  cssH: 1,
  dpr: 1,
  hover: -1,
  selected: -1,
  drag: null,
  places: [],

  attach(game) {
    this.game = game;
    // 'route': the town map at the start of a run (and on F): look only, nothing to choose.
    this.mode = game.state === 'map' ? 'route' : 'pick';
    this.canvas = document.getElementById('pick-canvas');
    this.ctx = this.canvas.getContext('2d');
    if (this.imageStamp !== game.mapStamp) this.buildImage();
    this.selected = game.homeIndex;
    this.hover = -1;
    this.resize();
    if (this.mode === 'route') this.fitRoute();
    else this.focus(this.selected, true);

    const c = this.canvas;
    // Mouse, pen and fingers alike: drag to move, two fingers to pinch-zoom, tap or click to choose.
    const pts = new Map();
    let pinch = null;
    const spread = () => {
      const [a, b] = [...pts.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    this.on = {
      down: e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 1) {
          this.drag = { x: e.clientX, y: e.clientY, vx: this.view.x, vy: this.view.y, moved: false };
        } else if (pts.size === 2) {
          this.drag = null;
          pinch = spread();
        }
      },
      move: e => {
        const r = c.getBoundingClientRect();
        if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch) {
          if (pts.size === 2) {
            const s = spread();
            this.zoomAt(s.x - r.left, s.y - r.top, s.d / Math.max(1, pinch.d));
            pinch = s;
          }
          return;
        }
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        if (this.drag && pts.has(e.pointerId)) {
          const dx = e.clientX - this.drag.x;
          const dy = e.clientY - this.drag.y;
          if (Math.abs(dx) + Math.abs(dy) > 4) this.drag.moved = true;
          if (this.drag.moved) {
            this.view.x = this.drag.vx - dx / this.view.s;
            this.view.y = this.drag.vy - dy / this.view.s;
            this.clampView();
          }
        }
        if (e.pointerType !== 'mouse' || this.mode === 'route') return;
        const inside = mx >= 0 && my >= 0 && mx < r.width && my < r.height;
        this.setHover(inside ? this.buildingUnder(mx, my) : -1);
      },
      up: e => {
        if (!pts.has(e.pointerId)) return;
        pts.delete(e.pointerId);
        if (pinch) {
          // Lifting the fingers after a pinch never picks a house.
          if (pts.size === 0) pinch = null;
          this.drag = null;
          return;
        }
        if (e.type === 'pointerup' && this.drag && !this.drag.moved && this.mode === 'pick') {
          const r = c.getBoundingClientRect();
          const id = this.buildingUnder(e.clientX - r.left, e.clientY - r.top);
          if (id >= 0 && this.map().buildings[id].canHome) this.select(id);
          else this.setHover(id);
        }
        this.drag = null;
      },
      wheel: e => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.pow(1.0018, -e.deltaY));
      },
      resize: () => this.resize(),
    };
    c.addEventListener('pointerdown', this.on.down);
    c.addEventListener('wheel', this.on.wheel, { passive: false });
    window.addEventListener('pointermove', this.on.move);
    window.addEventListener('pointerup', this.on.up);
    window.addEventListener('pointercancel', this.on.up);
    window.addEventListener('resize', this.on.resize);
    this.updateInfo();
  },

  detach() {
    if (!this.canvas) return;
    this.canvas.removeEventListener('pointerdown', this.on.down);
    this.canvas.removeEventListener('wheel', this.on.wheel);
    window.removeEventListener('pointermove', this.on.move);
    window.removeEventListener('pointerup', this.on.up);
    window.removeEventListener('pointercancel', this.on.up);
    window.removeEventListener('resize', this.on.resize);
    this.canvas = null;
    this.drag = null;
  },

  map() { return this.game.map; },

  // The whole town as one small picture, one pixel per tile.
  buildImage() {
    const m = this.map();
    const n = m.w * m.h;
    const c = document.createElement('canvas');
    c.width = m.w;
    c.height = m.h;
    const g = c.getContext('2d');
    const img = g.createImageData(m.w, m.h);
    const d = img.data;
    for (let k = 0; k < n; k++) {
      const t = m.tiles[k];
      const id = m.bld[k];
      let col;
      if (id >= 0) col = t === T.WALL || t === T.WINDOW ? PICK_WALL : PICK_FLOOR[m.buildings[id].type] || PICK_FLOOR.house;
      else col = PICK_GROUND[t] || PICK_GROUND[T.GRASS];
      d[k * 4] = col[0];
      d[k * 4 + 1] = col[1];
      d[k * 4 + 2] = col[2];
      d[k * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.image = c;
    this.imageStamp = this.game.mapStamp;
    this.places = [];
    for (const mark of PICK_MARKS) {
      for (const b of m.buildings) {
        const match = mark.sign ? b.signText === mark.sign : b.type === mark.type;
        if (match && !b.solid) this.places.push({ b, mark });
      }
    }
  },

  resize() {
    if (!this.canvas) return;
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssW = Math.max(1, r.width);
    this.cssH = Math.max(1, r.height);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.clampView();
  },

  fitScale() {
    const m = this.map();
    return Math.min(this.cssW / m.w, this.cssH / m.h) * 0.96;
  },

  clampView() {
    const m = this.map();
    this.view.s = clamp(this.view.s, this.fitScale(), 12);
    this.view.x = clamp(this.view.x, 0, m.w);
    this.view.y = clamp(this.view.y, 0, m.h);
  },

  focus(id, zoom) {
    const b = this.map().buildings[id];
    if (!b) {
      this.view = { x: this.map().w / 2, y: this.map().h / 2, s: this.fitScale() };
      return;
    }
    this.view.x = b.cx;
    this.view.y = b.cy;
    if (zoom) this.view.s = Math.min(this.cssW, this.cssH) / 320;
    this.clampView();
  },

  // Home, the camp and where you are, all on screen at once.
  fitRoute() {
    const g = this.game;
    const pts = [g.homeCenter, g.player];
    if (g.camp) pts.push(g.camp);
    const xs = pts.map(p => p.x);
    const ys = pts.map(p => p.y);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    this.view.x = (x0 + x1) / 2;
    this.view.y = (y0 + y1) / 2;
    this.view.s = Math.min(this.cssW / (x1 - x0 + 160), this.cssH / (y1 - y0 + 160));
    this.clampView();
  },

  zoomAt(mx, my, factor) {
    const before = this.screenToMap(mx, my);
    this.view.s = clamp(this.view.s * factor, this.fitScale(), 12);
    const after = this.screenToMap(mx, my);
    this.view.x += before.x - after.x;
    this.view.y += before.y - after.y;
    this.clampView();
  },

  screenToMap(mx, my) {
    return { x: this.view.x + (mx - this.cssW / 2) / this.view.s, y: this.view.y + (my - this.cssH / 2) / this.view.s };
  },

  buildingUnder(mx, my) {
    const p = this.screenToMap(mx, my);
    const b = this.map().buildingAt(Math.floor(p.x), Math.floor(p.y));
    return b && !b.solid ? b.id : -1;
  },

  setHover(id) {
    if (id === this.hover) return;
    this.hover = id;
    this.updateInfo();
  },

  select(id) {
    this.selected = id;
    Sound.play('pickup', 0.6);
    this.updateInfo();
  },

  random() {
    const m = this.map();
    const list = m.buildings.filter(b => b.canHome && Math.hypot(b.cx - m.w / 2, b.cy - m.h / 2) < 400);
    if (!list.length) return;
    const b = list[Math.floor(Math.random() * list.length)];
    this.select(b.id);
    this.focus(b.id, false);
  },

  // Straight-line distance from a building to the nearest place of a kind, in metres.
  nearest(b, label) {
    let best = Infinity;
    for (const p of this.places) {
      if (p.mark.label !== label) continue;
      best = Math.min(best, Math.hypot(p.b.cx - b.cx, p.b.cy - b.cy));
    }
    return best;
  },

  streetOf(b) {
    const m = this.map();
    const d = b.doors[0];
    if (!d) return null;
    for (let i = 1; i <= 8; i++) {
      const name = m.placeName(d.x + 0.5 + d.nx * i, d.y + 0.5 + d.ny * i);
      if (name && name !== 'Home') return name;
    }
    return null;
  },

  describe(b) {
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    const street = this.streetOf(b);
    const far = t => {
      const d = this.nearest(b, t);
      return Number.isFinite(d) ? `${Math.round(d / 10) * 10} m` : 'none nearby';
    };
    return `<p><b>House</b>, about ${w} × ${h} m${street ? `, on ${street}` : ''}.</p>
      <p class="pick-dist">Nearest pharmacy: ${far('Pharmacy')} &middot; clinic: ${far('Clinic')} &middot; hardware: ${far('Hardware')} &middot; police: ${far('Police')}</p>`;
  },

  updateInfo() {
    const info = document.getElementById('pick-info');
    const hover = document.getElementById('pick-hover');
    if (!info || !hover || this.mode === 'route') return;
    const m = this.map();
    const sel = m.buildings[this.selected];
    info.innerHTML = sel ? this.describe(sel) : '<p>Click a house on the map.</p>';
    const h = m.buildings[this.hover];
    let text = '&nbsp;';
    if (h && h.id !== this.selected) {
      const label = h.name || PLACE_NAMES[h.type] || 'Building';
      text = h.canHome ? `${label}: click to live here` : `${label}: you can't live here`;
    }
    hover.innerHTML = text;
  },

  draw(time) {
    if (!this.canvas) return;
    const ctx = this.ctx;
    const dpr = this.dpr;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const v = this.view;
    const s = v.s * dpr;
    const ox = W / 2 - v.x * s;
    const oy = H / 2 - v.y * s;
    const m = this.map();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0f12';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(s, 0, 0, s, ox, oy);
    ctx.imageSmoothingEnabled = v.s < 1.5;
    ctx.drawImage(this.image, 0, 0);

    const fill = (id, color) => {
      const b = m.buildings[id];
      if (!b) return;
      ctx.fillStyle = color;
      for (const k of b.tiles) ctx.fillRect(k % m.w, (k / m.w) | 0, 1, 1);
    };
    if (this.hover >= 0 && this.hover !== this.selected) {
      fill(this.hover, m.buildings[this.hover].canHome ? 'rgba(240, 196, 106, 0.75)' : 'rgba(255, 110, 90, 0.45)');
    }
    fill(this.selected, '#f0c46a');

    // Useful places, as dots, with names once you zoom in.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `600 ${Math.round(11 * dpr)}px "Segoe UI", Arial, sans-serif`;
    ctx.textBaseline = 'middle';
    for (const { b, mark } of this.places) {
      if (mark.type === 'store' && v.s < 1.1) continue;
      const x = ox + b.cx * s;
      const y = oy + b.cy * s;
      if (x < -50 || y < -20 || x > W + 50 || y > H + 20) continue;
      const r = (mark.type === 'store' ? 3 : 4.5) * dpr;
      ctx.fillStyle = mark.color;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (v.s >= 1.6 && mark.type !== 'store') {
        ctx.lineWidth = 3 * dpr;
        ctx.strokeText(mark.label, x + r + 4 * dpr, y);
        ctx.fillText(mark.label, x + r + 4 * dpr, y);
      }
    }

    // The way out: a moving dashed line from home to the evacuation camp, and the checkpoints.
    const g = this.game;
    const label = (text, x, y, color, size = 13) => {
      ctx.font = `800 ${Math.round(size * dpr)}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4 * dpr;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.textAlign = 'left';
    };
    if (this.mode === 'route' && g.camp) {
      const c = g.camp;
      const hx = ox + g.homeCenter.x * s;
      const hy = oy + g.homeCenter.y * s;
      const cx = ox + c.x * s;
      const cy = oy + c.y * s;
      ctx.save();
      ctx.setLineDash([9 * dpr, 7 * dpr]);
      ctx.lineDashOffset = -time * 24 * dpr;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.lineWidth = 5 * dpr;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.strokeStyle = '#f3efe4';
      ctx.lineWidth = 2.5 * dpr;
      ctx.stroke();
      ctx.restore();
      const d = Math.round(Math.hypot(c.x - g.homeCenter.x, c.y - g.homeCenter.y) / 10) * 10;
      label(d + ' m', (hx + cx) / 2, (hy + cy) / 2 - 12 * dpr, '#f3efe4', 12);

      // Police ones a blue diamond, army ones an olive square: a different shape, not only colour.
      for (const cp of g.checkpoints || []) {
        const x = ox + cp.x * s;
        const y = oy + cp.y * s;
        const police = cp.kind === 'police';
        ctx.fillStyle = police ? '#5b8de0' : '#9aa86a';
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 1.5 * dpr;
        ctx.beginPath();
        if (police) {
          const r = 5.5 * dpr;
          ctx.moveTo(x, y - r);
          ctx.lineTo(x + r, y);
          ctx.lineTo(x, y + r);
          ctx.lineTo(x - r, y);
          ctx.closePath();
        } else {
          ctx.rect(x - 4.5 * dpr, y - 4.5 * dpr, 9 * dpr, 9 * dpr);
        }
        ctx.fill();
        ctx.stroke();
        if (v.s >= 1.2) label(police ? 'Police' : 'Army', x, y - 12 * dpr, police ? '#b8cdf5' : '#c9d39c', 11);
      }

      // The camp: its fence, a pulsing ring and a label.
      const pulse = (time * 0.8 + 0.5) % 1;
      ctx.fillStyle = 'rgba(111, 207, 127, 0.35)';
      ctx.strokeStyle = '#6fcf7f';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(7 * dpr, CAMP.radius * s), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = `rgba(111, 207, 127, ${1 - pulse})`;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(7 * dpr, CAMP.radius * s) + pulse * 22 * dpr, 0, Math.PI * 2);
      ctx.stroke();
      label('EVACUATION CAMP', cx, cy - Math.max(7 * dpr, CAMP.radius * s) - 10 * dpr, '#8fe39d');
    }

    // Your home: a pulsing ring, and a label.
    const home = m.buildings[this.selected];
    if (home) {
      const x = ox + home.cx * s;
      const y = oy + home.cy * s;
      const pulse = (time * 0.8) % 1;
      ctx.strokeStyle = `rgba(240, 196, 106, ${1 - pulse})`;
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, (10 + pulse * 22) * dpr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = `800 ${Math.round(13 * dpr)}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4 * dpr;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText('HOME', x, y - 18 * dpr);
      ctx.fillStyle = '#f0c46a';
      ctx.fillText('HOME', x, y - 18 * dpr);
      ctx.textAlign = 'left';
    }

    // Where you are now (on the map you open while playing).
    if (this.mode === 'route' && Math.hypot(g.player.x - g.homeCenter.x, g.player.y - g.homeCenter.y) > 12) {
      const x = ox + g.player.x * s;
      const y = oy + g.player.y * s;
      ctx.fillStyle = '#5bb8ff';
      ctx.strokeStyle = '#0b0f12';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, 6 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      label('YOU', x, y - 14 * dpr, '#9bd3ff', 12);
    }

    // Which way is north (the map is turned so the streets line up).
    const north = (m.town && m.town.north) || [0, -1];
    const cx = W - 34 * dpr;
    const cy = 40 * dpr;
    ctx.fillStyle = 'rgba(10, 13, 16, 0.75)';
    ctx.beginPath();
    ctx.arc(cx, cy, 20 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ece6d8';
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    ctx.moveTo(cx - north[0] * 11 * dpr, cy - north[1] * 11 * dpr);
    ctx.lineTo(cx + north[0] * 11 * dpr, cy + north[1] * 11 * dpr);
    ctx.stroke();
    ctx.fillStyle = '#ece6d8';
    ctx.font = `800 ${Math.round(11 * dpr)}px "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('N', cx + north[0] * 26 * dpr, cy + north[1] * 26 * dpr + 1);
    ctx.textAlign = 'left';
  },
};
