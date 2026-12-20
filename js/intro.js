'use strict';
// The intro, after you pick your role: your new town on a quiet morning, the camera coming down
// from over it to your home, and four lines about what is coming. Enter, Esc or Skip goes on to
// the map. The words sit in the overlay (see UI.introCard); this moves the camera and swaps them.

const Intro = {
  LEN: 16, // seconds
  LINES: [
    { at: 0.8, kicker: 'Day 1 · 06:30', line: 'A quiet morning in Nasugbu.' },
    { at: 4.6, line: 'The radio says something is spreading, town to town.', sub: 'The army is opening an evacuation camp.' },
    { at: 8.4, line: 'By 2 pm it will be here.', sub: 'Police and soldiers are setting up checkpoints. They keep ammo crates.' },
    { at: 12, line: 'Get ready. Then get out.' },
  ],
  on: false,
  t: 0,
  shown: -1,
  game: null,
  from: null,
  to: null,

  // Which line is up at time t (-1 before the first). The last one stays to the end.
  lineAt(t) {
    let i = -1;
    this.LINES.forEach((l, k) => { if (t >= l.at) i = k; });
    return i;
  },

  // The camera k of the way (0 to 1) from one spot to the other, easing in and out.
  camAt(k, from, to) {
    const c = Math.min(1, Math.max(0, k));
    const e = c * c * (3 - 2 * c);
    return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, zoom: from.zoom + (to.zoom - from.zoom) * e };
  },

  // A new run has just been made: start over the town, toward its middle, and end on your home.
  begin(game) {
    this.on = true;
    this.game = game;
    this.t = 0;
    this.shown = -1;
    game.demo = true; // the whole town shows, not just what you can see
    const home = { x: game.home.cx, y: game.home.cy };
    const dx = game.map.w / 2 - home.x;
    const dy = game.map.h / 2 - home.y;
    const d = Math.hypot(dx, dy) || 1;
    const far = Math.min(70, d);
    this.from = { x: home.x + (dx / d) * far, y: home.y + (dy / d) * far, zoom: 0.55 };
    this.to = { x: home.x, y: home.y, zoom: 1.05 };
    this.place(0);
  },

  place(k) {
    const c = this.camAt(k, this.from, this.to);
    this.game.renderer.free = { x: c.x, y: c.y, zoom: c.zoom, snap: true };
  },

  // Every frame of the intro. True once it has played to the end.
  tick(dt) {
    if (!this.on) return false;
    this.t += dt;
    this.place(this.t / this.LEN);
    const cap = typeof document !== 'undefined' && document.getElementById('intro-cap');
    if (cap) {
      const i = this.lineAt(this.t);
      if (i !== this.shown) {
        // The old words have already gone (below), so the new ones can go in unseen, then show.
        this.shown = i;
        const l = this.LINES[i] || {};
        cap.querySelector('.tr-kicker').textContent = l.kicker || '';
        cap.querySelector('.tr-line').textContent = l.line || '';
        cap.querySelector('.tr-sub').textContent = l.sub || '';
        clearTimeout(this.capT);
        if (i >= 0) this.capT = setTimeout(() => cap.classList.add('in'), 60);
      }
      // Fade the words out a moment before the next line, and before the end.
      const next = this.LINES[i + 1];
      const until = next ? next.at : this.LEN;
      if (until - this.t < 0.6) cap.classList.remove('in');
      const bar = document.querySelector('.intro-view .tr-bar i');
      if (bar) bar.style.width = (Math.min(1, this.t / this.LEN) * 100).toFixed(2) + '%';
    }
    return this.t >= this.LEN;
  },

  // Done or skipped: the camera follows you again.
  stop() {
    if (!this.on) return;
    this.on = false;
    clearTimeout(this.capT);
    const g = this.game;
    g.demo = false;
    g.renderer.free = null;
    g.renderer.snapCamera();
  },
};
