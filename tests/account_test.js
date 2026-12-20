'use strict';
// Offline saves, autosave and Continue: node tests/account_test.js
const { load, GAME_FILES, runner, assert, eq } = require('./harness');

const ctx = load([...GAME_FILES, 'js/account.js']);
const X = ctx.__expose;
const lazy = name => new Proxy({}, {
  get: (_, k) => { const o = X(name); return typeof o[k] === 'function' ? o[k].bind(o) : o[k]; },
  set: (_, k, v) => { X(name)[k] = v; return true; },
});
const Game = X('Game');
const RunSave = X('RunSave');
const Account = lazy('Account');
const Autosave = lazy('Autosave');
const store = ctx.localStorage;
const { check, done } = runner();

// Count the writes of the saved run.
let writes = 0;
const setItem = store.setItem;
store.setItem = (k, v) => { if (k === 'filz-run') writes++; return setItem(k, v); };

const g = new Game();
g.newGame(993, 31337);
g.state = 'play';
const noTime = d => { const c = JSON.parse(JSON.stringify(d)); delete c.savedAt; return c; };

check('localSaveLoad', async () => {
  store.clear();
  const a = RunSave.capture(g);
  await Account.saveRun(a);
  const b = await Account.loadRun();
  eq(noTime(b), noTime(a), 'same run back');
  assert(Account.runInfo && /^Day 1 · \d\d:\d\d$/.test(Account.runInfo.label), 'label ' + JSON.stringify(Account.runInfo));
});

check('corruptSaveIgnored', async () => {
  store.setItem('filz-run', '{oops');
  eq(await Account.loadRun(), null, 'bad JSON');
  eq(Account.runInfo, null, 'no Continue for bad JSON');
  store.setItem('filz-run', '{"v":0,"day":1,"clock":600}');
  eq(await Account.loadRun(), null, 'old version');
  eq(Account.runInfo, null, 'no Continue for an old version');
});

check('autosaveTiming', async () => {
  store.clear();
  writes = 0;
  g.state = 'play';
  Autosave.tick(g, 0.5); // the first tick sees the run start
  writes = 0;
  for (let i = 0; i < 118; i++) Autosave.tick(g, 0.5);
  eq(writes, 0, 'nothing before a minute');
  Autosave.tick(g, 0.5);
  Autosave.tick(g, 0.5);
  eq(writes, 1, 'one save at a minute');
  g.state = 'paused';
  Autosave.tick(g, 0.5);
  eq(writes, 2, 'pausing saves');
  for (let i = 0; i < 200; i++) Autosave.tick(g, 0.5);
  eq(writes, 2, 'nothing while paused');
  g.state = 'start';
  Autosave.tick(g, 0.5);
  eq(writes, 2, 'quitting from the pause menu was already saved');
  g.state = 'play';
  Autosave.tick(g, 0.5);
  g.state = 'start';
  Autosave.tick(g, 0.5);
  eq(writes, 3, 'leaving play for the start screen saves');
});

check('endClearsSave', async () => {
  for (const end of ['over', 'won']) {
    store.clear();
    g.state = 'play';
    Autosave.tick(g, 0.5);
    await Account.saveRun(RunSave.capture(g));
    assert(store.getItem('filz-run'), 'saved first');
    g.state = end;
    Autosave.tick(g, 0.5);
    eq(store.getItem('filz-run'), null, end + ' deletes the save');
    eq(Account.runInfo, null, 'no Continue after ' + end);
    writes = 0;
    for (let i = 0; i < 300; i++) Autosave.tick(g, 0.5);
    eq(writes, 0, 'nothing saved on the ' + end + ' screen');
  }
});

done();
