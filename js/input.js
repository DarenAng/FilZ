'use strict';
// Keyboard and mouse. Keys are tracked by their physical position, so Shift+1 still reads as "1".

function keyName(e) {
  const c = e.code || '';
  if (c.startsWith('Key')) return c.slice(3).toLowerCase();
  if (c.startsWith('Digit')) return c.slice(5);
  if (/^Numpad\d$/.test(c)) return c.slice(6);
  if (c === 'ShiftLeft' || c === 'ShiftRight') return 'shift';
  if (c === 'Space') return ' ';
  return (e.key || '').toLowerCase();
}

const Input = {
  keys: new Set(),
  pressed: new Set(),
  mouse: { x: 0, y: 0, left: false, right: false, leftPressed: false, rightPressed: false },
  wheel: 0,
  touch: false,                                   // playing on a touch screen (see touch.js)
  stick: { active: false, x: 0, y: 0, mag: 0 },   // the on-screen stick, -1..1
  aimUntil: 0,                                    // face the tapped point until this time
  remap: false,                                   // while playing, the keys you chose stand for the default ones
  capture: null,                                  // choosing a key in the pause menu: the next key goes here
  held: new Map(),                                // key down -> what it was taken as

  init(canvas) {
    window.addEventListener('keydown', e => {
      const raw = keyName(e);
      // Typing your name: the letters are not game keys (Enter and Esc still finish).
      const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
      if (typing && raw !== 'enter' && raw !== 'escape') return;
      // Choosing a key in the pause menu: this one is the answer, not a game key.
      if (this.capture) {
        e.preventDefault();
        if (e.repeat) return;
        const answer = this.capture;
        this.capture = null;
        answer(raw);
        return;
      }
      const k = this.remap ? Keys.translate(raw) : raw;
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'tab'].includes(raw) || (k && k !== raw)) e.preventDefault();
      if (!k) return; // a default key you moved to another action
      this.held.set(raw, k);
      if (!this.keys.has(k)) this.pressed.add(k);
      this.keys.add(k);
    });
    window.addEventListener('keyup', e => {
      const raw = keyName(e);
      this.keys.delete(this.held.has(raw) ? this.held.get(raw) : raw);
      this.held.delete(raw);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.held.clear();
      this.mouse.left = false;
      this.mouse.right = false;
    });
    const track = e => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - r.left;
      this.mouse.y = e.clientY - r.top;
    };
    window.addEventListener('mousemove', track);
    canvas.addEventListener('mousedown', e => {
      if (this.touch && this.touchUntil > performance.now()) return; // a finger, already handled in touch.js
      track(e);
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) { this.mouse.right = true; this.mouse.rightPressed = true; }
    });
    window.addEventListener('mouseup', e => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      // Pixels scrolled (mouse wheels report lines or pages on some systems).
      this.wheel += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    }, { passive: false });
  },

  down(k) { return this.keys.has(k); },
  hit(k) { return this.pressed.has(k); },
  // A key pressed by an on-screen button: hit for one frame.
  tap(k) { this.pressed.add(k); },
  // An on-screen button held down like a key.
  hold(k, on) {
    if (on && !this.keys.has(k)) this.pressed.add(k);
    if (on) this.keys.add(k);
    else this.keys.delete(k);
  },

  endFrame() {
    this.pressed.clear();
    this.mouse.leftPressed = false;
    this.mouse.rightPressed = false;
    this.wheel = 0;
  },
};
