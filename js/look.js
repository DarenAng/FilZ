'use strict';
// Your character: name, skin, hair, clothes and face, picked on the start screen (or the pause
// menu) and kept in this browser. The game only uses it to draw you, to show your face beside your
// name, and to put your name on the health panel.

const LOOK_KEY = 'filz-look';

const LOOK_OPTIONS = {
  skin: ['#f1c9a5', '#d9a77c', '#b98a5e', '#9a6b43', '#7a4f2e', '#553521'],
  hairStyle: [['short', 'Short'], ['long', 'Long'], ['ponytail', 'Ponytail'], ['bun', 'Bun'], ['cap', 'Cap'], ['shaved', 'Shaved']],
  hair: ['#1c1814', '#3b2a1e', '#6b4a2e', '#a0703c', '#d6b36e', '#8d8d8d', '#b8483a', '#3d5f85'],
  shirt: ['#2f6f8f', '#b8483a', '#3f7a4d', '#d9b23a', '#e8e4da', '#2f3236', '#8a5aa0', '#d97a3a'],
  sleeves: [['long', 'Long'], ['short', 'Short']],
  shoes: ['#2a2622', '#e8e4da', '#7a4a2e', '#3d5f85'],
  jacket: [['none', 'None'], ['hoodie', 'Hoodie'], ['jacket', 'Jacket'], ['vest', 'Vest']],
  jacketColor: ['#2f3236', '#4f5a3a', '#2a3550', '#9a3a32', '#7a7e82', '#a0805a', '#d9b23a', '#3b5a85'],
  pants: [['long', 'Pants'], ['shorts', 'Shorts'], ['skirt', 'Skirt']],
  pantsColor: ['#3b5a85', '#2a3550', '#25272b', '#b09a6a', '#5a6340', '#6e7276', '#6b4a2e', '#d8d4ca'],
  // Face.
  faceShape: [['oval', 'Oval'], ['round', 'Round'], ['square', 'Square'], ['long', 'Long'], ['heart', 'Heart']],
  eyes: [['round', 'Round'], ['almond', 'Almond'], ['big', 'Big'], ['narrow', 'Narrow'], ['tired', 'Tired']],
  eyeColor: ['#3b2a1e', '#6b4a2e', '#8a7a3a', '#4f6b7a', '#5a7a4a', '#2a2a2a'],
  brows: [['thin', 'Thin'], ['thick', 'Thick'], ['arched', 'Arched'], ['furrowed', 'Furrowed'], ['worried', 'Worried']],
  browColor: [['hair', 'Same as hair'], '#1c1814', '#3b2a1e', '#6b4a2e', '#a0703c', '#d6b36e', '#8d8d8d', '#e8e4da', '#b8483a', '#3d5f85'],
  nose: [['normal', 'Normal'], ['small', 'Small'], ['wide', 'Wide'], ['long', 'Long'], ['crooked', 'Crooked']],
  // Nobody is smiling now.
  mouth: [['neutral', 'Straight'], ['frown', 'Frown'], ['clenched', 'Gritted teeth'], ['worried', 'Worried'], ['open', 'Out of breath'], ['bitten', 'Biting lip']],
  ears: [['normal', 'Normal'], ['small', 'Small'], ['big', 'Big']],
  // Details.
  facialHair: [['none', 'None'], ['stubble', 'Stubble'], ['goatee', 'Goatee'], ['beard', 'Beard']],
  beardColor: [['hair', 'Same as hair'], '#1c1814', '#3b2a1e', '#6b4a2e', '#a0703c', '#d6b36e', '#8d8d8d', '#e8e4da', '#b8483a', '#3d5f85'],
  mustache: [['none', 'None'], ['thin', 'Thin'], ['full', 'Full'], ['handlebar', 'Handlebar']],
  mustacheColor: [['hair', 'Same as hair'], '#1c1814', '#3b2a1e', '#6b4a2e', '#a0703c', '#d6b36e', '#8d8d8d', '#e8e4da', '#b8483a', '#3d5f85'],
  extra: [['none', 'None'], ['glasses', 'Glasses'], ['sunglasses', 'Sunglasses'], ['mask', 'Face mask'], ['bandana', 'Bandana'], ['plaster', 'Plaster']],
  // 'auto': each thing's own color (black frames, a light blue mask, a red bandana, a tan plaster).
  extraColor: [['auto', 'Default'], '#2a2d31', '#e8e4da', '#bfe0ee', '#9a3a32', '#3f7a4d', '#2a3550', '#d9b23a', '#8a5aa0', '#d98aa0', '#a0805a'],
  marks: [['none', 'None'], ['freckles', 'Freckles'], ['scar', 'Scar'], ['bruise', 'Bruise'], ['dirt', 'Dirt'], ['mole', 'Mole']],
};

