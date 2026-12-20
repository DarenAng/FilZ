'use strict';
// Your settings (pause menu): sound, screen shake, and the keys you chose. Kept between visits.

const SETTINGS_KEY = 'filz-settings';

// The keys you can change. Each is named by its default key, which is what the game asks for:
// pressing the key you chose counts as pressing the default one. The mouse, the arrows, Enter and
// Esc stay as they are.
const KEY_ACTIONS = [
  ['w', 'Move up'],
  ['a', 'Move left'],
  ['s', 'Move down'],
  ['d', 'Move right'],
  ['shift', 'Run (loud)'],
  ['c', 'Sneak on / off (silent) · knife from behind: a silent kill'],
  ['e', 'Use: open, search, get in or out · hold: board up'],
  [' ', 'Punch, strike or shoot where you face · horn'],
  ['v', 'Bash: hit with the stock or the pistol, or shove'],
  ['q', 'Throw a bottle or firecracker'],
  ['1', 'Hold your primary weapon'],
  ['2', 'Hold your secondary weapon'],
  ['3', 'Hold your melee weapon'],
  ['r', 'Reload · rest on your bed'],
  ['b', 'Flashlight on / off'],
  ['g', 'Bag'],
  ['f', 'Town map'],
  ['m', 'Sound on / off'],
];
// Always the same.
const FIXED_KEYS = [
  ['Arrows', 'Move (as well)'],
  ['Right mouse (hold)', 'Aim: face the cursor'],
  ['Click while aiming', 'Punch, strike or shoot'],
  ['Wheel', 'Zoom in / out'],
  ['Esc', 'Pause · close the bag'],
];
const KEY_DEFAULTS = new Set(KEY_ACTIONS.map(a => a[0]));
// What the touch buttons are called, for the same keys.
const TOUCH_NAMES = { e: 'USE', ' ': 'ACT', v: 'BASH', r: 'RELOAD', q: 'THROW', c: 'SNEAK', b: 'LIGHT', g: 'BAG', f: 'MAP', m: 'SOUND' };

const TEXT_SIZES = ['normal', 'large'];
const HUD_MODES = ['full', 'minimal'];

const Settings = {
  volume: 80,      // 0..100
  shake: true,     // the view shakes when a gun goes off or you crash
  keys: {},        // default key -> the key you chose (only the ones you changed)
  text: 'normal',  // text size: 'normal' (the browser's own) or 'large'
  hud: 'full',     // 'full', or 'minimal': no guide, no place name, no item line

  load() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      if (Number.isFinite(s.volume)) this.volume = clamp(Math.round(s.volume), 0, 100);
      if (typeof s.shake === 'boolean') this.shake = s.shake;
      if (TEXT_SIZES.includes(s.text)) this.text = s.text;
      if (HUD_MODES.includes(s.hud)) this.hud = s.hud;
      if (s.keys && typeof s.keys === 'object') {
        for (const [def, key] of Object.entries(s.keys)) {
          if (KEY_DEFAULTS.has(def) && typeof key === 'string' && key && key !== def) this.keys[def] = key;
        }
      }
    } catch { /* nothing saved, or private mode */ }
    this.apply();
  },

  save() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ volume: this.volume, shake: this.shake, keys: this.keys, text: this.text, hud: this.hud }));
    } catch { /* private mode */ }
  },

  setText(v) {
    if (!TEXT_SIZES.includes(v)) return;
    this.text = v;
    this.save();
    this.apply();
  },

  setHud(v) {
    if (!HUD_MODES.includes(v)) return;
    this.hud = v;
    this.save();
    this.apply();
  },

  // Text size and HUD as classes on the page (the CSS does the rest).
  apply() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    document.documentElement.classList.toggle('text-large', this.text === 'large');
    document.documentElement.classList.toggle('hud-min', this.hud === 'minimal');
  },

  setVolume(v) {
    this.volume = clamp(Math.round(v), 0, 100);
    Sound.applyVolume();
    this.save();
  },
};

const Keys = {
  // The key you press for the action whose default key is def.
  get(def) { return Settings.keys[def] || def; },

  // Choose a key for an action. An action that had that key gets this one's old key (they swap).
  set(def, key) {
    if (!KEY_DEFAULTS.has(def) || !Keys.allowed(key)) return;
    const old = this.get(def);
    for (const [other] of KEY_ACTIONS) {
      if (other !== def && this.get(other) === key) this.put(other, old);
    }
    this.put(def, key);
    Settings.save();
  },
  put(def, key) {
    if (key === def) delete Settings.keys[def];
    else Settings.keys[def] = key;
  },

  reset() {
    Settings.keys = {};
    Settings.save();
  },

  changed() { return Object.keys(Settings.keys).length > 0; },

  // Enter and Esc work the menus, and the arrows always move.
  allowed(key) {
    return !!key && !['escape', 'enter', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'meta', 'os', 'contextmenu'].includes(key);
  },

  // A key pressed: the default key it stands for while you play. A default key you moved to
  // another action stands for nothing; any other key stands for itself.
  translate(key) {
    for (const [def] of KEY_ACTIONS) if (Settings.keys[def] === key) return def;
    if (Settings.keys[key]) return null;
    return key;
  },

  // How a key is written: 'E', 'Space', 'Shift', 'Tab', '1'.
  label(def) {
    return keyText(this.get(def));
  },
};

function keyText(key) {
  const named = { ' ': 'Space', shift: 'Shift', tab: 'Tab', control: 'Ctrl', alt: 'Alt', capslock: 'Caps Lock', backspace: 'Backspace', delete: 'Delete' };
  if (named[key]) return named[key];
  if (key.length === 1) return key.toUpperCase();
  return key.charAt(0).toUpperCase() + key.slice(1);
}

// Text with a key in it: {e} becomes the key you chose (or the touch button's name on a phone).
function keyify(text) {
  return String(text).replace(/\{([^}]+)\}/g, (m, k) => {
    const def = k === 'space' ? ' ' : k;
    if (!KEY_DEFAULTS.has(def)) return m;
    return Input.touch ? TOUCH_NAMES[def] || keyText(def) : Keys.label(def);
  });
}

Settings.load();
