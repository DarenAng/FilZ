'use strict';
// The on-screen display and the full-screen cards (start, morning, pause, game over).

const CONTROLS = [
  ['W A S D', 'Move · drive'],
  ['Shift', 'Run (loud)'],
  ['C', 'Sneak on / off (silent)'],
  ['E', 'Open a door · search · get in or out of a vehicle'],
  ['Hold E', 'Board up a window or door'],
  ['B', 'Flashlight on / off'],
  ['G', 'Bag: eat, drink, bandage, wear clothes, swap weapons'],
  ['Right mouse (hold)', 'Aim: face the cursor'],
  ['Click while aiming', 'Punch, strike, or shoot what is in hand'],
  ['Space', 'Punch, strike, or shoot where you face · horn while driving'],
  ['Q', 'Throw a bottle or firecracker at the cursor'],
  ['1 / 2 / 3', 'Hold your primary / secondary / melee weapon (again: put it away)'],
  ['Wheel', 'Zoom in / out'],
  ['R', 'Reload · rest on your bed at home'],
  ['F', 'Town map: home, the evacuation camp, checkpoints'],
  ['M', 'Sound on / off'],
  ['Esc', 'Pause'],
];

// The keys in the prompts, as you set them.
const PROMPT_DEF = { E: 'e', R: 'r', Space: ' ', G: 'g', Q: 'q', F: 'f', B: 'b', C: 'c' };
function promptKey(k) {
  if (k.startsWith('Hold ')) return 'Hold ' + promptKey(k.slice(5));
  return PROMPT_DEF[k] ? Keys.label(PROMPT_DEF[k]) : k;
}

// The keys in the prompts, as the touch buttons are named.
const TOUCH_KEY = { E: 'USE', 'Hold E': 'Hold USE', R: 'REST', Space: 'ACT', Move: 'Stick', G: 'BAG' };

// The three weapon slots, by key: 1, 2, 3.
const HAND_SLOTS = ['primary', 'secondary', 'melee'];
// The boxes round you in the inventory, and what goes in each.
const SLOT_NAMES = { head: 'Head', headgear: 'Head gear', top: 'Jacket', vest: 'Vest', shirt: 'Shirt', legs: 'Legs', leggear: 'Leg gear', back: 'Back', wrist: 'Watch' };
const SLOT_EMPTY = {
  head: 'A cap or helmet you find goes here.',
  top: 'A hoodie, jacket or coat you find goes here.',
  vest: 'A vest you find goes here, over your jacket.',
  shirt: 'A shirt you find goes here.',
  legs: 'Pants you find go here.',
  back: 'A backpack you find goes here: it makes your bag bigger.',
  headgear: 'A headlamp, goggles or a face shield you find goes here, over your head.',
  leggear: 'Knee pads or a thigh pouch you find go here, over your pants.',
  wrist: 'A watch you find goes here. Only with a watch on do you know the exact time.',
  primary: 'A long gun goes here: a shotgun.',
  secondary: 'A sidearm goes here: a pistol.',
  melee: 'A blade or a club goes here: machete, fire axe, steel pipe or kitchen knife.',
};

// What tapping a bag item does, for the inventory.
const USE_VERB = { food: 'Eat', water: 'Drink', heal: 'Bandage', medicine: 'Take', throw: 'Throw', fuel: 'Pour', weapon: 'Hold', gun: 'Hold', clothes: 'Wear', flare: 'Fire' };

function controlsHtml() {
  if (Input.touch) return '<div class="controls touch-help">' + TOUCH_HELP.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('') + '</div>';
  return '<div class="controls">' +
    CONTROLS.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('') +
    '</div>';
}

// Your character, with the button that opens the editor (start screen and pause menu).
// On the start screen, until you have a name, it asks for that first.
function meRowHtml(ask = false) {
  if (ask && (!PlayerLook.look.name || UI.renaming)) {
    return `<div class="me-row me-ask">
      <canvas class="me-preview me-face"></canvas>
      <div class="me-text"><label for="start-name">Username</label>
        <input id="start-name" class="look-name" maxlength="${NAME_MAX}" placeholder="Username" value="${PlayerLook.look.name}" autocomplete="off" spellcheck="false"></div>
      <button class="btn me-edit" data-action="setName">OK</button>
    </div>`;
  }
  const sub = ask ? '<button class="me-rename" data-action="renameStart">Change username</button>' : '<span>Your character</span>';
  if (!ask) return `<div class="me-row"><canvas class="me-preview me-face"></canvas><div class="me-text"><b>${PlayerLook.name()}</b>${sub}</div></div>`;
  return `<div class="me-row">
    <canvas class="me-preview me-face"></canvas>
    <div class="me-text"><b>${PlayerLook.name()}</b>${sub}</div>
    <button class="btn ghost me-edit" data-action="editLook">Edit<span class="me-long"> character</span><span class="key-only"> (C)</span></button>
  </div>`;
}

// What a piece of clothing does, in words: "Keeps off 20% of scratches and 10% of bites".
function clothesStatText(st, pack = 0) {
  const parts = [];
  if (st && (st.scratch || st.bite)) {
    const off = [st.scratch ? `${st.scratch}% of scratches` : '', st.bite ? `${st.bite}% of bites` : ''].filter(Boolean).join(' and ');
    parts.push('Keeps off ' + off);
  }
  if (pack) parts.push(`${pack} more bag slots`);
  if (st && st.pockets) parts.push(`pockets: ${st.pockets} more bag slot${st.pockets > 1 ? 's' : ''}`);
  if (st && st.slow) parts.push(`heavy: ${Math.round(st.slow * 100)}% slower`);
  if (st && st.light) parts.push('your light reaches 30% further and wider');
  if (!parts.length) return 'Keeps nothing off you.';
  const t = parts.join(' · ');
  return t[0].toUpperCase() + t.slice(1) + '.';
}

// What a role starts with, as a short list.
function roleKitText(id) {
  const r = ROLES[id];
  const n = {};
  for (const k of r.kit) n[k] = (n[k] || 0) + 1;
  const out = Object.entries(n).map(([k, c]) => (c > 1 ? `${ITEMS[k].name} ×${c}` : ITEMS[k].name));
  for (const [k, c] of Object.entries(r.ammo || {})) out.push(`${c} ${ITEMS[k].name.toLowerCase()}`);
  return out.join(', ');
}

// A die showing face n (1 to 6).
function dieHtml(n, cls = '') {
  const on = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[n] || [];
  return `<div class="die${cls}" aria-label="${n}">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => `<i${on.includes(i) ? ' class="pip"' : ''}></i>`).join('')}</div>`;
}

// The role screen's choice: police and military (a die roll), or an everyday job, with what the
// one you picked starts with and what it changes.
function roleHtml() {
  const pick = RoleChoice.get();
  const r = ROLES[pick];
  const chip = id => `<button class="chip role-chip${id === pick ? ' on' : ''}" data-action="pickRole" data-arg="${id}">${ROLES[id].name}${ROLES[id].force ? '<i class="die-mark" aria-label="die roll"></i>' : ''}</button>`;
  const ids = Object.keys(ROLES);
  return `<div class="role-pick">
    <p class="role-group">Police and military <span>· a die roll: you get it half the time</span></p>
    <div class="role-chips">${ids.filter(k => ROLES[k].force).map(chip).join('')}</div>
    <p class="role-group">Everyday</p>
    <div class="role-chips">${ids.filter(k => !ROLES[k].force).map(chip).join('')}</div>
    <div class="role-info">
      <p class="role-name"><b>${r.name}</b>${r.note ? ` <span>(${r.note})</span>` : ''}${r.force ? ' <span class="role-odds">roll 4 or higher</span>' : ''}</p>
      <p class="role-kit">Starts with: ${roleKitText(pick)}.</p>
      <ul>${r.perks.map(t => `<li>${t}</li>`).join('')}</ul>
    </div>
  </div>`;
}

// Text from outside the game (an email address) made safe to put in the page.
function escHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Which part of the start screen shows: the question about an offline profile, the sign-in form,
// the first-visit choice (offline or sign in), or the usual screen.
function startView() {
  if (Account.pending === 'migrate') return 'migrate';
  if (UI.accountView === 'signin') return 'signin';
  if (!Account.choice() && Account.mode === 'offline' && !Account.connecting) return 'choose';
  return 'main';
}

// Single player (offline) or signed in, at the top of the usual start screen.
function accountLineHtml() {
  if (Account.connecting) return '<p class="account-line">Signing you in…</p>';
  if (Account.mode === 'cloud' && Account.user) {
    const who = escHtml(PlayerLook.look.name || Account.user.email || 'your account');
    const err = Account.error ? `<span class="account-err">${Account.error}</span>` : '';
    return `<p class="account-line">Signed in as <b>${who}</b> · <button class="link-btn" data-action="signOut">Sign out</button>${err}</p>`;
  }
  const err = Account.error ? `<span class="account-err">${Account.error}</span>` : '';
  return `<p class="account-line">Single player · <button class="link-btn" data-action="openSignIn">Sign in</button>${err}</p>`;
}

