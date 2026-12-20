'use strict';
// Signing in, the profile on the account, and saves on the account: node tests/cloud_test.js
// Firebase itself is replaced by a stand-in that keeps documents in a Map.
const { load, GAME_FILES, runner, assert, eq } = require('./harness');

const { check, done } = runner();

// The real js/cloud.js, for its messages (nothing here talks to Firebase).
const real = load(['js/firebase-config.js', 'js/cloud.js']);
const RealCloud = new Proxy({}, { get: (_, k) => { const o = real.__expose('Cloud'); return typeof o[k] === 'function' ? o[k].bind(o) : o[k]; } });

const docs = new Map();
const fake = {
  initOk: true, user: null, lastError: null, failWrites: false,
  async init() { return this.initOk; },
  onUser() {},
  async getDoc(p) { return docs.has(p) ? JSON.parse(docs.get(p)) : null; },
  async setDoc(p, o) { if (this.failWrites) throw { code: 'unavailable' }; docs.set(p, JSON.stringify(o)); },
  async deleteDoc(p) { docs.delete(p); },
  async signOut() { this.user = null; },
  message: e => RealCloud.message(e),
};
const ctx = load([...GAME_FILES, 'js/account.js'], { Cloud: fake });
const X = ctx.__expose;
const bound = name => new Proxy({}, {
  get: (_, k) => { const o = X(name); return typeof o[k] === 'function' ? o[k].bind(o) : o[k]; },
  set: (_, k, v) => { X(name)[k] = v; return true; },
});
const Account = bound('Account');
const PlayerLook = bound('PlayerLook');
const RunSave = X('RunSave');
const store = ctx.localStorage;
const Game = X('Game');
const g = new Game();
g.newGame(993, 2024);
g.state = 'play';

const RUN = 'players/u1/saves/current';
const noTime = d => { const c = JSON.parse(JSON.stringify(d)); delete c.savedAt; return c; };
const warnings = [];

check('messages', () => {
  const m = code => RealCloud.message({ code });
  eq(m('auth/invalid-credential'), 'Wrong email or password.');
  eq(m('auth/wrong-password'), 'Wrong email or password.');
  eq(m('auth/user-not-found'), 'Wrong email or password.');
  eq(m('auth/email-already-in-use'), 'That email already has an account. Sign in instead.');
  eq(m('auth/weak-password'), 'Use at least 6 characters.');
  eq(m('auth/invalid-email'), 'That is not an email address.');
  eq(m('auth/network-request-failed'), 'No internet. You can still play offline.');
  eq(m('filz/load-failed'), 'No internet. You can still play offline.');
  eq(m('auth/unauthorized-domain'), "Sign-in works from the game's web address, not from a file.");
  eq(m('auth/popup-closed-by-user'), '');
  eq(m('auth/something-new'), 'Sign-in failed. Try again.');
  eq(RealCloud.checkEmail(''), 'That is not an email address.');
  eq(RealCloud.checkEmail('player@example.com'), '');
});

check('fileProtocolMessage', () => {
  real.location.protocol = 'file:';
  try {
    eq(RealCloud.message({ code: 'x' }), "Sign-in works from the game's web address, not from a file.");
  } finally {
    real.location.protocol = 'http:';
  }
});

check('firstSignInMigrate', async () => {
  store.clear();
  store.setItem('filz-look', JSON.stringify({ name: 'Mizu' }));
  store.setItem('filz-role', 'mason');
  PlayerLook.look = X('loadLook')();
  X('LocalRunStore').save(RunSave.capture(g));
  Account.game = g;
  Account.onWarn = w => warnings.push(w);
  eq(await Account.signedIn({ uid: 'u1', email: 'p@example.com', name: '' }), 'migrate');
  await Account.migrate(true);
  const prof = JSON.parse(docs.get('players/u1'));
  eq(prof.username, 'Mizu', 'username on the account');
  eq(JSON.parse(prof.data).role, 'mason', 'role on the account');
  eq(JSON.parse(JSON.parse(docs.get(RUN)).data).v, 1, 'run on the account');
  eq(PlayerLook.look.name, 'Mizu', 'name in the game');
  assert(Account.runInfo && Account.runInfo.label.startsWith('Day 1'), 'Continue offered');
  eq(Account.mode, 'cloud');
});

