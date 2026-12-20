'use strict';
// Where your saved run lives, and saving it on its own.
// Offline: in this browser (localStorage). Signed in: on your account (see js/cloud.js).

const RUN_KEY = 'filz-run';
const OFFLINE_PROFILE_KEY = 'filz-offline-profile'; // your offline profile, kept while you are signed in
const CHOICE_KEY = 'filz-account-choice';           // 'offline' or 'cloud': what you picked last

// Your profile: what follows you to your account. It lives in the same keys the game always used.
const PROFILE_KEYS = { look: LOOK_KEY, role: ROLE_KEY, settings: SETTINGS_KEY, best: BEST_KEY, zoom: 'filz.zoom' };
const BLANK_PROFILE = { look: null, role: null, settings: null, best: 0, zoom: null };

const Profile = {
  capture() {
    const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
    const json = k => { try { return JSON.parse(get(k)); } catch { return null; } };
    return {
      look: json(PROFILE_KEYS.look),
      role: get(PROFILE_KEYS.role),
      settings: json(PROFILE_KEYS.settings),
      best: Number(get(PROFILE_KEYS.best)) || 0,
      zoom: Number(get(PROFILE_KEYS.zoom)) || null,
    };
  },

  // Writes the profile into the game's keys and reloads what reads them.
  apply(p) {
    const put = (k, v) => {
      try {
        if (v === null || v === undefined || v === '' || v === 0) localStorage.removeItem(k);
        else localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      } catch { /* private mode */ }
    };
    p = { ...BLANK_PROFILE, ...(p || {}) };
    put(PROFILE_KEYS.look, p.look);
    put(PROFILE_KEYS.role, p.role);
    put(PROFILE_KEYS.settings, p.settings);
    put(PROFILE_KEYS.best, p.best ? String(p.best) : null);
    put(PROFILE_KEYS.zoom, p.zoom ? String(p.zoom) : null);
    PlayerLook.look = loadLook();
    PlayerLook.draft = null;
    if (PlayerLook.init) PlayerLook.init();
    Object.assign(Settings, { volume: 80, shake: true, keys: {} });
    Settings.load();
    if (typeof Sound !== 'undefined' && Sound.applyVolume) Sound.applyVolume();
  },
};


// The saved run in this browser. A bad or older save counts as none.
const LocalRunStore = {
  load() {
    try {
      const data = JSON.parse(localStorage.getItem(RUN_KEY));
      return data && data.v === RunSave.VERSION ? data : null;
    } catch {
      return null;
    }
  },
  save(data) {
    try { localStorage.setItem(RUN_KEY, JSON.stringify(data)); } catch { /* private mode or full */ }
  },
  clear() {
    try { localStorage.removeItem(RUN_KEY); } catch { /* private mode */ }
  },
};

