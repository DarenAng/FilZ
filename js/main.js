'use strict';
// Start-up and the frame loop.

(function main() {
  const canvas = document.getElementById('game');
  const game = new Game();
  const renderer = new Renderer(canvas, game);
  game.renderer = renderer;
  renderer.snapCamera();
  Input.init(canvas);

  let lookFrom = 'start'; // where the character editor was opened from
  // Sign in, Create account or Google. The password is read from its field here, handed to
  // Firebase and not kept; the field is emptied once you are in.
  function readEmail() {
    const el = document.getElementById('acct-email');
    UI.accountEmail = el ? el.value.trim() : '';
    return UI.accountEmail;
  }
  function accountSay(text, ok = false) {
    UI.accountError = text;
    UI.accountOk = ok;
    UI.accountStatus();
  }
  async function accountAttempt(how) {
    if (UI.accountBusy) return;
    const email = readEmail();
    if (how !== 'google') {
      const bad = Cloud.checkEmail(email);
      if (bad) return accountSay(bad);
    }
    UI.accountBusy = true;
    accountSay('');
    const passEl = document.getElementById('acct-pass');
    try {
      if (!(await Account.connect())) throw Cloud.lastError || { code: 'filz/load-failed' };
      const pass = passEl ? passEl.value : '';
      const user = how === 'google' ? await Cloud.signInGoogle(() => Account.setChoice('cloud'))
        : how === 'create' ? await Cloud.createAccount(email, pass)
        : await Cloud.signInEmail(email, pass);
      if (passEl) passEl.value = '';
      await Account.adopt(user);
      UI.accountBusy = false;
      UI.accountView = null;
      UI.accountEmail = '';
      UI.accountError = '';
      shown = null;
    } catch (e) {
      UI.accountBusy = false;
      accountSay(Cloud.message(e));
    }
  }
  async function answerMigrate(bring) {
    if (UI.accountBusy) return;
    UI.accountBusy = true;
    shown = null;
    try { await Account.migrate(bring); } finally {
      UI.accountBusy = false;
      shown = null;
    }
  }

  // A new game: start screen (your character), role, intro, the town map, then play.
  function startIntro() {
    Intro.begin(game);
    game.state = 'intro';
  }

  const actions = {
    // The start screen's Next (and Start new): on to the role screen. Nothing is made yet, so
    // Back from there keeps a saved run.
    start() {
      if (Account.connecting) return; // which save is yours is not known yet
      UI.newAsk = false;
      UI.startError = '';
      game.state = 'role';
    },
    // The role screen's Next: the run is made here. Every run starts in a random house somewhere
    // in town (the home picker is not used). Police and military roll the die first.
    beginRun() {
      if (game.state !== 'role') return;
      Account.clearRun(); // a new run replaces the saved one
      Autosave.t = 0;
      Sound.init();
      Trailer.stop(); // before the intro: stopping the trailer frees the camera
      game.newGame(randomHomeIndex(game.map));
      renderer.snapCamera();
      game.mapSeen = false;
      game.rollRole(RoleChoice.get());
      if (game.roleRoll.face > 0) game.state = 'roll';
      else startIntro();
    },
    skipIntro() {
      if (game.state !== 'intro') return;
      Intro.stop();
      game.state = 'map';
    },
    // The start screen's Continue: the saved run, back as it was.
    async continueRun() {
      if (game.state !== 'start' || UI.loadingRun || Account.connecting) return;
      UI.loadingRun = true;
      try {
        const data = await Account.loadRun();
        if (!data) return;
        Sound.init();
        RunSave.restore(game, data);
        renderer.snapCamera();
        game.mapSeen = true;
        game.invOpen = false;
        Autosave.t = 0;
        game.state = 'play';
      } catch (e) {
        UI.startError = 'This save could not be loaded.';
      } finally {
        UI.loadingRun = false;
        shown = null;
      }
    },
    // ---- Accounts, on the start screen ----
    chooseOffline() { Account.setChoice('offline'); shown = null; },
    openSignIn() {
      UI.accountView = 'signin';
      UI.accountError = '';
      UI.accountOk = false;
      UI.accountBusy = false;
      shown = null;
      // Firebase loads while you type.
      Account.connect().then(ok => {
        if (!ok && UI.accountView === 'signin') {
          UI.accountError = Account.error;
          UI.accountStatus();
        }
      });
    },
    closeSignIn() {
      UI.accountView = null;
      UI.accountError = '';
      UI.accountEmail = '';
      shown = null;
    },
    signIn() { accountAttempt('signin'); },
    createAccount() { accountAttempt('create'); },
    googleSignIn() { accountAttempt('google'); },
    async forgotPassword() {
      if (UI.accountBusy) return;
      const email = readEmail();
      const bad = Cloud.checkEmail(email);
      if (bad) return accountSay(bad);
      UI.accountBusy = true;
      accountSay('');
      try {
        if (!(await Account.connect())) throw Cloud.lastError || { code: 'filz/load-failed' };
        await Cloud.resetPassword(email);
        accountSay('Check your email for a reset link.', true);
      } catch (e) {
        accountSay(Cloud.message(e));
      } finally {
        UI.accountBusy = false;
        UI.accountStatus();
      }
    },
    async signOut() {
      await Account.signOut();
      shown = null;
    },
    migrateYes() { answerMigrate(true); },
    migrateNo() { answerMigrate(false); },
    pickMode(id) { if (id === 'single') UI.mode = 'single'; }, // Co-op comes next
    // New game over a saved run asks first.
    newGameAsk() { UI.newAsk = true; shown = null; },
    newGameCancel() { UI.newAsk = false; shown = null; },
    rollDone() {
      if (game.state === 'roll') startIntro();
    },
    // The role screen's buttons.
    pickRole(id) {
      if (game.state !== 'role') return;
      RoleChoice.set(id);
      shown = null;
    },
    openMap() {
      if (game.state !== 'play') return;
      game.invOpen = false;
      game.state = 'map';
    },
    closeMap() {
      Sound.init();
      game.mapSeen = true;
      game.state = 'play';
    },
    startHere() {
      Sound.init();
      game.newGame(Picker.selected);
      saveHome(game.homeIndex);
      renderer.snapCamera();
      game.state = 'play';
    },
    randomHome() { Picker.random(); },
    back() { game.state = 'start'; },
    continueDay() { Sound.init(); game.state = 'play'; },
    resume() {
      Sound.init();
      Input.capture = null;
      UI.capturing = null;
      UI.quitAsk = false;
      game.state = 'play';
    },
    // The pause menu: its tabs, settings, keys, and quitting to the start screen.
    pauseTab(tab) {
      UI.pauseTab = tab;
      Input.capture = null;
      UI.capturing = null;
      shown = null;
    },
    setting(name, value) {
      if (name === 'volume') {
        Settings.setVolume(value);
        const out = document.getElementById('set-volume');
        if (out) out.textContent = Settings.volume + '%';
      } else if (name === 'zoom') {
        renderer.zoomGoal = ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, value / 100);
        try { localStorage.setItem(ZOOM_KEY, renderer.zoomGoal.toFixed(3)); } catch { /* private mode */ }
      }
    },
    toggleSound() {
      Sound.init();
      Sound.setMuted(!Sound.muted);
      shown = null;
    },
    setText(v) {
      Settings.setText(v);
      shown = null;
    },
    setHud(v) {
      Settings.setHud(v);
      shown = null;
    },
    toggleShake() {
      Settings.shake = !Settings.shake;
      Settings.save();
      shown = null;
    },
    toggleFull() {
      const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      Promise.resolve(p).catch(() => {}).finally(() => { shown = null; });
    },
    // Click a key, then press the new one (Esc keeps the old one).
    rebind(def) {
      if (game.state !== 'paused') return;
      UI.capturing = def;
      shown = null;
      Input.capture = key => {
        if (key !== 'escape' && Keys.allowed(key)) Keys.set(def, key);
        UI.capturing = null;
        shown = null;
      };
    },
    resetKeys() {
      Keys.reset();
      shown = null;
    },
    quitAsk() { UI.quitAsk = true; shown = null; },
    quitCancel() { UI.quitAsk = false; shown = null; },
    quit() {
      UI.quitAsk = false;
      Input.capture = null;
      UI.capturing = null;
      game.invOpen = false;
      game.state = 'start';
    },
    // Try again / Play again: the role screen, as you are (a new random house comes with Next).
    restart() {
      UI.newAsk = false;
      game.state = 'role';
    },
    // "Change username" on the start screen: ask again, with the name you have now filled in.
    renameStart() {
      UI.renaming = true;
      shown = null;
    },
    // The start screen asks for your name before anything else.
    setName() {
      const input = document.getElementById('start-name');
      const name = input ? input.value.trim() : '';
      if (!name) {
        if (input) input.focus();
        return;
      }
      const first = !PlayerLook.look.name && !UI.renaming; // your very first name: make your character next
      PlayerLook.beginEdit();
      PlayerLook.set('name', name);
      PlayerLook.commit();
      UI.renaming = false;
      shown = null; // show the start card again, now with your name
      if (first) actions.editLook();
    },
    // The character editor, from the start screen only: once you are playing, you stay as you are.
    editLook() {
      if (game.state !== 'start' || !PlayerLook.look.name) return;
      lookFrom = 'start';
      PlayerLook.beginEdit();
      game.state = 'look';
    },
    setLook(spec) {
      const i = spec.indexOf(':');
      PlayerLook.set(spec.slice(0, i), spec.slice(i + 1));
      if (spec.slice(0, i) !== 'name') UI.refreshLook();
    },
    randomLook() { PlayerLook.randomize(); UI.refreshLook(); },
    resetShape() { PlayerLook.resetShape(); UI.refreshLook(); },
    doneLook() {
      const name = document.getElementById('look-name');
      if (name) PlayerLook.set('name', name.value);
      PlayerLook.commit();
      game.state = lookFrom;
    },
    cancelLook() { PlayerLook.cancel(); game.state = lookFrom; },
    pause() { if (game.state === 'play') game.state = 'paused'; },
    refreshOverlay() { shown = null; }, // touch mode changed: redraw the card in front
    // A button in the inventory (G).
    inventory(what) {
      if (game.state !== 'play') return;
      const [verb, arg] = what.split(':');
      if (verb === 'close') game.invOpen = false;
      else if (verb === 'hand') game.toggleHand(arg);
      else if (verb === 'bag') game.useBagItem(Number(arg));
      else if (verb === 'drop') game.dropBagItem(Number(arg));
      else if (verb === 'drophand') game.dropHand(arg);
      else if (verb === 'take' || verb === 'takeuse') {
        // The number is the box under ON THE GROUND: things within reach, nearest first.
        const near = game.groundNear()[Number(arg)];
        if (!near) return;
        const id = near.g.id;
        if (game.takeGround(near.g) && verb === 'takeuse') {
          const i = game.player.inv.indexOf(id);
          if (i >= 0) game.useBagItem(i);
        }
      } else if (verb === 'takeall') game.takeAllGround();
      else if (verb === 'light') game.toggleFlashlight();
      else if (verb === 'takeoff') game.takeOff(arg);
      else if (verb === 'dropworn') game.dropWorn(arg);
      else if (verb === 'dropall') game.dropAllOf(arg);
      else if (verb === 'unload') game.unloadGun(arg);
      else if (verb === 'reload') game.reloadSlot(arg);
      else if (verb === 'stow') game.stowHand(arg);
      else if (verb === 'move') {
        const [i, j] = arg.split('-').map(Number);
        game.moveBagItem(i, j);
      }
    },
  };
  UI.init(actions);

  let shown = null;
  Touch.init(game, renderer, actions);
  function syncOverlay() {
    if (shown === game.state) return;
    if (shown === 'pick' || shown === 'map') Picker.detach();
    shown = game.state;
    if (game.state === 'play') UI.hideOverlay();
    else UI.showOverlay(game.state, game);
    if (game.state === 'pick' || game.state === 'map') Picker.attach(game);
  }

  function globalKeys() {
    if (game.state === 'role') {
      if (Input.hit('enter')) actions.beginRun();
      else if (Input.hit('escape')) actions.back();
      return;
    }
    if (game.state === 'roll') {
      if (Input.hit('enter')) actions.rollDone();
      return;
    }
    if (game.state === 'intro') {
      if (Input.hit('enter') || Input.hit('escape') || Input.hit(' ')) actions.skipIntro();
      return;
    }
    if (game.state === 'map') {
      if (Input.hit('enter') || Input.hit('escape') || Input.hit('f')) actions.closeMap();
      return;
    }
    if (game.state === 'play' && Input.hit('f')) {
      actions.openMap();
      return;
    }
    if (game.state === 'look') {
      if (Input.hit('enter')) actions.doneLook();
      else if (Input.hit('escape')) actions.cancelLook();
      else if (Input.hit('r')) actions.randomLook();
      else if (Input.hit('tab')) { const tabs = Object.keys(LOOK_GROUPS); UI.setLookTab(tabs[(tabs.indexOf(UI.lookTab || 'body') + 1) % tabs.length]); }
      return;
    }
    if (game.state === 'start' && startView() === 'signin') {
      if (Input.hit('escape')) actions.closeSignIn();
      else if (Input.hit('enter')) actions.signIn();
      return;
    }
    if (game.state === 'start' && startView() !== 'main') return; // the buttons answer these
    if (game.state === 'start' && UI.renaming && Input.hit('escape')) {
      UI.renaming = false; // keep the name you had
      shown = null;
      return;
    }
    if (game.state === 'start' && Input.hit('c')) {
      actions.editLook();
      return;
    }
    if (Input.hit('enter')) {
      if (game.state === 'start') {
        if (PlayerLook.look.name && !UI.renaming) {
          if (UI.newAsk) actions.start();
          else if (Account.runInfo) actions.continueRun();
          else actions.start();
        }
        else actions.setName();
      }
      else if (game.state === 'morning') actions.continueDay();
      else if (game.state === 'paused') actions.resume();
      else if (game.state === 'over' || game.state === 'won') actions.restart();
      else if (game.state === 'pick') actions.startHere();
    }
    if (game.state === 'pick') {
      if (Input.hit('r')) actions.randomHome();
      if (Input.hit('escape')) actions.back();
      return;
    }
    if (Input.wheel && game.state === 'play') renderer.zoomBy(Input.wheel);
    if (Input.hit('g') && game.state === 'play') game.invOpen = !game.invOpen;
    if (Input.hit('escape') && game.invOpen && game.state === 'play') {
      game.invOpen = false;
    } else if (Input.hit('escape') || Input.hit('p')) {
      if (game.state === 'play') game.state = 'paused';
      else if (game.state === 'paused') {
        if (UI.quitAsk) actions.quitCancel();
        else actions.resume();
      }
    }
    if (Input.hit('m')) {
      Sound.setMuted(!Sound.muted);
      game.toast(Sound.muted ? 'Sound off.' : 'Sound on.');
      if (game.state === 'paused') shown = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'play') game.state = 'paused';
  });

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    // While you play, the keys you chose stand for the default ones (menus keep the plain keys).
    Input.remap = game.state === 'play' || game.state === 'map' || game.state === 'paused';
    globalKeys();
    // The start screen plays the trailer beside the panel (and keeps it while you edit your
    // character or pick your role).
    if (game.state === 'start') {
      Trailer.begin(game);
      Trailer.tick(dt);
    } else if (game.state !== 'look' && game.state !== 'role') Trailer.stop();
    if (Trailer.el) Trailer.el.classList.toggle('hidden', game.state !== 'start');
    // The intro moves the camera itself, then hands you the map.
    if (game.state === 'intro' && Intro.tick(dt)) actions.skipIntro();
    Sound.quiet = game.state === 'start' || game.state === 'look' || game.state === 'role';
    game.update(dt);
    Autosave.tick(game, dt);
    Account.tick(dt);
    Sound.ambience(game, dt);
    Sound.engineHum(game);
    Sound.shuffles(game, dt);
    syncOverlay();
    if (game.state === 'start' || game.state === 'paused' || game.state === 'look') UI.drawPortraits(renderer, now / 1000);
    if (game.state === 'pick' || game.state === 'map') {
      Picker.draw(now / 1000);
    } else {
      renderer.updateCamera(dt);
      renderer.draw(now / 1000);
    }
    UI.update(game, dt);
    Input.endFrame();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Signed in last time? Then again now (Firebase remembers you). Either way, a saved run to Continue
  // shows on the start card once the answer is in.
  Account.onChange = () => { if (game.state === 'start') shown = null; };
  Account.onProfile = () => {
    const z = Number(localStorage.getItem(ZOOM_KEY));
    if (z >= ZOOM_MIN && z <= ZOOM_MAX) renderer.userZoom = renderer.zoomGoal = z;
  };
  Account.onWarn = text => { if (game.state === 'play') game.toast(text); };
  Account.start(game).catch(() => {});

  // Handy for poking at the game from the browser console.
  window.__game = game;
})();
