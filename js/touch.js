'use strict';
// Playing on a phone or tablet: a stick for the left thumb, buttons for the right, tap the street to aim.
// Touch mode turns on by itself on a touch screen (or with ?touch=1 in the address) and off at a key press.

const TOUCH_HELP = [
  ['Left thumb', 'Drag on the left half to move. Push all the way to run.'],
  ['Tap', 'Tap the street to turn that way and strike or shoot.'],
  ['ACT', 'Strike or shoot, aimed at the nearest one you can see · horn while driving'],
  ['BASH', 'Hit with the stock or the pistol, or shove them back. Quiet, no shot.'],
  ['USE', 'Open · search · drive. Hold it to board up.'],
  ['BAG', 'Eat, drink, bandage, wear clothes, swap weapons'],
  ['MAP', 'The town map: home, the evacuation camp, checkpoints'],
  ['Others', 'Throw · reload or rest · sneak · flashlight · pause'],
  ['Bottom bar', 'Tap 1 or 2 to hold that weapon'],
];

// The buttons: [id, label, key or action, how it is pressed]
const TOUCH_BUTTONS = [
  ['act', 'SHOVE', ' ', 'tap'],
  ['bash', 'BASH', 'v', 'tap'],
  ['use', 'USE', 'e', 'hold'],
  ['throw', 'THROW', 'q', 'tap'],
  ['reload', 'RELOAD', 'r', 'tap'],
  ['sneak', 'SNEAK', 'c', 'tap'],
  ['light', 'LIGHT', 'b', 'tap'],
];
const TOUCH_TOOLS = [
  ['bag', 'BAG', 'g'],
  ['map', 'MAP', 'f'],
  ['zoomout', '−', 'zoomout'],
  ['zoomin', '+', 'zoomin'],
  ['sound', 'SOUND', 'm'],
  ['full', 'FULL', 'fullscreen'],
  ['pause', 'II', 'pause'],
];

