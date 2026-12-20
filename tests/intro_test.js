'use strict';
// The intro's timeline and camera path: node tests/intro_test.js
const { load, runner, assert, eq } = require('./harness');

const ctx = load();
const Intro = ctx.__expose('Intro');
const { check, done } = runner();

check('fourLinesInOrder', () => {
  eq(Intro.LINES.length, 4, 'four lines');
  for (let i = 1; i < Intro.LINES.length; i++) assert(Intro.LINES[i].at > Intro.LINES[i - 1].at, 'line ' + i + ' after the one before');
  assert(Intro.LEN >= 14 && Intro.LEN <= 20, 'about 16 seconds, got ' + Intro.LEN);
  assert(Intro.LINES[3].at < Intro.LEN - 2, 'the last line stays up a while');
});

check('lineAt', () => {
  eq(Intro.lineAt(0), -1, 'nothing before the first line');
  Intro.LINES.forEach((l, i) => {
    eq(Intro.lineAt(l.at), i, 'line ' + i + ' at its time');
    eq(Intro.lineAt(l.at + 0.01), i, 'line ' + i + ' just after');
  });
  eq(Intro.lineAt(Intro.LEN + 5), 3, 'the last line holds to the end');
});

check('camAt', () => {
  const from = { x: 10, y: 20, zoom: 0.5 };
  const to = { x: 110, y: 220, zoom: 1 };
  eq(Intro.camAt(0, from, to), from, 'starts at from');
  eq(Intro.camAt(1, from, to), to, 'ends at to');
  const mid = Intro.camAt(0.5, from, to);
  assert(mid.x > 10 && mid.x < 110 && mid.zoom > 0.5 && mid.zoom < 1, 'in between at the middle');
  const early = Intro.camAt(0.1, from, to);
  assert(early.x - 10 < (110 - 10) * 0.1, 'eases in: slower than a straight line at the start');
});

done();