// Sliders on the Shape tab, 0 to 100. 50 is the face shape as picked on the Face tab.
const LOOK_SLIDER_SECTIONS = [
  { title: 'Head', fields: [
    ['headWidth', 'Head width', 'Narrow', 'Wide'],
    ['forehead', 'Forehead', 'Low', 'High'],
    ['cheeks', 'Cheeks', 'Hollow', 'Full'],
    ['cheekbones', 'Cheekbones', 'Soft', 'High'],
    ['jaw', 'Jaw', 'Narrow', 'Wide'],
    ['chin', 'Chin length', 'Short', 'Long'],
    ['chinShape', 'Chin shape', 'Pointed', 'Square'],
  ] },
  { title: 'Features', fields: [
    ['eyeSize', 'Eye size', 'Small', 'Big'],
    ['eyeGap', 'Eye spacing', 'Close', 'Wide'],
    ['eyeHeight', 'Eye height', 'Low', 'High'],
    ['eyeTilt', 'Eye tilt', 'Down', 'Up'],
    ['browHeight', 'Brow height', 'Low', 'High'],
    ['noseSize', 'Nose size', 'Small', 'Big'],
    ['mouthWidth', 'Mouth width', 'Narrow', 'Wide'],
    ['mouthHeight', 'Mouth height', 'Low', 'High'],
    ['lips', 'Lips', 'Thin', 'Full'],
  ] },
];
const LOOK_SLIDERS = LOOK_SLIDER_SECTIONS.flatMap(s => s.fields.map(f => f[0]));

// Which tab of the editor each choice is on (the Shape tab holds the sliders).
const LOOK_GROUPS = {
  body: ['skin', 'hairStyle', 'hair'],
  clothes: ['shirt', 'sleeves', 'jacket', 'jacketColor', 'pants', 'pantsColor', 'shoes'],
  face: ['faceShape', 'eyes', 'eyeColor', 'brows', 'browColor', 'nose', 'mouth', 'ears'],
  shape: [],
  details: ['facialHair', 'beardColor', 'mustache', 'mustacheColor', 'extra', 'extraColor', 'marks'],
};
// The tabs that show your face from the front instead of you walking.
const LOOK_FACE_TABS = ['face', 'shape', 'details'];

const LOOK_LABELS = {
  skin: 'Skin', hairStyle: 'Hair', hair: 'Hair or cap color', shirt: 'Shirt', sleeves: 'Sleeves', shoes: 'Shoes',
  jacket: 'Jacket', jacketColor: 'Jacket color', pants: 'Pants', pantsColor: 'Pants color',
  faceShape: 'Face shape', eyes: 'Eyes', eyeColor: 'Eye color', brows: 'Eyebrows', browColor: 'Eyebrow color', nose: 'Nose', mouth: 'Mouth', ears: 'Ears',
  facialHair: 'Beard', beardColor: 'Beard color', mustache: 'Mustache', mustacheColor: 'Mustache color', extra: 'Glasses or mask', extraColor: 'Glasses or mask color', marks: 'Marks',
};

const DEFAULT_LOOK = {
  name: '', skin: '#b98a5e', hairStyle: 'short', hair: '#1c1814', shirt: '#2f6f8f', sleeves: 'long', shoes: '#2a2622',
  jacket: 'none', jacketColor: '#2f3236', pants: 'long', pantsColor: '#3b5a85',
  faceShape: 'oval', eyes: 'round', eyeColor: '#3b2a1e', brows: 'thin', browColor: 'hair', nose: 'normal', mouth: 'neutral', ears: 'normal',
  facialHair: 'none', beardColor: 'hair', mustache: 'none', mustacheColor: 'hair', extra: 'none', extraColor: 'auto', marks: 'none',
};
for (const k of LOOK_SLIDERS) DEFAULT_LOOK[k] = 50;

const NAME_MAX = 16;

