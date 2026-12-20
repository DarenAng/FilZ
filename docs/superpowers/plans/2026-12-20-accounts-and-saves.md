# Accounts, Cloud Saves and Continue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a player leave a run and Continue it later, offline (this browser) or on a Firebase account that also carries their profile.

**Architecture:** A run is rebuilt from its seed and home house (town and loot are seeded), then the
changes since the start are laid over it (`js/save.js`). `js/account.js` decides where saves and the
profile live: localStorage offline, Firestore when signed in (`js/cloud.js`, Firebase loaded on
demand). The start screen gains the account line, a sign-in card, Single player / Co-op, and Continue.

**Tech Stack:** Vanilla JS classic scripts (globals, no bundler), Canvas 2D, Firebase Web SDK 13.5.1
(Auth + Firestore, ES modules loaded with `import()` from gstatic), Node `vm` tests.

**Spec:** `docs/superpowers/specs/2026-12-20-accounts-and-saves-design.md`

## Global Constraints

- All player-facing text in English.
- Passwords are only ever passed to Firebase Auth; never stored, logged or put in a URL. Never log emails.
- Firebase SDK URL base: `https://www.gstatic.com/firebasejs/13.5.1/` (`firebase-app.js`, `firebase-auth.js`, `firebase-firestore.js`). Config: `FIREBASE_CONFIG` in `js/firebase-config.js`.
- Firestore paths: profile `players/{uid}`, run `players/{uid}/saves/current`. Firestore rejects nested arrays, so the run and the profile are stored as JSON strings in a `data` field.
- A saved run must stay under 300 000 characters of JSON (Firestore's document limit is 1 MiB).
- Offline play must work with no internet and from `file://`; Firebase loads only when Sign in is used.
- localStorage keys used today stay as they are: `filz-look`, `filz-role`, `filz-settings`, `filz.bestDay`, `filz.zoom`. New keys: `filz-run` (offline run), `filz-offline-profile` (offline profile kept while signed in), `filz-account-choice` (`'offline'` once chosen).
- Tests run under Node with a Map-backed fake localStorage; browser checks must restore any localStorage key they touch (`filz-settings` must stay absent).
- The folder is not a git repository: there are no commit steps.

## Review Focus

- Continue after saving while driving: you are back in the same vehicle, where it was, engine off (Task 1 test `drivingRoundTrip`).
- A corrupt or older-version save in storage: the start screen shows no Continue and does not crash (Task 2 test `corruptSaveIgnored`).
- No internet or Firebase fails to load: Sign in shows "No internet. You can still play offline." and offline play is unchanged (Task 3 test `initFailureKeepsOffline`).
- Dying or winning deletes the save; nothing is saved from the over/won screens (Task 2 test `endClearsSave`).
- Game opened from a file: Sign in says it needs the web address instead of failing silently (Task 3 test `fileProtocolMessage`).

---

### Task 1: Run snapshot and restore (`js/save.js`)

**Files:**
- Create: `js/save.js`, `tests/harness.js`, `tests/save_test.js`
- Modify: `js/game.js` (`newGame(homeIndex, seed)`; mark taken-from containers `f.touched = true` where `f.items = left` is set, ~line 815), `index.html` (script after `js/soldiers.js`)

**Interfaces:**
- Produces: `game.newGame(homeIndex, seed?)` — a given seed replaces the random one; everything else unchanged.
- Produces: `RunSave.VERSION = 1`; `RunSave.capture(game) -> SaveData`; `RunSave.restore(game, data) -> void` (calls `newGame(data.homeIndex, data.seed)`, clears `toasts`, lays the state over; does not change `game.state`); `RunSave.label(data) -> 'Day 1 · 13:20'`.
- Produces: `SaveData` = `{ v, savedAt, seed, homeIndex, day, clock, game: { playTime, homeHeat, nightVisitors, stats, outbreak, popT }, player: { x, y, angle, hp, maxHp, sneak, inv, primary, secondary, melee, hand, vehicle (id or null), hunger, thirst, worn, role, perks, flashlight, ammo, loaded }, openings: [[key, open, broken, boards, hp]], containers: [[furnitureIndex, searched, items]], vehicles: [[id, cx, cy, angle, fuel, hp]], ground: [...], camp: { hold, heli, flare, radioGun, crate: [t, rounds, shells], supplies: [items...], fireT, warned }, checkpoints: [[spawnT, crateT, rounds, shells]], soldiers: [[x, y, angle, hp, dead, deadT, fallAngle, risen]], zombies: [[x, y, hp, night, uniform, wave]] }`.
- Produces: `tests/harness.js` exports `load(root, files) -> vm context` with fake `localStorage` (Map), `Sound`, `Input` stubs as in the existing scratchpad tests; `GAME_FILES` = data, config, look, map, rooms, noise, pathfind, entities, settings, game, driving, evac, soldiers, save.

Rules the tests pin: openings are saved only when they differ from new (`open || broken || boards > 0 || hp < start hp`); containers only when `searched || touched`; all vehicles; living zombies only, restored with `state 'wander'` at their saved spot (Claude's call); a restored vehicle is moved with `unparkVehicle` / `parkVehicle`, `running false`, `speed 0`; fuses, projectiles, shots, fx, actions and reloads are not saved.

- [ ] **Step 1: Write `tests/save_test.js`** with checks printed as `PASS name` / `FAIL name: detail`, exit code 1 on any failure:
  - `seedIsDeterministic`: two Games with `newGame(993, 12345)` have equal container items (JSON of all `f.items`), equal camp `x, y, gate`, equal checkpoint positions.
  - `roundTrip`: on `newGame(993, 777)`, set state `play`, step 2 s, then change: move the player, bag `['water','bandage',null,...]`, wear `goggles` in `headgear`, open a door, board a window (`boards = 2`), take one item from a container, drop an item on the ground, start the outbreak, put the camp in phase `hold` with `left = 123.4` and a flare, kill soldier 0. `a = capture(g)`; `b = capture(restore(new Game(), JSON.parse(JSON.stringify(a))))`; `JSON.stringify` of both without `savedAt` are equal.
  - `drivingRoundTrip`: player in vehicle 3 after it is moved 6 m and turned 0.7 rad; after restore `p.vehicle === map.vehicles[3]`, `cx, cy, angle` equal, `running === false`.
  - `zombiesBack`: 12 living zombies (one `uniform`, one `wave`) → 12 after restore, same `x, y` within 0.001, flags kept; dead ones not saved.
  - `sizeOk`: `JSON.stringify(a).length < 300000` (print the length).
  - `label`: `day 2, clock 13*60+20.4` → `'Day 2 · 13:20'`.
- [ ] **Step 2: Run** `node tests/save_test.js` — expect FAIL (`RunSave is not defined`).
- [ ] **Step 3: Implement** `newGame(homeIndex, seed)`, `f.touched`, and `js/save.js`; add the script tag.
- [ ] **Step 4: Run** `node tests/save_test.js` — expect every line PASS, exit 0. Also rerun the old scratchpad suite (`drive_test`, `nomigo_test`, `board_test`) to see nothing else moved.

### Task 2: Offline saves, autosave and Continue

**Files:**
- Create: `js/account.js`, `tests/account_test.js`
- Modify: `js/main.js` (actions, frame loop), `js/ui.js` (`startCard`), `css/style.css`, `index.html` (script after `js/save.js`, before `js/ui.js`)

**Interfaces:**
- Consumes: `RunSave.capture / restore / label / VERSION`.
- Produces: `LocalRunStore = { load() -> SaveData|null, save(data), clear() }` on key `filz-run`; `load` returns null for bad JSON or `v !== RunSave.VERSION`.
- Produces: `Account = { mode: 'offline'|'cloud', user: null, runInfo: null|{label}, async refreshRun(), async loadRun() -> SaveData|null, async saveRun(data), async clearRun() }` — offline mode uses `LocalRunStore`; cloud mode is added in Task 3.
- Produces: `Autosave = { t: 0, dirty: false, tick(game, dt) }` in `js/account.js`: counts real seconds only in state `play`; saves at 60 s and on every change of state from `play` to `paused` or `start`; on the change into `over` or `won` calls `Account.clearRun()`; never saves from any other state.
- Produces in `main.js`: `actions.continueRun()` (load → restore → `renderer.snapCamera()`, `mapSeen = true`, state `play`), `actions.newGameAsk()` / `actions.newGameCancel()`; `actions.start()` clears the saved run first. `quit()` saves before leaving (via the `paused → start` change).
- UI (start card, only when named): with a save, a primary button `Continue: Day 1 · 13:20` above `New game`; New game asks "Start a new game? Your saved run (Day 1 · 13:20) will be lost." with Start new / Keep it. Enter = Continue when a save exists (Claude's call).

- [ ] **Step 1: Write `tests/account_test.js`**:
  - `localSaveLoad`: `Account.saveRun(capture(g))` then `loadRun()` gives equal JSON; `runInfo.label` is `'Day 1 · …'`.
  - `corruptSaveIgnored`: `localStorage['filz-run'] = '{oops'` → `loadRun()` null, `runInfo` null; `{"v":0}` → null.
  - `autosaveTiming`: state `play`, `tick(dt 0.5)` 119 times → exactly 0 saves before 60 s and 1 after; switching to `paused` → 1 more; ticking in `paused` → no more.
  - `endClearsSave`: with a save stored, state goes `play → over` → `filz-run` absent; same for `won`; ticking in `over` stores nothing.
- [ ] **Step 2: Run** `node tests/account_test.js` — expect FAIL.
- [ ] **Step 3: Implement** `js/account.js`, the `main.js` hooks (`Autosave.tick(game, dt)` once per frame after `game.update`), the start card buttons and the ask card.
- [ ] **Step 4: Run** both test files — all PASS.
- [ ] **Step 5: Browser check** (tab-2, back up and restore `filz-run`): start a run, walk 20 m, open a door, press Esc → reload page → start screen shows `Continue: Day 1 · HH:MM`; Continue puts you at the same spot with the door open; die (`g.player.hp = 0`) → back on the start screen, no Continue. Screenshot the start card with Continue.

### Task 3: Firebase sign-in and account storage

**Files:**
- Create: `js/cloud.js`, `tests/cloud_test.js`
- Modify: `js/account.js` (cloud mode, profile), `index.html` (`js/firebase-config.js`, `js/cloud.js` before `js/account.js`)

**Interfaces:**
- Produces: `Cloud = { ready, user: null|{uid, email, name}, async init() -> boolean, async signInEmail(email, pw), async createAccount(email, pw), async signInGoogle(), async signOut(), async resetPassword(email), onUser(fn), async getDoc(path) -> object|null, async setDoc(path, obj), async deleteDoc(path), message(error) -> string }`. `init` imports the three SDK modules once, `initializeApp(FIREBASE_CONFIG)`, wires `onAuthStateChanged`; resolves false on any load error. Google uses `signInWithPopup`, falling back to `signInWithRedirect` on `auth/popup-blocked`.
- Produces: `Cloud.message(err)` copy: `auth/invalid-credential`, `auth/wrong-password`, `auth/user-not-found` → "Wrong email or password."; `auth/email-already-in-use` → "That email already has an account. Sign in instead."; `auth/weak-password` → "Use at least 6 characters."; `auth/invalid-email` → "That is not an email address."; `auth/network-request-failed` or load failure → "No internet. You can still play offline."; `auth/unauthorized-domain` or `location.protocol === 'file:'` → "Sign-in works from the game's web address, not from a file."; `auth/popup-closed-by-user` → "" (no message); anything else → "Sign-in failed. Try again."
- Produces: `Profile = { capture() -> { look, role, settings, best, zoom }, apply(p) }` (writes the five existing keys and reloads `PlayerLook`, `Settings`, `RoleChoice`, `game.best`, renderer zoom), plus `Account.backupOffline()` / `Account.restoreOffline()` on `filz-offline-profile`.
- Produces: `Account.signedIn(user) -> Promise<'migrate'|'ready'>`: back up the offline profile; read `players/{uid}`; if missing and the offline profile has a name or `filz-run` exists → `'migrate'`; else apply the cloud profile (or a blank one) → `'ready'`. `Account.migrate(bring: boolean)`: bring = write offline profile (and run) to the account then apply; not = start blank. `Account.signOut()`: `Cloud.signOut()`, restore the offline profile, mode `offline`. In cloud mode `loadRun / saveRun / clearRun` use `players/{uid}/saves/current` with `{ day, clock, label, savedAt, data: JSON string }`; the profile doc is `{ username, updatedAt, data: JSON string }`, pushed when `JSON.stringify(Profile.capture())` changes, checked every 5 s while signed in (Claude's call). Write failures toast "Could not reach your account. Trying again next save." and never throw into the game loop.
- Testing note: Claude may not create accounts on the live Firebase project, so these tests use a `FakeCloud` with the same interface; the live sign-in is checked by the user in Task 4.

- [ ] **Step 1: Write `tests/cloud_test.js`** (fake `Cloud` and `localStorage`):
  - `messages`: each code above maps to its exact text.
  - `fileProtocolMessage`: with `location.protocol = 'file:'`, `Cloud.message({code:'x'})` is the file message.
  - `firstSignInMigrate`: offline name `Mizu` and a local run → `signedIn` → `'migrate'`; `migrate(true)` → fake doc `players/u1` has username `Mizu`, `saves/current` has the run; `PlayerLook.look.name === 'Mizu'`.
  - `firstSignInFresh`: `migrate(false)` → name `''`, no cloud run; offline keys come back after `signOut()` (name `Mizu`, `filz-run` still there).
  - `cloudRunRoundTrip`: `saveRun / loadRun / clearRun` in cloud mode touch only the fake doc, never `filz-run`.
  - `initFailureKeepsOffline`: fake `init` resolves false → `Account.mode === 'offline'`, error text "No internet. You can still play offline."
- [ ] **Step 2: Run** `node tests/cloud_test.js` — expect FAIL.
- [ ] **Step 3: Implement** `js/cloud.js` and the cloud parts of `js/account.js`.
- [ ] **Step 4: Run** all three test files — all PASS.
- [ ] **Step 5: Browser check:** on localhost:5173, `await Cloud.init()` is true and `firebase-app.js` 13.5.1 loaded (network list); no console errors; no sign-in attempted by Claude.

### Task 4: Start screen: offline or sign in, single player or co-op

**Files:**
- Modify: `js/ui.js` (`startCard`, new `signInCard`, `migrateCard`), `js/main.js` (actions), `css/style.css`

**Interfaces:**
- Consumes: `Account`, `Cloud`, `RunSave.label`.
- Produces actions: `chooseOffline()`, `openSignIn()`, `closeSignIn()`, `signIn()`, `createAccount()`, `googleSignIn()`, `forgotPassword()`, `signOut()`, `migrateYes()`, `migrateNo()`, `pickMode(id)`.
- `UI.accountView`: `null | 'signin' | 'migrate'`; `UI.accountError` text; `UI.accountBusy` disables buttons while waiting.

Copy (exact): first visit, not signed in, no `filz-account-choice`: two buttons **Play offline** / **Sign in**, line "Signing in keeps your game on your account." After that, a top line `Offline · Sign in` or `Signed in as <username, or the email until a username is set> · Sign out`. Sign-in card: Email, Password (`type=password`, `autocomplete=current-password`), **Sign in**, **Create account**, **Continue with Google**, "Forgot password?", **Back**; Enter submits Sign in; "Forgot password?" sends Firebase's reset email to the typed address and says "Check your email for a reset link." Migrate card: "Bring your offline profile onto this account?" listing name, look, role, settings, best day and "saved run (Day 1 · 13:20)" when there is one, **Bring it** / **Start fresh**. Mode row under the role line: **Single player** (selected) and **Co-op** (disabled, "coming next").

- [ ] **Step 1: Browser check before** (tab-2): screenshot the current start card.
- [ ] **Step 2: Implement** the cards, actions and styles (match `.card`, `.btn`, `.role-line` styles; phone layout too).
- [ ] **Step 3: Browser check after:** first-visit choice shows and `Play offline` stores `filz-account-choice`; Sign in card opens/closes; empty email shows "That is not an email address." without contacting Firebase; Co-op is disabled; Continue still works; screenshots desktop and phone (375×812, reset after); localStorage restored; no console errors.
- [ ] **Step 4: Run** all test files and the old scratchpad suite — PASS.

### Task 5: Docs and handover

**Files:**
- Modify: `README.md` (Accounts and saves section, files list), `docs/design.md`, memory notes

- [ ] **Step 1:** README: how Continue works, what is saved, offline vs account, that sign-in needs the Live Server address, where the Firebase config and rules live, that `firestore.rules` must be retyped in the console when changed, how to run `node tests/*.js`.
- [ ] **Step 2:** design.md: start screen, saves and accounts bullets with the user's asks and Claude's calls.
- [ ] **Step 3:** Hand the user the live check: on 127.0.0.1:5500 press F5, Sign in → Create account with their own email, play a minute, Esc, reload, Continue; then Firebase console → Firestore → Data shows `players/<id>`.