const Touch = {
  on: false,
  stickId: null,
  stickBase: { x: 0, y: 0 },
  aimId: null,
  radius: 56,
  last: '',

  init(game, renderer, actions) {
    this.game = game;
    this.renderer = renderer;
    this.actions = actions;
    this.root = document.getElementById('touch');
    this.buildPad();

    const q = location.search;
    const phone = window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches;
    this.set(/[?&]touch=1/.test(q) || (phone && !/[?&]touch=0/.test(q)));
    // A finger anywhere switches to touch; a real key press switches back.
    window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') this.set(true); }, true);
    window.addEventListener('keydown', e => { if (e.isTrusted && !/[?&]touch=1/.test(q)) this.set(false); });

    const c = renderer.canvas;
    c.addEventListener('pointerdown', e => this.canvasDown(e), { passive: false });
    window.addEventListener('pointermove', e => this.canvasMove(e));
    window.addEventListener('pointerup', e => this.canvasUp(e));
    window.addEventListener('pointercancel', e => this.canvasUp(e));
    // Keep the page itself from scrolling or zooming under your thumbs.
    document.addEventListener('touchmove', e => {
      if (this.on && !e.target.closest('.overlay, #invpanel')) e.preventDefault();
    }, { passive: false });
    document.addEventListener('dblclick', e => { if (this.on) e.preventDefault(); });
  },

  set(on) {
    if (this.on === on) return;
    this.on = on;
    Input.touch = on;
    document.body.classList.toggle('touch', on);
    if (!on) this.release();
    if (this.actions.refreshOverlay) this.actions.refreshOverlay();
    if (on && innerHeight > innerWidth && this.game.state === 'play') this.game.toast('Turn your phone sideways for a wider view.');
  },

  buildPad() {
    const pad = document.createElement('div');
    pad.id = 'touch-pad';
    const tools = document.createElement('div');
    tools.id = 'touch-tools';
    this.btn = {};
    for (const [id, label, key, how] of TOUCH_BUTTONS) {
      const b = document.createElement('button');
      b.className = 'tbtn t-' + id;
      b.innerHTML = `<b>${label}</b><small></small>`;
      pad.appendChild(b);
      this.btn[id] = b;
      this.wire(b, down => {
        if (id === 'act' && down) this.autoAim();
        if (how === 'hold') Input.hold(key, down);
        else if (down) Input.tap(key);
      });
    }
    for (const [id, label, what] of TOUCH_TOOLS) {
      const b = document.createElement('button');
      b.className = 'tbtn tool t-' + id;
      b.innerHTML = `<b>${label}</b>`;
      tools.appendChild(b);
      this.btn[id] = b;
      this.wire(b, down => {
        if (!down) return;
        if (what === 'pause') this.actions.pause();
        else if (what === 'zoomin') this.renderer.zoomBy(-160);
        else if (what === 'zoomout') this.renderer.zoomBy(160);
        else if (what === 'fullscreen') this.fullscreen();
        else Input.tap(what);
      });
    }
    if (!document.fullscreenEnabled) this.btn.full.classList.add('gone');
    this.stickEl = document.createElement('div');
    this.stickEl.id = 'stick';
    this.stickEl.innerHTML = '<i></i>';
    this.knob = this.stickEl.firstChild;
    this.root.append(this.stickEl, pad, tools);
  },

  // Press and release on a button, with the finger captured so sliding off still lets go.
  wire(el, fn) {
    let held = null;
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      held = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch { /* not supported */ }
      el.classList.add('down');
      Sound.init();
      fn(true);
    });
    const up = e => {
      if (held !== e.pointerId) return;
      held = null;
      el.classList.remove('down');
      fn(false);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', e => e.preventDefault());
  },

  fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  },

  // ------------------------------------------------------------ the stick and tap-to-aim

  canvasDown(e) {
    if (e.pointerType !== 'touch') return;
    e.preventDefault();
    Input.touchUntil = performance.now() + 1000;
    Sound.init();
    if (this.stickId === null && e.clientX < innerWidth * 0.45) {
      this.stickId = e.pointerId;
      this.stickBase = { x: e.clientX, y: e.clientY };
      this.stickEl.style.left = e.clientX + 'px';
      this.stickEl.style.top = e.clientY + 'px';
      this.stickEl.classList.add('on');
      this.moveStick(e.clientX, e.clientY);
      return;
    }
    if (this.aimId === null) {
      this.aimId = e.pointerId;
      this.aim(e.clientX, e.clientY);
      Input.mouse.leftPressed = true; // tap = strike or shoot, as a click does
    }
  },

  canvasMove(e) {
    if (e.pointerId === this.stickId) this.moveStick(e.clientX, e.clientY);
    else if (e.pointerId === this.aimId) this.aim(e.clientX, e.clientY);
  },

  canvasUp(e) {
    if (e.pointerId === this.stickId) {
      this.stickId = null;
      Input.stick.active = false;
      Input.stick.mag = 0;
      this.stickEl.classList.remove('on');
    } else if (e.pointerId === this.aimId) {
      this.aimId = null;
    }
  },

  moveStick(x, y) {
    const R = this.radius;
    let dx = x - this.stickBase.x;
    let dy = y - this.stickBase.y;
    const d = Math.hypot(dx, dy);
    // Drag past the edge and the stick follows your thumb.
    if (d > R * 1.25) {
      const k = (d - R * 1.25) / d;
      this.stickBase.x += dx * k;
      this.stickBase.y += dy * k;
      this.stickEl.style.left = this.stickBase.x + 'px';
      this.stickEl.style.top = this.stickBase.y + 'px';
      dx = x - this.stickBase.x;
      dy = y - this.stickBase.y;
    }
    const m = Math.min(1, Math.hypot(dx, dy) / R);
    const a = Math.atan2(dy, dx);
    Input.stick.active = true;
    Input.stick.mag = m;
    Input.stick.x = m > 0.01 ? Math.cos(a) * m : 0;
    Input.stick.y = m > 0.01 ? Math.sin(a) * m : 0;
    this.knob.style.transform = `translate(${Math.cos(a) * m * R}px, ${Math.sin(a) * m * R}px)`;
  },

  aim(x, y) {
    const r = this.renderer.canvas.getBoundingClientRect();
    Input.mouse.x = x - r.left;
    Input.mouse.y = y - r.top;
    Input.aimUntil = performance.now() + 900;
  },

  // ACT: turn to the nearest one you can see within reach, if any, before you swing or fire.
  autoAim() {
    const g = this.game;
    const p = g.player;
    if (g.state !== 'play' || p.vehicle) return;
    const gun = p.gunInHand();
    const reach = gun ? ITEMS[gun].range || 14 : 2.4;
    let best = null;
    let bestD = reach;
    for (const z of g.zombies) {
      if (z.dead) continue;
      const d = Math.hypot(z.x - p.x, z.y - p.y);
      if (d < bestD && hasLineOfSight(g.map, p.x, p.y, z.x, z.y)) {
        bestD = d;
        best = z;
      }
    }
    if (!best) return;
    const s = this.renderer.worldToScreen(best.x, best.y);
    Input.mouse.x = s.x;
    Input.mouse.y = s.y;
    Input.aimUntil = performance.now() + 600;
    p.angle = Math.atan2(best.y - p.y, best.x - p.x);
  },

  release() {
    this.stickId = null;
    this.aimId = null;
    Input.stick.active = false;
    Input.stick.mag = 0;
    if (this.stickEl) this.stickEl.classList.remove('on');
    for (const k of ['e', ' ']) Input.keys.delete(k);
  },

  // ------------------------------------------------------------ labels that follow what you can do

  sync(game) {
    const p = game.player;
    const t = game.targets;
    const gun = p.gunInHand();
    const playing = game.state === 'play' && !p.dead;
    let act = p.vehicle ? 'HORN' : gun ? 'SHOOT' : p.meleeInHand() ? 'STRIKE' : 'SHOVE';
    if (gun && p.loaded[gun] === 0) act = 'EMPTY';
    let use = 'USE';
    let useSub = '';
    if (p.vehicle) use = 'EXIT';
    else if (t.use) {
      const u = t.use;
      use = u.kind === 'search' ? 'SEARCH' : u.kind === 'vehicle' ? 'DRIVE'
        : u.kind === 'heli' ? 'BOARD' : u.kind === 'crate' ? 'AMMO' : u.kind === 'supply' ? 'TAKE' : u.o.open ? 'CLOSE' : 'OPEN';
      if (t.board) useSub = 'hold: board';
    } else if (t.board) use = 'BOARD';
    if (t.board && !t.use) useSub = 'hold';
    const restMode = game.resting || !gun || t.rest;
    const reloadOn = playing && !p.vehicle && (game.resting || t.rest || (gun && p.loaded[gun] < ITEMS[gun].mag));
    const reload = game.resting ? 'GET UP' : restMode ? 'REST' : 'RELOAD';
    const throwOn = playing && !p.vehicle && p.inv.some(id => id && ITEMS[id].kind === 'throw');
    const sig = [act, use, useSub, reloadOn, reload, throwOn, p.sneak, p.flashlight, !!p.vehicle, !!(t.use || t.board), Sound.muted, game.invOpen, playing].join('|');
    if (sig === this.last) return;
    this.last = sig;
    const set = (id, label, sub) => {
      const el = this.btn[id];
      el.querySelector('b').textContent = label;
      const s = el.querySelector('small');
      if (s) s.textContent = sub || '';
    };
    set('act', act);
    set('use', use, useSub);
    this.btn.use.classList.toggle('idle', !p.vehicle && !t.use && !t.board);
    set('reload', reload);
    this.btn.reload.classList.toggle('gone', !reloadOn);
    this.btn.throw.classList.toggle('gone', !throwOn);
    this.btn.bash.classList.toggle('gone', !playing || !!p.vehicle);
    this.btn.sneak.classList.toggle('on', p.sneak);
    this.btn.sneak.classList.toggle('gone', !!p.vehicle);
    this.btn.light.classList.toggle('on', p.flashlight);
    this.btn.light.classList.toggle('gone', !!p.vehicle);
    this.btn.sound.classList.toggle('on', !Sound.muted);
    this.btn.bag.classList.toggle('on', game.invOpen);
  },
};
