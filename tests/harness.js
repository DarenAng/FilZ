'use strict';
// Loads the game's classic scripts into a Node vm, with stand-ins for the browser bits they touch.
// Run a test from the game folder: node tests/save_test.js
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.join(__dirname, '..');

const GAME_FILES = [
  'data/nasugbu.js', 'js/config.js', 'js/look.js', 'js/map.js', 'js/rooms.js', 'js/noise.js',
  'js/pathfind.js', 'js/entities.js', 'js/settings.js', 'js/game.js', 'js/driving.js',
  'js/evac.js', 'js/soldiers.js', 'js/save.js', 'js/intro.js', 'js/status.js',
];

// A localStorage that keeps its values in a Map (and can be looked at by the test).
function fakeStorage() {
  const m = new Map();
  return {
    map: m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    clear: () => m.clear(),
  };
}

// files: paths from the game folder; extra: more globals (or replacements) for the context.
function load(files = GAME_FILES, extra = {}) {
  const keys = new Set();
  const pressed = new Set();
  const ctx = {
    window: {}, console, Math, JSON, Date, Promise, setTimeout, clearTimeout,
    performance: { now: () => 0 },
    location: { protocol: 'http:', hostname: 'localhost' },
    localStorage: fakeStorage(),
    Sound: { play() {}, engineHum() {} },
    Input: {
      keys, pressed, touch: false, stick: { active: false, x: 0, y: 0, mag: 0 }, aimUntil: 0,
      down: k => keys.has(k), hit: k => pressed.has(k),
      mouse: { x: 0, y: 0, leftPressed: false, rightPressed: false },
    },
    ...extra,
  };
  vm.createContext(ctx);
  // Top-level const/class names stay script-scoped in a vm, so the tests reach them through
  // __expose, which the last line fills with every name the tests use.
  const code = files.map(f => {
    const full = path.join(ROOT, f);
    if (fs.existsSync(full)) return fs.readFileSync(full, 'utf8');
    console.log('(missing ' + f + ')');
    return '';
  }).join('\n;\n');
  vm.runInContext(code + '\n;globalThis.__expose = n => eval(n);', ctx, { filename: 'game.js' });
  return ctx;
}

// A tiny runner: check(name, fn) prints PASS/FAIL; done() sets the exit code.
function runner() {
  let failed = 0;
  const pending = [];
  return {
    // Checks run one after another, in order (they may share storage).
    check(name, fn) { pending.push({ name, fn }); },
    async done() {
      for (const { name, fn } of pending) {
        try {
          const note = await fn();
          console.log('PASS ' + name + (note ? ' (' + note + ')' : ''));
        } catch (e) {
          failed++;
          console.log('FAIL ' + name + ': ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
        }
      }
      console.log(failed ? failed + ' failed' : 'all passed');
      process.exitCode = failed ? 1 : 0;
    },
  };
}

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  if (sa !== sb) throw new Error((msg ? msg + ': ' : '') + sa.slice(0, 160) + ' !== ' + sb.slice(0, 160));
}

module.exports = { load, GAME_FILES, fakeStorage, runner, assert, eq, ROOT };