// A switch of two or more labelled buttons: [value, label] pairs; the one in use is lit.
function segHtml(action, opts, now, label) {
  return `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, t]) =>
    `<button class="seg-btn${v === now ? ' on' : ''}" data-action="${action}" data-arg="${v}" aria-pressed="${v === now}">${t}</button>`).join('')}</div>`;
}
function textSizeHtml() {
  return segHtml('setText', [['normal', 'Normal'], ['large', 'Large']], Settings.text, 'Text size');
}

// How you are: a sign and a word (see js/status.js).
function stateHtml(st) {
  return `${STATUS_ICONS[st.icon]}<span>${st.word}</span>`;
}

function chooseHtml() {
  return `<div class="account-choose">
    <button class="btn" data-action="chooseOffline">Single player</button>
    <button class="btn ghost" data-action="openSignIn">Sign in</button>
    <p class="account-note">Signing in keeps your game on your account.</p>
  </div>`;
}

// The password field is read once when you press a button and goes straight to Firebase.
function signInHtml() {
  const busy = UI.accountBusy ? ' disabled' : '';
  return `<form class="account-form" onsubmit="return false">
    <p class="kicker">Sign in</p>
    <label for="acct-email">Email</label>
    <input id="acct-email" class="look-name" type="email" autocomplete="username" spellcheck="false" value="${escHtml(UI.accountEmail || '')}">
    <label for="acct-pass">Password</label>
    <input id="acct-pass" class="look-name" type="password" autocomplete="current-password">
    <p id="acct-msg" class="account-msg${UI.accountOk ? ' ok' : ''}" role="status">${UI.accountError || ''}</p>
    <button type="button" class="btn" data-action="signIn"${busy}>Sign in<span class="key-only"> (Enter)</span></button>
    <button type="button" class="btn ghost" data-action="createAccount"${busy}>Create account</button>
    <button type="button" class="btn ghost" data-action="googleSignIn"${busy}>Continue with Google</button>
    <div class="account-links">
      <button type="button" class="link-btn" data-action="forgotPassword"${busy}>Forgot password?</button>
      <button type="button" class="link-btn" data-action="closeSignIn">Back</button>
    </div>
  </form>`;
}

// The first sign-in on this browser: bring the offline profile (and run) onto the account?
function migrateHtml() {
  const off = Account.offlineBackup() || {};
  const name = off.look && off.look.name;
  const run = LocalRunStore.load();
  const items = [
    name ? `Your character, ${escHtml(name)}` : '',
    'Your role and settings',
    off.best ? `Your best day (Day ${off.best})` : '',
    run ? `Your saved run (${RunSave.label(run)})` : '',
  ].filter(Boolean);
  const busy = UI.accountBusy ? ' disabled' : '';
  return `<div class="account-migrate">
    <p class="account-q">Bring your offline profile onto this account?</p>
    <ul>${items.map(t => `<li>${t}</li>`).join('')}</ul>
    <button class="btn" data-action="migrateYes"${busy}>Bring it</button>
    <button class="btn ghost" data-action="migrateNo"${busy}>Start fresh</button>
    <p class="account-note">Your offline game stays in this browser either way.</p>
  </div>`;
}

function modeRowHtml() {
  return `<div class="mode-row" role="group" aria-label="Mode">
    <button class="chip on" data-action="pickMode" data-arg="single" aria-pressed="true">Single player</button>
    <button class="chip" disabled>Co-op <span class="soon">coming next</span></button>
  </div>`;
}

// The start card's buttons: Continue and New game with a saved run (New game asks first), else
// Next (on to the role screen).
function startButtons() {
  if (Account.connecting) return '<button class="btn" disabled>Signing you in…</button>';
  const run = Account.runInfo;
  const err = UI.startError ? `<p class="start-error">${UI.startError}</p>` : '';
  if (!run) {
    return err + '<button class="btn" data-action="start">Next<span class="key-only"> (Enter)</span></button>';
  }
  if (UI.newAsk) {
    return err + `<p class="quit-ask">Start a new game? Your saved run (${run.label}) will be lost.</p>
      <div class="pause-buttons"><button class="btn danger" data-action="start">Start new</button><button class="btn ghost" data-action="newGameCancel">Keep it</button></div>`;
  }
  return err + `<button class="btn" data-action="continueRun"${UI.loadingRun ? ' disabled' : ''}>Continue: ${run.label}<span class="key-only"> (Enter)</span></button>
    <button class="btn ghost new-game" data-action="newGameAsk">New game</button>`;
}