// Only what the options allow; anything else falls back to the default.
function cleanLook(raw) {
  const look = { ...DEFAULT_LOOK };
  if (!raw || typeof raw !== 'object') return look;
  // Saved before the mustache had its own row: a mustache was a kind of facial hair, and a goatee
  // came with one, both in the facial hair color.
  if (raw.mustache === undefined && (raw.facialHair === 'mustache' || raw.facialHair === 'goatee')) {
    raw = { ...raw, mustache: 'full', mustacheColor: raw.beardColor, facialHair: raw.facialHair === 'goatee' ? 'goatee' : 'none' };
  }
  for (const [field, opts] of Object.entries(LOOK_OPTIONS)) {
    const values = opts.map(o => (Array.isArray(o) ? o[0] : o));
    if (values.includes(raw[field])) look[field] = raw[field];
  }
  for (const k of LOOK_SLIDERS) {
    const n = Number(raw[k]);
    if (raw[k] !== '' && raw[k] !== null && Number.isFinite(n)) look[k] = Math.max(0, Math.min(100, Math.round(n)));
  }
  if (typeof raw.name === 'string') look.name = raw.name.replace(/[<>&"]/g, '').trim().slice(0, NAME_MAX);
  return look;
}

function loadLook() {
  try {
    return cleanLook(JSON.parse(localStorage.getItem(LOOK_KEY)));
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

function saveLook(look) {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch { /* private mode: ignore */ }
}

// A hex color made darker (k < 0) or lighter (k > 0).
function shadeColor(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const ch = s => {
    const v = (n >> s) & 255;
    return Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
  };
  return '#' + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('');
}

// What drawFigure needs.
function lookColors(look) {
  const jacket = look.jacket && look.jacket !== 'none' ? look.jacket : null;
  const covered = jacket === 'hoodie' || jacket === 'jacket'; // these have long sleeves
  const body = jacket ? look.jacketColor : look.shirt;
  return {
    body,
    outline: shadeColor(body, -0.5),
    skin: look.skin,
    hair: look.hair,
    hairStyle: look.hairStyle,
    sleeve: covered ? shadeColor(look.jacketColor, -0.1) : look.sleeves === 'short' ? look.skin : shadeColor(look.shirt, -0.1),
    shoe: look.shoes,
    // A vest you found goes on over the rest (a jacket and a vest at once).
    top: { style: jacket || 'none', color: look.jacketColor, shirt: look.shirt, vest: look.vestColor || null, vestStripes: !!look.vestStripes },
    legs: { style: look.pants, color: look.pantsColor },
    face: look, // the face choices, for the face portrait and what shows from above
  };
}

const PlayerLook = {
  look: loadLook(),
  draft: null,     // what the editor is showing, until Done
  colors: null,

  init() { this.colors = lookColors(this.look); },
  name() { return this.look.name || 'You'; },
  current() { return this.draft || this.look; },
  beginEdit() { this.draft = { ...this.look }; },
  set(field, value) {
    if (!this.draft) this.beginEdit();
    this.draft = cleanLook({ ...this.draft, [field]: value });
  },
  randomize() {
    if (!this.draft) this.beginEdit();
    const pick = opts => {
      const o = opts[Math.floor(Math.random() * opts.length)];
      return Array.isArray(o) ? o[0] : o;
    };
    for (const [field, opts] of Object.entries(LOOK_OPTIONS)) this.draft[field] = pick(opts);
    // Most people you roll have no beard and nothing on their face.
    if (Math.random() < 0.55) this.draft.facialHair = 'none';
    if (Math.random() < 0.6) this.draft.mustache = 'none';
    if (Math.random() < 0.7) this.draft.mustacheColor = 'hair';
    if (Math.random() < 0.6) this.draft.extra = 'none';
    if (Math.random() < 0.5) this.draft.marks = 'none';
    if (Math.random() < 0.7) this.draft.beardColor = 'hair';
    if (Math.random() < 0.8) this.draft.browColor = 'hair';
    if (Math.random() < 0.5) this.draft.extraColor = 'auto';
    if (Math.random() < 0.4) this.draft.jacket = 'none';
    // Sliders: mostly near the middle, now and then far out.
    for (const k of LOOK_SLIDERS) this.draft[k] = Math.round(50 + (Math.random() + Math.random() - 1) * 45);
  },
  resetShape() {
    if (!this.draft) this.beginEdit();
    for (const k of LOOK_SLIDERS) this.draft[k] = 50;
  },
  commit() {
    if (!this.draft) return;
    this.look = cleanLook(this.draft);
    this.draft = null;
    this.colors = lookColors(this.look);
    saveLook(this.look);
  },
  cancel() { this.draft = null; },
};
PlayerLook.init();