const Account = {
  mode: 'offline', // 'offline' | 'cloud'
  user: null,      // { uid, email, name } when signed in
  runInfo: null,   // { label } when there is a run to Continue
  error: '',       // why signing in did not work
  pending: null,   // 'migrate' while the game asks whether to bring your offline profile along
  game: null,      // set by main.js: the best day and zoom follow the profile
  onChange: null,  // main.js redraws the start screen
  onWarn: null,    // main.js shows a message in the game
  connecting: false, // true while a returning player is being signed in again at start-up
  signing: null,      // the sign-in being handled, so two notices of it do not both run
  onProfile: null,    // main.js: the zoom follows the profile
  pushT: 0,
  lastPushed: '',
  listening: false,

  note(data) {
    this.runInfo = data ? { label: RunSave.label(data) } : null;
    return data;
  },
  changed() { if (this.onChange) this.onChange(); },
  warn(text) { if (this.onWarn) this.onWarn(text); },
  choice() { try { return localStorage.getItem(CHOICE_KEY); } catch { return null; } },
  setChoice(v) { try { localStorage.setItem(CHOICE_KEY, v); } catch { /* private mode */ } },
  runPath() { return `players/${this.user.uid}/saves/current`; },
  profilePath() { return `players/${this.user.uid}`; },

  // At start-up: someone who signed in last time is signed in again (Firebase remembers them).
  async start(game) {
    this.game = game;
    if (this.choice() === 'cloud') {
      this.connecting = true;
      this.changed();
      try {
        // Firebase no longer has you signed in (signed out elsewhere, or the sign-in expired):
        // your offline profile comes back and the game shows as offline.
        if ((await this.connect()) && this.mode !== 'cloud') {
          this.restoreOffline();
          this.setChoice('offline');
        }
      } finally {
        this.connecting = false;
      }
    } else this.restoreOffline();
    await this.refreshRun();
    this.changed();
  },

  // Loads Firebase. False, with this.error set, when it cannot (no internet, opened from a file).
  async connect() {
    this.error = '';
    const ok = await Cloud.init();
    if (!ok) {
      this.error = Cloud.message(Cloud.lastError || { code: 'filz/load-failed' });
      this.toOffline();
      await this.refreshRun();
      return false;
    }
    if (!this.listening) {
      this.listening = true;
      Cloud.onUser(u => this.userChanged(u));
    }
    if (Cloud.user) await this.adopt(Cloud.user);
    return true;
  },

  async userChanged(u) {
    if (u) await this.adopt(u);
    else if (!u && this.mode === 'cloud') {
      this.toOffline();
      await this.refreshRun();
    }
    this.changed();
  },

  // Firebase and the sign-in form can both report the same sign-in: it is handled once.
  adopt(user) {
    if (this.user && this.user.uid === user.uid && this.mode === 'cloud') {
      return this.signing || Promise.resolve(this.pending || 'ready');
    }
    this.signing = this.signedIn(user);
    return this.signing;
  },

  // Someone signed in: their profile comes from the account. The first time, if this browser has
  // an offline profile or run, the game asks whether to bring it along ('migrate').
  async signedIn(user) {
    this.user = user;
    this.mode = 'cloud';
    this.error = '';
    this.setChoice('cloud');
    if (!this.offlineBackup()) this.backupOffline();
    let doc = null;
    try {
      doc = await Cloud.getDoc(this.profilePath());
    } catch {
      this.warn('Could not reach your account. Trying again next save.');
    }
    if (!doc) {
      const off = this.offlineBackup() || BLANK_PROFILE;
      if ((off.look && off.look.name) || LocalRunStore.load()) {
        this.pending = 'migrate';
        this.runInfo = null;
        return 'migrate';
      }
      this.useProfile(BLANK_PROFILE);
      await this.pushProfile();
    } else {
      let p = BLANK_PROFILE;
      try { p = JSON.parse(doc.data); } catch { /* a broken profile: start blank */ }
      this.useProfile(p);
    }
    this.pending = null;
    await this.refreshRun();
    return 'ready';
  },

  // The answer to "bring your offline profile onto this account?". The offline copy stays too.
  async migrate(bring) {
    const p = bring ? (this.offlineBackup() || BLANK_PROFILE) : BLANK_PROFILE;
    this.useProfile(p);
    await this.pushProfile();
    const run = bring ? LocalRunStore.load() : null;
    if (run) await this.saveRun(run);
    this.pending = null;
    await this.refreshRun();
    this.changed();
  },

  async signOut() {
    this.signing = null;
    try { await Cloud.signOut(); } catch { /* signed out here anyway */ }
    this.setChoice('offline');
    this.toOffline();
    await this.refreshRun();
    this.changed();
  },

  toOffline() {
    this.user = null;
    this.mode = 'offline';
    this.pending = null;
    this.restoreOffline();
  },

  offlineBackup() {
    try { return JSON.parse(localStorage.getItem(OFFLINE_PROFILE_KEY)); } catch { return null; }
  },
  backupOffline() {
    try { localStorage.setItem(OFFLINE_PROFILE_KEY, JSON.stringify(Profile.capture())); } catch { /* private mode */ }
  },
  restoreOffline() {
    const p = this.offlineBackup();
    if (!p) return;
    this.useProfile(p);
    try { localStorage.removeItem(OFFLINE_PROFILE_KEY); } catch { /* private mode */ }
  },

  useProfile(p) {
    Profile.apply(p);
    this.lastPushed = JSON.stringify(Profile.capture());
    if (this.onProfile) this.onProfile();
    if (this.game) this.game.best = loadBest();
  },

  async pushProfile() {
    if (this.mode !== 'cloud' || !this.user) return;
    const p = Profile.capture();
    this.lastPushed = JSON.stringify(p);
    try {
      await Cloud.setDoc(this.profilePath(), {
        username: (p.look && p.look.name) || '', updatedAt: Date.now(), data: JSON.stringify(p),
      });
    } catch {
      this.lastPushed = '';
      this.warn('Could not reach your account. Trying again next save.');
    }
  },

  // Every 5 s while signed in: a changed profile goes up to the account.
  tick(dt) {
    if (this.mode !== 'cloud' || this.pending || !this.user) return;
    this.pushT += dt;
    if (this.pushT < 5) return;
    this.pushT = 0;
    if (JSON.stringify(Profile.capture()) !== this.lastPushed) this.pushProfile();
  },

  // Looks for a saved run, for the start screen's Continue button.
  async refreshRun() {
    await this.loadRun();
    return this.runInfo;
  },

  async loadRun() {
    if (this.mode !== 'cloud') return this.note(LocalRunStore.load());
    if (this.pending) return this.note(null);
    let doc;
    try {
      doc = await Cloud.getDoc(this.runPath());
    } catch {
      this.error = 'Could not reach your account to look for your saved run.';
      return this.note(null);
    }
    this.error = '';
    try {
      const data = doc && JSON.parse(doc.data);
      return this.note(data && data.v === RunSave.VERSION ? data : null);
    } catch {
      return this.note(null); // a broken save is skipped
    }
  },

  async saveRun(data) {
    this.note(data);
    if (this.mode !== 'cloud') {
      LocalRunStore.save(data);
      return;
    }
    try {
      await Cloud.setDoc(this.runPath(), {
        day: data.day, clock: data.clock, label: RunSave.label(data), savedAt: data.savedAt, data: JSON.stringify(data),
      });
    } catch {
      this.warn('Could not reach your account. Trying again next save.');
    }
  },

  async clearRun() {
    this.note(null);
    if (this.mode !== 'cloud') {
      LocalRunStore.clear();
      return;
    }
    try { await Cloud.deleteDoc(this.runPath()); } catch { /* it goes with the next save */ }
  },
};

// Saves the run every minute of play, and when you pause or leave it; dying or winning deletes it.
const Autosave = {
  EVERY: 60, // seconds of play
  t: 0,
  prev: null,

  tick(game, dt) {
    const s = game.state;
    const was = this.prev;
    this.prev = s;
    if (s === 'play') {
      this.t += dt;
      if (this.t >= this.EVERY) this.save(game);
      return;
    }
    if (was === 'play' && (s === 'paused' || s === 'start')) this.save(game);
    else if ((s === 'over' || s === 'won') && was !== s) {
      this.t = 0;
      Account.clearRun();
    }
  },

  save(game) {
    this.t = 0;
    if (game.player.dead) return;
    Promise.resolve(Account.saveRun(RunSave.capture(game))).catch(() => {});
  },
};