const UI = {
  init(actions) {
    this.actions = actions;
    const $ = id => document.getElementById(id);
    this.el = {
      hud: $('hud'), day: $('clock-day'), time: $('clock-time'), phase: $('clock-phase'), marker: $('timebar-marker'),
      needsStatus: $('needs-status'), hunger: $('bar-hunger'), thirst: $('bar-thirst'),
      hp: $('bar-hp'), hpNum: $('hp-num'), hpState: $('hp-state'), vitals: $('vitals'), needs: $('needs'), mode: $('mode'), inv: $('inventory'), itemInfo: $('item-info'), place: $('clock-place'),
      dash: $('dash'), dashName: $('dash-name'), dashSpeed: $('dash-speed'), dashFuel: $('dash-fuel'), dashBody: $('dash-body'),
      prompt: $('prompt'), progress: $('progress'), progressFill: $('progress-fill'), progressLabel: $('progress-label'),
      toasts: $('toasts'), overlay: $('overlay'), youName: $('you-name'),
      goal: $('goal'), goalBody: $('goal-body'), goalArrow: $('goal-arrow'), light: $('light'), inv2: $('invpanel'),
    };
    this.slots = [];
    // The three hand slots (1 primary, 2 secondary, 3 melee). The bag opens with G (BAG on a phone).
    for (let i = 0; i < 3; i++) {
      const d = document.createElement('div');
      d.className = 'slot hand';
      d.innerHTML = `<span class="key">${i + 1}<em>${HAND_SLOTS[i].toUpperCase()}</em></span><span class="count"></span><img class="ico" alt=""><span class="name"></span><i class="swatch"></i>`;
      d.addEventListener('pointerdown', e => {
        e.preventDefault();
        Input.tap(String(i + 1));
      });
      this.el.inv.appendChild(d);
      this.slots.push(d);
    }
    this.el.inv2.addEventListener('click', e => {
      const b = e.target.closest('[data-inv]');
      if (b) {
        this.actions.inventory(b.dataset.inv);
        return;
      }
      // A box: picked out (on a phone, a tap opens its menu). Not the tap that ends a long press
      // or a drag.
      const s = e.target.closest('[data-sel]');
      if (!s || !this.game || performance.now() - (this.pressOpened || 0) < 700 || performance.now() - (this.dragEnded || 0) < 300) return;
      if (Input.touch) {
        const r = s.getBoundingClientRect();
        this.openItemMenu(s.dataset.sel, r.left + r.width / 2, r.bottom);
        return;
      }
      this.invSel = this.invSel === s.dataset.sel ? null : s.dataset.sel;
      this.el.inv2.innerHTML = this.invHtml(this.game);
    });
    // Double-click a box to use it straight away: eat, drink, hold, take.
    this.el.inv2.addEventListener('dblclick', e => {
      const s = e.target.closest('[data-use]');
      if (s) this.actions.inventory(s.dataset.use);
    });
    // Right-click a box (or hold a finger on it) for a menu of what you can do with that thing.
    this.el.inv2.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (performance.now() - (this.pressOpened || 0) < 700) return; // a long press opened it already
      const s = e.target.closest('[data-sel]');
      if (s) this.openItemMenu(s.dataset.sel, e.clientX, e.clientY);
    });
    this.el.inv2.addEventListener('pointerdown', e => {
      clearTimeout(this.pressTimer);
      if (e.pointerType !== 'touch') return;
      const s = e.target.closest('[data-sel]');
      if (!s) return;
      const x = e.clientX;
      const y = e.clientY;
      this.pressAt = { x, y };
      this.pressTimer = setTimeout(() => {
        this.pressOpened = performance.now();
        this.openItemMenu(s.dataset.sel, x, y);
      }, 480);
    });
    const unpress = e => {
      if (e.type === 'pointermove' && this.pressAt && Math.hypot(e.clientX - this.pressAt.x, e.clientY - this.pressAt.y) < 10) return;
      clearTimeout(this.pressTimer);
    };
    for (const t of ['pointerup', 'pointercancel', 'pointermove']) this.el.inv2.addEventListener(t, unpress);
    this.el.inv2.addEventListener('scroll', () => this.closeItemMenu());
    this.setupDrag();
    // A press anywhere else, or Esc, puts the menu away (Esc does not pause the game then).
    window.addEventListener('pointerdown', e => {
      if (this.menuSpec && !this.menuEl.contains(e.target)) this.closeItemMenu();
    }, true);
    window.addEventListener('keydown', e => {
      if (!this.menuSpec || e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.closeItemMenu();
    }, true);
    this.el.overlay.addEventListener('click', e => {
      const tab = e.target.closest('[data-look-tab]');
      if (tab) {
        this.setLookTab(tab.dataset.lookTab);
        return;
      }
      const l = e.target.closest('[data-look]');
      if (l) {
        this.actions.setLook(l.dataset.look);
        return;
      }
      const rb = e.target.closest('[data-rebind]');
      if (rb) {
        this.actions.rebind(rb.dataset.rebind);
        return;
      }
      const b = e.target.closest('[data-action]');
      if (b && this.actions[b.dataset.action]) this.actions[b.dataset.action](b.dataset.arg);
    });
    this.cache = new Map();
    this.acc = 1;
  },

  // Drag a box to move what is in it: onto you to wear or hold it, into the bag to take it off or
  // put it away, between bag boxes to sort them, out of the panel (or onto the ground) to drop it.
  setupDrag() {
    const inv = this.el.inv2;
    let press = null; // the box pressed: { spec, id, x, y, el, pid }
    let drag = null;  // once it moves: { ghost, over, verb }
    const itemIn = spec => {
      const g = this.game;
      if (!g) return null;
      const p = g.player;
      const [kind, arg] = spec.split(':');
      if (kind === 'bag') return p.inv[+arg];
      if (kind === 'worn') return p.worn[arg]; // your own clothes stay on
      if (kind === 'hand') return p[arg];
      if (kind === 'ground') {
        const n = g.groundNear()[+arg];
        return n ? n.g.id : null;
      }
      return null;
    };
    // What letting go over el would do: [what for actions.inventory, a word for it], or null.
    const plan = (from, id, el) => {
      const it = ITEMS[id];
      const [fk, fa] = from.split(':');
      const box = el && el.closest('#invpanel .inv-box[data-sel]');
      const to = box ? box.dataset.sel : null;
      if (to === from) return null;
      const [tk, ta] = to ? to.split(':') : [];
      const out = !el || !inv.contains(el);
      const onBag = tk === 'bag' || !!(el && el.closest('#invpanel .inv-grid.bag'));
      const onGround = tk === 'ground' || !!(el && el.closest('#invpanel .inv-grid.ground'));
      const fitsWorn = tk === 'worn' && it.kind === 'clothes' && it.wearSlot === ta;
      const fitsHand = tk === 'hand' && it.slot === ta;
      const use = it.kind === 'clothes' ? 'Wear' : 'Hold';
      if (fk === 'bag') {
        if (tk === 'bag') return [`move:${fa}-${ta}`, 'Move'];
        if (fitsWorn || fitsHand) return [`bag:${fa}`, use];
        if (onGround || out) return [`drop:${fa}`, 'Drop'];
      } else if (fk === 'worn') {
        if (onBag) return [`takeoff:${fa}`, 'Take off'];
        if (onGround || out) return [`dropworn:${fa}`, 'Drop'];
      } else if (fk === 'hand') {
        if (onBag) return [`stow:${fa}`, 'Put in bag'];
        if (onGround || out) return [`drophand:${fa}`, 'Drop'];
      } else if (fk === 'ground') {
        if (onBag) return [`take:${fa}`, 'Take'];
        if (fitsWorn || fitsHand) return [`takeuse:${fa}`, 'Take and ' + use.toLowerCase()];
      }
      return null;
    };
    inv.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const s = e.target.closest('.inv-box[data-sel]');
      const id = s && itemIn(s.dataset.sel);
      if (!id) return;
      press = { spec: s.dataset.sel, id, x: e.clientX, y: e.clientY, el: s, pid: e.pointerId };
    });
    window.addEventListener('pointermove', e => {
      if (!press || e.pointerId !== press.pid) return;
      if (!drag) {
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6) return;
        clearTimeout(this.pressTimer); // a drag, not a long press
        this.closeItemMenu();
        const ghost = document.createElement('div');
        ghost.id = 'dragghost';
        ghost.innerHTML = `<img src="${ItemIcons.url(press.id)}" alt=""><span></span>`;
        document.body.appendChild(ghost);
        press.el.classList.add('dragging');
        drag = { ghost, over: null, verb: null };
      }
      e.preventDefault();
      drag.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const pl = plan(press.spec, press.id, el);
      const box = pl && el ? el.closest('#invpanel .inv-box') : null;
      if (drag.over && drag.over !== box) drag.over.classList.remove('drop-ok');
      if (box) box.classList.add('drop-ok');
      drag.over = box;
      drag.verb = pl ? pl[0] : null;
      drag.ghost.querySelector('span').textContent = pl ? pl[1] : '';
      drag.ghost.classList.toggle('no', !pl);
    }, { passive: false });
    const end = (e, cancel) => {
      if (!press || (e && e.pointerId !== press.pid)) return;
      const d = drag;
      press.el.classList.remove('dragging');
      press = null;
      drag = null;
      if (!d) return;
      d.ghost.remove();
      if (d.over) d.over.classList.remove('drop-ok');
      this.dragEnded = performance.now(); // not a click on the box as well
      if (!cancel && d.verb) this.actions.inventory(d.verb);
    };
    window.addEventListener('pointerup', e => end(e, false));
    window.addEventListener('pointercancel', e => end(e, true));
    window.addEventListener('keydown', e => {
      if (!drag || e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      end(null, true);
    }, true);
  },

  // Only touch the page when a value actually changed.
  put(key, fn, value) {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    fn(value);
  },

  showOverlay(kind, game) {
    const o = this.el.overlay;
    // Slides in when it first shows, not each time it is redrawn (a setting changed, say).
    const fresh = this.overlayKind !== kind || o.classList.contains('hidden') || !o.firstElementChild;
    this.overlayKind = kind;
    o.classList.toggle('enter', fresh);
    o.innerHTML = this[kind + 'Card'](game);
    o.classList.remove('hidden');
    o.classList.toggle('pick', kind === 'pick' || kind === 'map');
    o.classList.toggle('side', kind === 'start'); // the start screen: a panel on the left, the town beside it
    o.classList.toggle('intro', kind === 'intro'); // the intro: the town itself, words at the bottom
    this.el.hud.classList.toggle('hidden', ['start', 'pick', 'look', 'map', 'roll', 'role', 'intro'].includes(kind));
    if (kind === 'start') {
      const ask = startView() === 'signin'
        ? document.getElementById(this.accountEmail ? 'acct-pass' : 'acct-email')
        : document.getElementById('start-name');
      if (ask && (!Input.touch || this.renaming)) {
        ask.focus();
        ask.select();
      }
    }
    if (kind === 'paused') {
      o.querySelectorAll('[data-setting]').forEach(r => r.addEventListener('input', () => this.actions.setting(r.dataset.setting, Number(r.value))));
    }
    if (kind === 'look') {
      const name = document.getElementById('look-name');
      name.addEventListener('input', () => this.actions.setLook('name:' + name.value));
      // A slider: the face redraws every frame, so setting the value is enough.
      o.querySelectorAll('[data-range]').forEach(r => r.addEventListener('input', () => PlayerLook.set(r.dataset.range, Number(r.value))));
    }
  },

  // The character editor: Body, Clothes, Face, Shape and Details tabs, one row per choice (sliders on
  // Shape), with your character beside it (walking and turning, or your face from the front).
  lookCard() {
    const d = PlayerLook.current();
    const tab = this.lookTab || 'body';
    const rows = Object.entries(LOOK_GROUPS).flatMap(([group, fields]) => fields.map(field => {
      const opts = LOOK_OPTIONS[field];
      const buttons = opts.map(o => {
        const [value, label] = Array.isArray(o) ? o : [o, null];
        const on = d[field] === value ? ' on' : '';
        return label
          ? `<button class="chip${on}" data-look="${field}:${value}">${label}</button>`
          : `<button class="sw${on}" data-look="${field}:${value}" style="background:${value}" aria-label="${LOOK_LABELS[field]}"></button>`;
      }).join('');
      return `<div class="look-row" data-group="${group}"><span class="look-label">${LOOK_LABELS[field]}</span><div class="look-opts">${buttons}</div></div>`;
    })).join('');
    const slides = LOOK_SLIDER_SECTIONS.map(sec => `<div class="look-sub" data-group="shape">${sec.title}</div>` + sec.fields.map(([k, label, lo, hi]) =>
      `<div class="look-row look-slide" data-group="shape"><span class="look-label">${label}</span>
        <div class="look-range-wrap"><span>${lo}</span><input type="range" class="look-range" min="0" max="100" step="1" value="${d[k]}" data-range="${k}" aria-label="${label}"><span>${hi}</span></div></div>`).join('')).join('')
      + '<div class="look-row look-slide" data-group="shape"><span></span><div class="look-opts"><button class="chip" data-action="resetShape">Reset shape</button></div></div>';
    const tabBtn = (id, label) => `<button class="look-tab${tab === id ? ' on' : ''}" data-look-tab="${id}">${label}</button>`;
    const view = LOOK_FACE_TABS.includes(tab) ? 'face' : 'body';
    return `<div class="card look-card" data-tab="${tab}" data-view="${view}">
      <h2 class="lead">Your character</h2>
      <div class="look-grid">
        <div class="look-views">
          <canvas class="me-preview big look-body"></canvas>
          <canvas class="me-preview me-face big look-face"></canvas>
        </div>
        <div class="look-fields">
          <div class="look-row"><span class="look-label">Username</span>
            <input id="look-name" class="look-name" maxlength="${NAME_MAX}" placeholder="Username" value="${d.name}" autocomplete="off" spellcheck="false"></div>
          <div class="look-tabs">${tabBtn('body', 'Body')}${tabBtn('clothes', 'Clothes')}${tabBtn('face', 'Face')}${tabBtn('shape', 'Shape')}${tabBtn('details', 'Details')}</div>
          ${rows}
          ${slides}
        </div>
      </div>
      <div class="look-buttons">
        <button class="btn ghost" data-action="randomLook">Random<span class="key-only"> (R)</span></button>
        <button class="btn ghost" data-action="cancelLook">Cancel<span class="key-only"> (Esc)</span></button>
        <button class="btn" data-action="doneLook">Done<span class="key-only"> (Enter)</span></button>
      </div>
    </div>`;
  },

  // Body, Clothes, Face, Shape or Details: only which rows and which preview show change (the card stays).
  setLookTab(tab) {
    this.lookTab = LOOK_GROUPS[tab] ? tab : 'body';
    const card = this.el.overlay.querySelector('.look-card');
    if (!card) return;
    card.dataset.tab = this.lookTab;
    card.dataset.view = LOOK_FACE_TABS.includes(this.lookTab) ? 'face' : 'body';
    card.querySelectorAll('[data-look-tab]').forEach(b => b.classList.toggle('on', b.dataset.lookTab === this.lookTab));
  },

  // After a choice: light up the new one (the card stays, so the name you are typing is kept).
  refreshLook() {
    const d = PlayerLook.current();
    this.el.overlay.querySelectorAll('[data-look]').forEach(b => {
      const spec = b.dataset.look;
      const i = spec.indexOf(':');
      b.classList.toggle('on', d[spec.slice(0, i)] === spec.slice(i + 1));
    });
    this.el.overlay.querySelectorAll('[data-range]').forEach(r => {
      if (document.activeElement !== r) r.value = d[r.dataset.range];
    });
    const name = document.getElementById('look-name');
    if (name && document.activeElement !== name) name.value = d.name;
  },

  // Every character preview on the card in front: your face, or you walking on the spot.
  drawPortraits(renderer, time) {
    const canvases = this.el.overlay.querySelectorAll('canvas.me-preview');
    if (!canvases.length) return;
    const colors = lookColors(PlayerLook.current());
    canvases.forEach(c => {
      if (c.classList.contains('me-face')) renderer.drawFace(c, colors, time);
      else renderer.drawPortrait(c, colors, time);
    });
  },

  hideOverlay() {
    this.el.overlay.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
  },

  startCard(game) {
    const named = !!PlayerLook.look.name;
    const view = startView();
    const body = view === 'migrate' ? migrateHtml()
      : view === 'signin' ? signInHtml()
      : view === 'choose' ? chooseHtml()
      : `${modeRowHtml()}
      ${accountLineHtml()}
      ${meRowHtml(true)}
      ${named ? startButtons() : '<button class="btn" disabled>Enter a username first</button>'}
      ${game.best ? `<p class="best">Best so far: Day ${game.best}</p>` : ''}`;
    return `<div class="card start-card">
      <h1 class="logo">FilZ</h1>
      <h2 class="lead">They see you.<br>They hear you.</h2>
      ${body}
      <div class="start-text"><span>Text size</span>${textSizeHtml()}</div>
    </div>`;
  },

  // The sign-in form's message and buttons change in place, so what you typed stays.
  accountStatus() {
    const msg = document.getElementById('acct-msg');
    if (msg) {
      msg.textContent = this.accountError || '';
      msg.classList.toggle('ok', !!this.accountOk);
    }
    this.el.overlay.querySelectorAll('.account-form button[data-action]').forEach(b => {
      if (b.dataset.action !== 'closeSignIn') b.disabled = !!this.accountBusy;
    });
  },

  // After the start screen: who you were before it started. Next makes the run.
  roleCard() {
    return `<div class="card role-card">
      <p class="kicker">Before it started</p>
      <h2 class="lead">Choose your role</h2>
      ${roleHtml()}
      <div class="pause-buttons role-buttons">
        <button class="btn ghost" data-action="back">Back<span class="key-only"> (Esc)</span></button>
        <button class="btn" data-action="beginRun">Next<span class="key-only"> (Enter)</span></button>
      </div>
    </div>`;
  },

  // The intro over your new town: the words are filled in and swapped by Intro (js/intro.js).
  introCard() {
    return `<div class="intro-view">
      <div class="tr-cap" id="intro-cap"><p class="tr-kicker"></p><h2 class="tr-line"></h2><p class="tr-sub"></p></div>
      <div class="tr-bar"><i></i></div>
      <button class="btn ghost intro-skip" data-action="skipIntro">Skip<span class="key-only"> (Enter)</span></button>
    </div>`;
  },

  // After the role screen: the die for a police or military role, and the role you got, with its kit and perks.
  rollCard(game) {
    const r = game.roleRoll || { wanted: game.player.role, got: game.player.role, face: 0 };
    const role = ROLES[r.got];
    if (!role) return '<div class="card"><button class="btn" data-action="rollDone">Go</button></div>';
    const rolled = r.face > 0;
    const won = r.got === r.wanted;
    const kicker = rolled ? `You rolled a ${r.face} &middot; you needed 4 or higher` : 'Your role';
    const said = !rolled ? '' : won
      ? '<p>You got the role you wanted.</p>'
      : `<p>Not this time. Instead of ${ROLES[r.wanted].name}, your role is ${role.name}.</p>`;
    return `<div class="card roll-card${rolled ? ' rolled' : ''}${won ? ' roll-win' : ' roll-lose'}">
      ${rolled ? dieHtml(r.face, won ? ' win' : ' lose') : ''}
      <div class="roll-result">
        <p class="kicker">${kicker}</p>
        <h2 class="lead">${role.name}${role.note ? ` <span class="roll-note">(${role.note})</span>` : ''}</h2>
        ${said}
        <p class="role-kit">Starts with: ${roleKitText(r.got)}.</p>
        <ul class="roll-perks">${role.perks.map(t => `<li>${t}</li>`).join('')}</ul>
        <button class="btn" data-action="rollDone">Next<span class="key-only"> (Enter)</span></button>
      </div>
    </div>`;
  },

  wonCard(game) {
    return `<div class="card won">
      <p class="kicker">Day ${game.day} &middot; ${game.clockText()}</p>
      <h2 class="lead">You made it out.</h2>
      <p>You reached the evacuation camp and held it for five minutes until the helicopter came down.
         You climb in, the door slides shut, and ${TOWN_DATA.name} drops away below you.</p>
      <p class="hint">You put down ${game.stats.kills} of them and searched ${game.stats.searched} places.</p>
      <button class="btn" data-action="restart"><span class="key-only">Press Enter to play again</span><span class="touch-only">Play again</span></button>
    </div>`;
  },

  // Your own clothes (from the character editor) for each slot where you wear nothing you found.
  ownClothes() {
    const look = PlayerLook.look;
    const named = (list, v) => list.find(o => o[0] === v)[1].toLowerCase();
    return {
      head: look.hairStyle === 'cap' ? { shape: 'cap', color: look.hair, name: 'Your cap', stats: OWN_CLOTHES_STATS.cap } : null,
      top: look.jacket !== 'none' ? { shape: look.jacket === 'vest' ? 'vest' : look.jacket, color: look.jacketColor, name: `Your ${named(LOOK_OPTIONS.jacket, look.jacket)}`, stats: OWN_CLOTHES_STATS[look.jacket] } : null,
      shirt: { shape: 'tshirt', color: look.shirt, name: 'Your shirt', stats: OWN_CLOTHES_STATS.shirt },
      legs: { shape: { long: 'pants', shorts: 'shorts', skirt: 'skirt' }[look.pants], color: look.pantsColor, name: `Your ${named(LOOK_OPTIONS.pants, look.pants)}`, stats: look.pants === 'long' ? OWN_CLOTHES_STATS.long : null },
      vest: null,
      back: null,
    };
  },

  // G: you in the middle with what you wear and hold around you, then the bag and the ground as
  // boxes with pictures. Tap a box to see what it is and what you can do with it (double-click uses it).
  invHtml(game) {
    const p = game.player;
    const look = PlayerLook.look;
    let sel = this.invSel || null;
    const near = game.groundNear();
    // A selection whose thing is gone (eaten, dropped, picked up) is let go.
    if (sel) {
      const [kind, arg] = sel.split(':');
      if ((kind === 'bag' && !p.inv[+arg]) || (kind === 'ground' && !near[+arg])) sel = null;
    }
    this.invSel = sel;
    const icon = (id, color) => `<img src="${ItemIcons.url(id, color)}" alt="">`;
    const box = (spec, inner, cls = '', extra = '') =>
      `<button class="inv-box${cls}${sel === spec ? ' sel' : ''}" data-sel="${spec}" ${extra}>${inner}</button>`;

    const own = this.ownClothes();
    const wornBox = slot => {
      const id = p.worn[slot];
      const mine = own[slot];
      const inner = id ? icon(id) : mine ? icon(mine.shape, mine.color) : '';
      const name = id ? ITEMS[id].name : mine ? mine.name : '';
      return box('worn:' + slot, `${inner}<span class="box-key">${SLOT_NAMES[slot]}</span>`, id || mine ? '' : ' empty', name ? `title="${name}"` : '');
    };
    const handBox = slot => {
      const id = p[slot];
      const it = id && ITEMS[id];
      const count = it && it.kind === 'gun' ? `<span class="box-count">${p.loaded[id]}/${it.mag}</span>` : '';
      return box('hand:' + slot, `${id ? icon(id) : ''}<span class="box-key">${HAND_SLOTS.indexOf(slot) + 1}</span>${count}`,
        (id ? '' : ' empty') + (id && p.hand === slot ? ' on' : ''), id ? `data-use="hand:${slot}"` : '');
    };

    // The bag, and what is lying within reach.
    const bag = p.inv.map((id, i) => {
      if (!id) return box('bag:' + i, '', ' empty');
      const verb = USE_VERB[ITEMS[id].kind];
      return box('bag:' + i, icon(id), '', verb ? `data-use="bag:${i}" title="${ITEMS[id].name}"` : `title="${ITEMS[id].name}"`);
    }).join('');
    const ground = near.map(({ g }, i) => {
      const it = ITEMS[g.id];
      const count = it.kind === 'ammo' ? `<span class="box-count">${g.n || 1}</span>` : '';
      return box('ground:' + i, icon(g.id) + count, '', `data-use="take:${i}" title="${it.name}"`);
    }).join('');

    const ammo = Object.entries(p.ammo).filter(([, n]) => n > 0)
      .map(([k, n]) => `<span class="inv-ammo" title="${ITEMS[k].name}">${icon(k)}${n}</span>`).join('');
    const used = p.inv.filter(Boolean).length;
    const d = game.defense();
    const stats = `<p class="inv-stats">${p.role ? `<span class="inv-role">${ROLES[p.role].name}</span>` : ''}<span>Scratches <b>−${d.scratch}%</b></span><span>Bites <b>−${d.bite}%</b></span>${d.slow ? `<span>Speed <b>−${Math.round(d.slow * 100)}%</b></span>` : ''}</p>`;
    return `<div class="inv-head"><b>INVENTORY</b><button data-inv="close" class="ghost"><span class="key-only">${Keys.label('g')}</span><span class="touch-only">Close</span></button></div>
      <div class="inv-doll">
        <div class="doll-col">${wornBox('head')}${wornBox('headgear')}${wornBox('top')}${wornBox('vest')}${wornBox('shirt')}</div>
        <canvas class="inv-figure"></canvas>
        <div class="doll-col">${wornBox('back')}${wornBox('wrist')}${wornBox('legs')}${wornBox('leggear')}</div>
      </div>
      <div class="inv-hands">${HAND_SLOTS.map(handBox).join('')}</div>
      ${stats}
      <p class="inv-label">BAG <span>${used}/${p.inv.length}</span></p>
      <div class="inv-grid bag">${bag}</div>
      ${near.length ? `<p class="inv-label">ON THE GROUND${near.length > 1 ? ' <button data-inv="takeall" class="small">Take all</button>' : ''}</p><div class="inv-grid ground">${ground}</div>` : ''}
      <p class="inv-hint"><span class="key-only">Right-click</span><span class="touch-only">Tap</span> a box for what you can do with it<span class="key-only">; double-click uses it; drag it to move it</span>.</p>
      <div class="inv-foot">${ammo ? `Ammo ${ammo}` : 'No ammo'}<span class="inv-foot-gap"></span>Flashlight <button data-inv="light" class="${p.flashlight ? 'on' : ''}">${p.flashlight ? 'On' : 'Off'}</button></div>`;
  },

  // The right-click menu for one box: its name, and what you can do with that thing. Null if
  // the box is empty.
  itemMenu(game, spec) {
    const p = game.player;
    const [kind, arg] = spec.split(':');
    const opts = [];
    const add = (label, what, cls = '') => opts.push({ label, what, cls });
    const gunSub = id => `${p.loaded[id] || 0} of ${ITEMS[id].mag} loaded · ${p.ammo[ITEMS[id].ammo] || 0} spare`;
    if (kind === 'bag') {
      const i = Number(arg);
      const id = p.inv[i];
      if (!id) return null;
      const it = ITEMS[id];
      const verb = USE_VERB[it.kind];
      if (it.kind === 'clothes') {
        const on = p.worn[it.wearSlot];
        add(on ? `Wear (the ${ITEMS[on].name.toLowerCase()} comes off)` : 'Wear', `bag:${i}`);
      } else if (it.kind === 'weapon' || it.kind === 'gun') {
        add(p[it.slot] ? `Hold (swap for the ${ITEMS[p[it.slot]].name.toLowerCase()})` : 'Hold', `bag:${i}`);
      } else if (verb) add(verb, `bag:${i}`);
      if (it.kind === 'gun' && p.loaded[id] > 0) add(`Unload (${p.loaded[id]})`, `unload:${id}`);
      add('Drop', `drop:${i}`, 'ghost');
      const same = p.inv.filter(x => x === id).length;
      if (same > 1) add(`Drop all ${same}`, `dropall:${id}`, 'ghost');
      return { id, title: it.name, sub: it.kind === 'gun' ? `${it.desc} ${gunSub(id)}.` : it.kind === 'clothes' ? `${it.desc} ${clothesStatText(it.stats, it.pack)}` : it.desc, opts };
    }
    if (kind === 'hand') {
      const id = p[arg];
      if (!id) return { id: null, title: `${{ primary: 'Primary (1)', secondary: 'Secondary (2)', melee: 'Melee (3)' }[arg]}: empty`, sub: SLOT_EMPTY[arg], opts };
      const it = ITEMS[id];
      add(p.hand === arg ? 'Put away' : 'Hold', `hand:${arg}`);
      add('Put in bag', `stow:${arg}`, 'ghost');
      if (it.kind === 'gun') {
        if (p.loaded[id] < it.mag && p.ammo[it.ammo] > 0) add('Reload', `reload:${arg}`);
        if (p.loaded[id] > 0) add(`Unload (${p.loaded[id]})`, `unload:${id}`);
      }
      add('Drop', `drophand:${arg}`, 'ghost');
      return { id, title: `${it.name}${p.hand === arg ? ' · in your hand' : ''}`, sub: it.kind === 'gun' ? gunSub(id) : it.desc, opts };
    }
    if (kind === 'worn') {
      const id = p.worn[arg];
      if (!id) {
        const mine = this.ownClothes()[arg];
        if (mine) return { id: null, pic: ItemIcons.url(mine.shape, mine.color), title: mine.name, sub: `Your own. ${clothesStatText(mine.stats)} Clothes you find can go on instead.`, opts };
        return { id: null, title: `${SLOT_NAMES[arg]}: nothing`, sub: SLOT_EMPTY[arg], opts };
      }
      add('Take off', `takeoff:${arg}`);
      add('Drop', `dropworn:${arg}`, 'ghost');
      return { id, title: ITEMS[id].name, sub: `${ITEMS[id].desc} ${clothesStatText(ITEMS[id].stats, ITEMS[id].pack)}`, opts };
    }
    if (kind === 'ground') {
      const near = game.groundNear();
      const n = near[Number(arg)];
      if (!n) return null;
      const g = n.g;
      const it = ITEMS[g.id];
      add('Take', `take:${arg}`);
      const verb = USE_VERB[it.kind];
      const usable = ['food', 'water', 'heal', 'medicine', 'clothes', 'weapon'].includes(it.kind) || (it.kind === 'gun' && !p.owns(g.id));
      if (usable && verb) add(`Take and ${verb.toLowerCase()}`, `takeuse:${arg}`);
      if (near.length > 1) add(`Take all (${near.length})`, 'takeall', 'ghost');
      const sub = 'On the ground. ' + (it.kind === 'ammo' ? `${g.n || 1} of them.` : it.kind === 'gun' ? `${g.loaded || 0} of ${it.mag} loaded.` : it.desc);
      return { id: g.id, title: it.name, sub, opts };
    }
    return null;
  },

  openItemMenu(spec, x, y) {
    const game = this.game;
    if (!game || game.state !== 'play' || !game.invOpen) return;
    const m = this.itemMenu(game, spec);
    if (!m) {
      this.closeItemMenu();
      return;
    }
    if (!this.menuEl) {
      const d = document.createElement('div');
      d.id = 'itemmenu';
      d.className = 'hidden';
      d.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.inv) this.actions.inventory(b.dataset.inv);
        this.closeItemMenu();
      });
      d.addEventListener('contextmenu', e => e.preventDefault());
      document.body.appendChild(d);
      this.menuEl = d;
    }
    const el = this.menuEl;
    const src = m.pic || (m.id && ItemIcons.url(m.id));
    const pic = src ? `<img src="${src}" alt="">` : '';
    el.innerHTML = `<div class="menu-head${m.opts.length ? '' : ' only'}">${pic}<div><b>${m.title}</b>${m.sub ? `<small>${keyify(m.sub)}</small>` : ''}</div></div>`
      + m.opts.map((o, i) => `<button data-inv="${o.what}" class="${o.cls || (i === 0 ? 'main' : '')}">${o.label}</button>`).join('');
    el.classList.remove('hidden');
    const r = el.getBoundingClientRect();
    el.style.left = Math.max(6, Math.min(x + 2, window.innerWidth - r.width - 6)) + 'px';
    el.style.top = Math.max(6, Math.min(y + 2, window.innerHeight - r.height - 6)) + 'px';
    this.el.inv2.querySelectorAll('.inv-box.menu').forEach(b => b.classList.remove('menu'));
    const box = this.el.inv2.querySelector(`[data-sel="${spec}"]`);
    if (box) box.classList.add('menu');
    this.menuSpec = spec;
  },

  closeItemMenu() {
    if (!this.menuSpec) return;
    this.menuSpec = null;
    this.menuEl.classList.add('hidden');
    this.el.inv2.querySelectorAll('.inv-box.menu').forEach(b => b.classList.remove('menu'));
  },

  morningCard(game) {
    const r = game.report || { day: game.day, lines: [] };
    return `<div class="card">
      <p class="kicker">Day ${r.day} &middot; 06:00</p>
      <h2 class="lead">Morning.</h2>
      ${r.lines.map(l => `<p>${l}</p>`).join('')}
      <button class="btn" data-action="continueDay"><span class="key-only">Press Enter to start</span><span class="touch-only">Start</span> the day</button>
    </div>`;
  },

  // Esc: settings (sound, zoom, shake, full screen) and the keys (see them, change them), then keep
  // going or quit to the start screen. Your character can't be changed once you are playing.
  pausedCard(game) {
    const tab = this.pauseTab || 'settings';
    const tabBtn = (id, label) => `<button class="look-tab${tab === id ? ' on' : ''}" data-action="pauseTab" data-arg="${id}">${label}</button>`;
    const toggle = (action, on) => `<button class="set-toggle${on ? ' on' : ''}" data-action="${action}">${on ? 'On' : 'Off'}</button>`;
    let body;
    if (tab === 'settings') {
      const z = Math.round((100 * Math.log(game.renderer.zoomGoal / ZOOM_MIN)) / Math.log(ZOOM_MAX / ZOOM_MIN));
      body = `<div class="set-list">
        <div class="set-row"><span>Volume</span><div class="look-range-wrap"><span>0</span><input type="range" class="look-range" data-setting="volume" min="0" max="100" value="${Settings.volume}"><output id="set-volume">${Settings.volume}%</output></div></div>
        <div class="set-row"><span>Sound<small><span class="key-only">${Keys.label('m')} turns it on or off</span><span class="touch-only">Also the SOUND button</span></small></span>${toggle('toggleSound', !Sound.muted)}</div>
        <div class="set-row"><span>Zoom<small><span class="key-only">The mouse wheel too</span><span class="touch-only">The − and + buttons too</span></small></span><div class="look-range-wrap"><span>Far</span><input type="range" class="look-range" data-setting="zoom" min="0" max="100" value="${clamp(z, 0, 100)}"><span>Close</span></div></div>
        <div class="set-row"><span>Screen shake<small>When a gun goes off, or you crash</small></span>${toggle('toggleShake', Settings.shake)}</div>
        <div class="set-row"><span>Text size<small>Follows your browser's text size too</small></span>${textSizeHtml()}</div>
        <div class="set-row"><span>HUD<small>Minimal: just the next step; no place name or item line</small></span>${segHtml('setHud', [['full', 'Full'], ['minimal', 'Minimal']], Settings.hud, 'HUD')}</div>
        ${document.fullscreenEnabled ? `<div class="set-row"><span>Full screen</span>${toggle('toggleFull', !!document.fullscreenElement)}</div>` : ''}
      </div>`;
    } else if (Input.touch) {
      body = controlsHtml() + '<p class="set-note">With a keyboard plugged in, the keys can be changed here.</p>';
    } else {
      const row = ([def, label]) => {
        const wait = this.capturing === def;
        const moved = Keys.get(def) !== def;
        return `<div class="key-row"><span>${label}</span><button class="key-btn${wait ? ' wait' : ''}${moved ? ' moved' : ''}" data-rebind="${def}">${wait ? 'Press a key...' : Keys.label(def)}</button></div>`;
      };
      body = `<div class="key-list">${KEY_ACTIONS.map(row).join('')}
        ${FIXED_KEYS.map(([k, v]) => `<div class="key-row fixed"><span>${v}</span><kbd>${k}</kbd></div>`).join('')}</div>
        <div class="key-foot"><p class="set-note">${this.capturing ? 'Press the new key. Esc keeps the old one.' : 'Click a key, then press the one you want. If another action has it, they swap.'}</p>
        <button class="btn ghost small" data-action="resetKeys"${Keys.changed() ? '' : ' disabled'}>Reset keys</button></div>`;
    }
    const quit = this.quitAsk
      ? `<p class="quit-ask">Quit to the menu? Your run is saved: Continue picks it up.</p>
        <div class="pause-buttons"><button class="btn danger" data-action="quit">Quit</button><button class="btn ghost" data-action="quitCancel">Stay</button></div>`
      : `<div class="pause-buttons"><button class="btn" data-action="resume"><span class="key-only">Keep going (Esc)</span><span class="touch-only">Keep going</span></button><button class="btn ghost" data-action="quitAsk">Quit to menu</button></div>`;
    return `<div class="card pause-card">
      <div class="pause-top">
        <canvas class="me-preview me-face"></canvas>
        <div><p class="kicker">Paused &middot; Day ${game.day} &middot; ${game.clockText()}</p><b class="pause-name">${PlayerLook.name()}</b>${game.player.role ? `<small class="pause-role">${ROLES[game.player.role].name}</small>` : ''}</div>
      </div>
      <div class="look-tabs">${tabBtn('settings', 'Settings')}${tabBtn('keys', 'Controls')}</div>
      <div class="pause-body">${body}</div>
      ${quit}
    </div>`;
  },

  pickCard() {
    return `<div class="picker">
      <canvas id="pick-canvas"></canvas>
      <aside class="pick-panel">
        <h2 class="lead">Choose your home</h2>
        <p><span class="key-only">Click</span><span class="touch-only">Tap</span> any house. That is where you start. Everything else is where it really is.</p>
        <div id="pick-info"></div>
        <p id="pick-hover" class="pick-hover">&nbsp;</p>
        <div class="pick-legend">
          ${PICK_MARKS.map(k => `<span><i style="background:${k.color}"></i>${k.label}</span>`).join('')}
          <span><i style="background:#f0c46a"></i>Home</span>
        </div>
        <div class="pick-buttons">
          <button class="btn ghost" data-action="randomHome">Random house<span class="key-only"> (R)</span></button>
          <button class="btn" data-action="startHere">Start here<span class="key-only"> (Enter)</span></button>
          <button class="btn ghost touch-only" data-action="back">Back</button>
        </div>
        <p class="best"><span class="key-only">Scroll to zoom, drag to move. Esc goes back.</span><span class="touch-only">Pinch to zoom, drag to move.</span></p>
      </aside>
      <div class="attribution">${TOWN_DATA.attribution}</div>
    </div>`;
  },

  // The town map: first thing in a run, and on F (MAP) while playing. The game waits while it is open.
  mapCard(game) {
    const c = game.camp;
    const p = game.player;
    Picker.game = game;
    const street = Picker.streetOf(game.home);
    const d = c ? Math.round(Math.hypot(c.x - p.x, c.y - p.y) / 10) * 10 : 0;
    const where = c ? `<b>${d} m ${compassWord(c.x - p.x, c.y - p.y)}</b>, ${c.place}` : 'not open yet';
    const first = !game.mapSeen;
    const text = first
      ? `<p>You start at home${street ? `, on ${street}` : ''}. The evacuation camp is ${where}.</p>
         <p>${game.outbreak ? 'Get there.' : 'It all starts at 2 pm. Get ready first, then get there. The police and soldiers at the checkpoints keep ammo.'}</p>`
      : `<p>The evacuation camp is ${where}.</p>`;
    return `<div class="picker map-view">
      <canvas id="pick-canvas"></canvas>
      <aside class="pick-panel">
        <h2 class="lead">${first ? 'Your way out' : 'Town map'}</h2>
        ${text}
        <div class="pick-legend">
          <span><i style="background:#f0c46a"></i>Home</span>
          <span><i style="background:#6fcf7f"></i>Evacuation camp</span>
          <span><i class="dia" style="background:#5b8de0"></i>Police checkpoint</span>
          <span><i class="sq" style="background:#9aa86a"></i>Army checkpoint</span>
          ${first ? '' : '<span><i style="background:#5bb8ff"></i>You</span>'}
          ${PICK_MARKS.map(k => `<span><i style="background:${k.color}"></i>${k.label}</span>`).join('')}
        </div>
        <div class="pick-buttons">
          <button class="btn" data-action="closeMap">${first ? 'Go' : 'Back'}<span class="key-only"> (Enter)</span></button>
        </div>
        <p class="best"><span class="key-only">Scroll to zoom, drag to move. ${Keys.label('f')} opens this map again.</span><span class="touch-only">Pinch to zoom, drag to move. MAP opens it again.</span></p>
      </aside>
      <div class="attribution">${TOWN_DATA.attribution}</div>
    </div>`;
  },

  overCard(game) {
    return `<div class="card over">
      <p class="kicker">Day ${game.day} &middot; ${game.clockText()}</p>
      <h2 class="lead">${game.endReason}</h2>
      <p>You made it to Day ${game.day}. Best so far: Day ${game.best}.</p>
      <p class="hint">You put down ${game.stats.kills} of them and searched ${game.stats.searched} places.</p>
      <button class="btn" data-action="restart"><span class="key-only">Press Enter to try again</span><span class="touch-only">Try again</span></button>
    </div>`;
  },

  // The guide (a checklist) before it starts; after, which way the camp is.
  updateGoal(game) {
    const el = this.el;
    const p = game.player;
    let html;
    let arrow = null;
    if (!game.outbreak) {
      const ready = game.readiness();
      html = `<div class="panel-title"><span>GUIDE</span><span class="goal-time">${ready.filter(r => r[1]).length} of ${ready.length} done</span></div>` +
        ready.map(([what, ok]) => `<div class="check${ok ? ' ok' : ''}"><i></i>${what}</div>`).join('');
    } else if (game.camp.hold && game.camp.hold.phase !== 'hold') {
      // At the camp: the radio first, then the flare.
      const c = game.camp;
      const h = c.hold;
      const has = p.inv.includes('flaregun');
      const title = h.phase === 'radio' ? 'CALL FOR RESCUE' : 'FIRE A FLARE';
      const note = h.phase === 'radio' ? 'Use the radio on the table by the tents to call headquarters.'
        : has ? `Fire the flare gun into the sky from inside the camp (${Input.touch ? 'USE' : Keys.label('e')}).`
        : 'Take the flare gun from the radio table.';
      html = `<div class="panel-title"><span>${title}</span><span class="goal-time">${h.phase === 'radio' ? 'radio' : 'flare'}</span></div>
        <div class="goal-note">${note}</div>`;
      const r = c.radio;
      const to = h.phase === 'flare' && has ? (game.insideCamp(p.x, p.y) ? null : c) : r;
      if (to && Math.hypot(to.x - p.x, to.y - p.y) > 2.5) arrow = Math.round((Math.atan2(to.y - p.y, to.x - p.x) * 180) / Math.PI);
    } else if (game.camp.hold) {
      const c = game.camp;
      const h = c.hold;
      const s = Math.max(0, Math.ceil(h.left));
      const left = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      const title = c.heli ? (c.heli.landed ? 'GET ON BOARD' : 'HELICOPTER') : 'HOLD THE CAMP';
      const right = c.heli ? (c.heli.landed ? 'landed' : 'coming in') : h.away ? 'waiting for you' : `rescue in ${left}`;
      const note = c.heli && c.heli.landed ? `Get to the helicopter and ${Input.touch ? 'tap USE' : 'press E'}.`
        : h.away ? 'Get back to the camp.'
        : `Keep them out of the camp. Wave ${h.wave}.`;
      html = `<div class="panel-title"><span>${title}</span><span class="goal-time">${right}</span></div>
        <div class="goal-note">${note}</div>`;
      if (h.away || (c.heli && c.heli.landed && Math.hypot(c.x - p.x, c.y - p.y) > 6)) arrow = Math.round((Math.atan2(c.y - p.y, c.x - p.x) * 180) / Math.PI);
    } else {
      const c = game.camp;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      const dist = d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 5) * 5 + ' m';
      const note = 'Get inside the fence. The soldiers will let you in.';
      html = `<div class="panel-title"><span>EVACUATION CAMP</span><span class="goal-time">${dist} ${compassWord(c.x - p.x, c.y - p.y)}</span></div>
        <div class="goal-note">${note}</div>`;
      arrow = Math.round((Math.atan2(c.y - p.y, c.x - p.x) * 180) / Math.PI);
    }
    this.put('goal', v => { el.goalBody.innerHTML = v; }, html);
    this.put('goalArrow', v => {
      el.goalArrow.classList.toggle('hidden', v === null);
      if (v !== null) el.goalArrow.style.transform = `rotate(${v}deg)`;
    }, arrow);
  },

  update(game, dt) {
    this.acc += dt;
    if (this.acc < 0.05) return;
    this.acc = 0;
    this.game = game;
    const el = this.el;
    const p = game.player;

    this.put('youName', v => { el.youName.textContent = v; }, PlayerLook.name());
    // clock
    this.put('day', v => { el.day.textContent = v; }, `DAY ${game.day}`);
    // The exact time only with a watch on; without one, the part of the day beside it is all you know.
    this.put('time', v => { el.time.textContent = v; el.time.classList.toggle('hidden', !v); }, p.worn.wrist ? formatClock(game.clock) : '');
    this.put('phase', v => { el.phase.textContent = v; el.phase.dataset.phase = game.phase(); }, game.phaseLabel());
    const pos = (((game.clock - TIME_CFG.dayStart + 1440) % 1440) / 1440) * 100;
    const place = game.map.placeName(p.x, p.y) || TOWN_DATA.name;
    this.put('place', v => { el.place.textContent = v; }, place);
    this.put('marker', v => { el.marker.style.left = v + '%'; }, pos.toFixed(1));

    // your hunger and thirst: a word and a sign as well as the colour
    const need = needsState(p.hunger, p.thirst);
    this.put('needsStatus', () => {
      el.needsStatus.innerHTML = stateHtml(need);
      el.needsStatus.dataset.level = need.level;
      el.needs.dataset.level = need.level;
    }, need.word);
    this.put('hunger', v => { el.hunger.style.width = v + '%'; }, Math.round(p.hunger));
    this.put('thirst', v => { el.thirst.style.width = v + '%'; }, Math.round(p.thirst));

    // you: your health as a bar, a number and a word
    const hpPct = clamp(Math.round((p.hp / (p.maxHp || PLAYER_CFG.maxHp)) * 100), 0, 100);
    this.put('hp', v => {
      el.hp.style.width = v + '%';
      el.hpNum.textContent = v;
      el.hp.parentNode.setAttribute('aria-valuenow', v);
    }, hpPct);
    const hs = healthState(hpPct);
    this.put('hpState', () => {
      el.hpState.innerHTML = stateHtml(hs);
      el.hpState.dataset.level = hs.level;
      el.vitals.dataset.level = hs.level;
    }, hs.word);
    const modeKey = game.resting ? 'rest' : p.aiming && !p.vehicle ? 'aim' : p.mode;
    const modeText = { rest: 'RESTING', aim: 'AIMING' }[modeKey] || p.mode.toUpperCase();
    this.put('mode', v => { el.mode.textContent = v; el.mode.dataset.mode = modeKey; }, modeText);

    // getting ready, then getting out
    this.updateGoal(game);
    this.put('light', v => { el.light.classList.toggle('hidden', !v); }, p.flashlight && !p.vehicle);
    this.put('invOpen', v => { el.inv2.classList.toggle('hidden', !v); }, game.invOpen && game.state === 'play');
    if (this.menuSpec && !(game.invOpen && game.state === 'play')) this.closeItemMenu();
    if (game.invOpen) {
      const sig = [p.primary, p.secondary, p.melee, p.hand, ...p.inv, JSON.stringify(p.loaded), JSON.stringify(p.ammo), p.flashlight,
        JSON.stringify(p.worn), !!p.vehicle, game.groundNear().map(n => n.i + n.g.id).join(','), this.invSel].join('|');
      this.put('invHtml', () => {
        this.closeItemMenu(); // what it offered may have changed (eaten, dropped, out of reach)
        el.inv2.innerHTML = this.invHtml(game);
      }, sig);
      // You, standing in what you have on, in the middle.
      const fig = el.inv2.querySelector('canvas.inv-figure');
      if (fig && game.renderer) game.renderer.drawFrontBody(fig, game.outfitColors(), performance.now() / 1000);
    }

    // hands
    const ids = HAND_SLOTS.map(s => p[s]);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const isGun = !!id && ITEMS[id].kind === 'gun';
      this.put('slot' + i, () => {
        const s = this.slots[i];
        { const n = s.querySelector('.name'); n.textContent = id ? ITEMS[id].short : ''; n.classList.toggle('long', !!id && ITEMS[id].short.length > 8); }
        s.querySelector('.count').textContent = isGun ? `${p.loaded[id]}/${ITEMS[id].mag}` : '';
        s.querySelector('.swatch').style.background = id ? ITEMS[id].color : 'transparent';
        const ico = s.querySelector('.ico');
        if (id) ico.src = ItemIcons.url(id);
        else ico.removeAttribute('src');
        ico.alt = id ? ITEMS[id].name : '';
        s.classList.toggle('empty', !id);
      }, id ? (isGun ? `${id}:${p.loaded[id]}` : id) : '');
      const holding = !!id && !!p.held() && p.hand === HAND_SLOTS[i];
      this.put('sel' + i, v => { this.slots[i].classList.toggle('sel', v); }, holding);
    }
    const selId = p.held();
    let info = selId ? `${ITEMS[selId].name}: ${keyify(ITEMS[selId].desc)}` : '';
    if (selId && ITEMS[selId].kind === 'gun') {
      const gun = ITEMS[selId];
      const spare = p.ammo[gun.ammo];
      info = `${gun.name}: ${p.loaded[selId]} of ${gun.mag} loaded, ${spare} spare ${ITEMS[gun.ammo].name.toLowerCase()}. ` +
        (p.reload ? 'Reloading...' : p.loaded[selId] < gun.mag && spare > 0 ? `${Keys.label('r')} to reload.` : keyify(gun.desc));
    }
    this.put('itemInfo', v => { el.itemInfo.textContent = v; }, info);

    // behind the wheel
    const v = p.vehicle;
    this.put('dashOn', on => { el.dash.classList.toggle('hidden', !on); }, !!v);
    if (v) {
      const def = VEHICLE_TYPES[v.kind];
      const state = v.hp <= 0 ? 'WRECKED' : v.fuel <= 0 ? 'NO FUEL' : v.running ? '' : 'ENGINE OFF';
      this.put('dashName', t => { el.dashName.textContent = t; }, def.name.toUpperCase() + (state ? ' · ' + state : ''));
      this.put('dashSpeed', t => { el.dashSpeed.textContent = t; }, Math.round(Math.abs(v.speed) * 3.6) + (v.speed < -0.3 ? ' R' : ''));
      this.put('dashFuel', w => { el.dashFuel.style.width = w + '%'; }, Math.round(v.fuel * 100));
      this.put('dashBody', w => { el.dashBody.style.width = w + '%'; }, Math.round(Math.max(0, v.hp) / def.hp * 100));
    }

    // what you can do here
    const lines = [];
    const t = game.targets;
    if (game.resting) lines.push(['Move', 'Get up']);
    else if (game.state === 'play' && !p.dead && p.vehicle) {
      lines.push(['Space', 'Horn']);
      lines.push(['E', Math.abs(p.vehicle.speed) > 1.5 ? 'Slow down to get out' : 'Get out']);
    } else if (game.state === 'play' && !p.dead) {
      if (t.use) {
        const u = t.use;
        const label = u.kind === 'search' ? 'Search the ' + FURNITURE[u.f.kind].label
          : u.kind === 'heli' ? 'Climb into the helicopter'
          : u.kind === 'radio' ? (game.camp.hold.phase === 'radio' ? 'Call headquarters on the radio' : 'Take the flare gun')
          : u.kind === 'flare' ? 'Fire the flare into the sky'
          : u.kind === 'supply' ? (u.sup.items.length ? `Take ${ITEMS[u.sup.items[0]].name.toLowerCase()} from the ${u.sup.label}` : `The ${u.sup.label} is empty`)
          : u.kind === 'crate' ? (u.crate.t > 0 ? `Ammo crate (refilled in ${Math.ceil(u.crate.t)} s)` : 'Take ammo from the crate')
          : u.kind === 'vehicle' ? `Drive the ${VEHICLE_TYPES[u.v.kind].name}` +
            (u.v.hp <= 0 ? ' (wrecked)' : u.v.fuel <= 0 ? ' (no fuel)' : ` (fuel ${Math.round(u.v.fuel * 100)}%)`)
          : `${u.o.open ? 'Close' : 'Open'} the ${u.kind}`;
        lines.push(['E', label]);
        if (u.kind === 'window' && u.o.open) lines.push(['Move', 'Walk into it to climb through']);
      }
      if (t.board) {
        const planks = p.inv.filter(id => id && ITEMS[id].kind === 'plank').length;
        lines.push(['Hold E', `Board up the ${t.board.o.kind}` + (planks ? ` (${planks} plywood)` : ' (no plywood)')]);
      }
      if (t.rest) lines.push(['R', game.outbreak ? 'Rest on your bed' : 'Wait here for it to start']);
      if (!game.invOpen) {
        const near = game.groundNear();
        if (near.length) lines.push(['G', near.length === 1 ? `Pick up the ${ITEMS[near[0].g.id].name.toLowerCase()}` : `${near.length} things on the ground`]);
      }
    }
    this.put('prompt', v => { el.prompt.innerHTML = v; },
      lines.map(([k, v]) => `<div><kbd>${Input.touch ? TOUCH_KEY[k] || k : promptKey(k)}</kbd>${v}</div>`).join(''));
    if (Input.touch) Touch.sync(game, lines);

    const a = p.action;
    this.put('progressOn', v => { el.progress.classList.toggle('hidden', !v); }, !!a);
    if (a) {
      el.progressFill.style.width = Math.min(100, (a.t / a.dur) * 100) + '%';
      this.put('progressLabel', v => { el.progressLabel.textContent = v; }, a.label);
    }

    // messages
    const toastKey = game.toasts.map(x => x.text).join('|');
    this.put('toasts', () => {
      el.toasts.innerHTML = '';
      for (const x of game.toasts) {
        const d = document.createElement('div');
        d.className = 'toast';
        d.textContent = x.text;
        // A new message slides in; the ones already showing stay put.
        if (!this.toastSeen) this.toastSeen = new WeakSet();
        if (!this.toastSeen.has(x)) {
          this.toastSeen.add(x);
          d.classList.add('in');
        }
        el.toasts.appendChild(d);
      }
    }, toastKey);
    const nodes = el.toasts.children;
    for (let i = 0; i < nodes.length && i < game.toasts.length; i++) {
      const x = game.toasts[i];
      nodes[i].style.opacity = x.t > x.life - 0.6 ? Math.max(0, (x.life - x.t) / 0.6) : 1;
    }
  },
};
