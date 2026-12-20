'use strict';
// The new look: Text size and HUD settings, health and needs in words, the type scale.
// node tests/ui_test.js
const fs = require('fs');
const path = require('path');
const { load, runner, assert, eq } = require('./harness');

const ctx = load();
const X = ctx.__expose;
const Settings = X('Settings');
const SETTINGS_KEY = X('SETTINGS_KEY');
const healthState = (...a) => X('healthState')(...a);
const needsState = (...a) => X('needsState')(...a);
const store = ctx.localStorage;
const { check, done } = runner();

check('textAndHudRemembered', () => {
  Settings.setText('large');
  Settings.setHud('minimal');
  Settings.text = 'normal';
  Settings.hud = 'full';
  Settings.load();
  eq(Settings.text, 'large', 'text size');
  eq(Settings.hud, 'minimal', 'hud');
});

check('oldSettingsStillLoad', () => {
  store.setItem(SETTINGS_KEY, JSON.stringify({ volume: 35, shake: false, keys: { e: 'f' } }));
  Settings.load();
  eq(Settings.volume, 35, 'volume');
  eq(Settings.shake, false, 'shake');
  eq(Settings.keys.e, 'f', 'keys');
  Settings.setText('large');
  const saved = JSON.parse(store.getItem(SETTINGS_KEY));
  eq([saved.volume, saved.shake, saved.keys.e, saved.text], [35, false, 'f', 'large'], 'all kept together');
});

check('badValuesIgnored', () => {
  Settings.text = 'normal';
  Settings.hud = 'full';
  store.setItem(SETTINGS_KEY, JSON.stringify({ text: 'huge', hud: 7 }));
  Settings.load();
  eq([Settings.text, Settings.hud], ['normal', 'full'], 'defaults');
  Settings.setText('tiny');
  eq(Settings.text, 'normal', 'not a size');
});

check('healthWords', () => {
  const at = pct => { const s = healthState(pct); assert(s.icon, 'an icon at ' + pct); return s.word; };
  eq(at(100), 'Fine', 'full');
  eq(at(70), 'Fine', 'scratched');
  eq(at(50), 'Hurt', 'half');
  eq(at(20), 'Badly hurt', 'low');
  assert(healthState(20).level !== healthState(100).level, 'a level for the colour');
});

check('needsWords', () => {
  const s = needsState(10, 10);
  eq(s.word, 'Fine', 'fine');
  assert(s.icon, 'an icon');
  eq(needsState(80, 10).word, 'Hungry', 'hungry');
  eq(needsState(10, 100).word, 'Parched', 'parched');
  eq(needsState(100, 80).word, 'Starving · Thirsty', 'both');
  assert(needsState(100, 10).icon !== s.icon, 'a different icon when something is wrong');
});

const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');

check('noPxFontSizes', () => {
  const px = (css.match(/font(-size)?:[^;]*[0-9.]px[^;]*/g) || []);
  eq(px, [], 'font sizes in px');
});

check('nothingBelowTheFloor', () => {
  const small = (css.match(/font-size:\s*[0-9.]+rem/g) || []).filter(s => parseFloat(s.split(':')[1]) < 0.875);
  eq(small, [], 'font sizes under 0.875rem');
});

done();