check('firstSignInFresh', async () => {
  await Account.signOut();
  eq(await Account.signedIn({ uid: 'u2', email: 'q@example.com', name: '' }), 'migrate');
  await Account.migrate(false);
  eq(PlayerLook.look.name, '', 'blank name');
  eq(JSON.parse(docs.get('players/u2')).username, '', 'blank on the account');
  assert(!docs.has('players/u2/saves/current'), 'no run on the new account');
  eq(Account.runInfo, null, 'no Continue');
  await Account.signOut();
  eq(PlayerLook.look.name, 'Mizu', 'offline name back');
  eq(store.getItem('filz-role'), 'mason', 'offline role back');
  assert(store.getItem('filz-run'), 'offline run still here');
  assert(Account.runInfo, 'offline Continue back');
  eq(store.getItem('filz-offline-profile'), null, 'backup cleared');
  eq(Account.mode, 'offline');
});

check('cloudRunRoundTrip', async () => {
  eq(await Account.signedIn({ uid: 'u1', email: 'p@example.com', name: '' }), 'ready');
  eq(PlayerLook.look.name, 'Mizu', 'profile from the account');
  const before = store.getItem('filz-run');
  g.clock += 30;
  const a = RunSave.capture(g);
  await Account.saveRun(a);
  eq(JSON.parse(docs.get(RUN)).label, RunSave.label(a), 'label on the document');
  eq(noTime(await Account.loadRun()), noTime(a), 'same run back');
  await Account.clearRun();
  assert(!docs.has(RUN), 'deleted from the account');
  eq(Account.runInfo, null);
  eq(store.getItem('filz-run'), before, 'the offline save was not touched');
});

check('profilePushed', async () => {
  X('RoleChoice').set('nurse');
  Account.tick(2);
  eq(JSON.parse(JSON.parse(docs.get('players/u1')).data).role, 'mason', 'not before 5 s');
  Account.tick(3.1);
  await new Promise(r => setTimeout(r, 0));
  eq(JSON.parse(JSON.parse(docs.get('players/u1')).data).role, 'nurse', 'pushed');
});

check('saveFailureWarns', async () => {
  fake.failWrites = true;
  try {
    await Account.saveRun(RunSave.capture(g));
  } finally {
    fake.failWrites = false;
  }
  eq(warnings[warnings.length - 1], 'Could not reach your account. Trying again next save.');
});

check('cloudLoadFailureSaysSo', async () => {
  await Account.signedIn({ uid: 'u1', email: 'p@example.com', name: '' });
  await Account.saveRun(RunSave.capture(g));
  const get = fake.getDoc;
  fake.getDoc = async () => { throw { code: 'unavailable' }; };
  try {
    await Account.refreshRun();
  } finally {
    fake.getDoc = get;
  }
  eq(Account.runInfo, null, 'no Continue offered');
  eq(Account.error, 'Could not reach your account to look for your saved run.');
  await Account.refreshRun();
  eq(Account.error, '', 'cleared once it answers');
  assert(Account.runInfo, 'Continue back');
});

check('endedSessionRestoresOffline', async () => {
  // Signed in last time (the account's profile is in the game's keys), but Firebase no longer has a user.
  store.setItem('filz-offline-profile', JSON.stringify({ look: { name: 'Mizu' }, role: 'mason', settings: null, best: 0, zoom: null }));
  store.setItem('filz-look', JSON.stringify({ name: 'AccountName' }));
  store.setItem('filz-account-choice', 'cloud');
  Account.user = null;
  Account.mode = 'offline';
  fake.user = null;
  await Account.start(g);
  eq(PlayerLook.look.name, 'Mizu', 'the offline profile is back');
  eq(store.getItem('filz-offline-profile'), null, 'backup used up');
  eq(store.getItem('filz-account-choice'), 'offline', 'shows as offline');
  eq(Account.mode, 'offline');
});

check('initFailureKeepsOffline', async () => {
  await Account.signOut();
  fake.initOk = false;
  store.setItem('filz-account-choice', 'cloud');
  eq(await Account.connect(), false);
  eq(Account.mode, 'offline');
  eq(Account.error, 'No internet. You can still play offline.');
  eq(PlayerLook.look.name, 'Mizu', 'offline profile in use');
  assert(Account.runInfo, 'offline Continue still there');
});

done();
