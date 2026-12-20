'use strict';
// How you are, in words and a small picture as well as a colour, so nothing is told by colour
// alone. level ('ok' | 'warn' | 'bad') picks the colour; word and icon say the same thing.

const STATUS_ICONS = {
  heart: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14.2S1.8 10.4 1.8 6a3.2 3.2 0 0 1 6.2-1.2A3.2 3.2 0 0 1 14.2 6C14.2 10.4 8 14.2 8 14.2z"/></svg>',
  ok: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.6l3.1 3L13 4.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  warn: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l6.6 12H1.4z"/><path d="M8 6v3.6M8 11.6v.2" stroke="#111" stroke-width="1.8" stroke-linecap="round"/></svg>',
  bad: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.6"/><path d="M5.4 5.4l5.2 5.2M10.6 5.4l-5.2 5.2" stroke="#111" stroke-width="1.9" stroke-linecap="round"/></svg>',
};

// Health as a share of the most you can have (0..100).
function healthState(pct) {
  if (pct >= 70) return { word: 'Fine', icon: 'ok', level: 'ok' };
  if (pct >= 35) return { word: 'Hurt', icon: 'warn', level: 'warn' };
  return { word: 'Badly hurt', icon: 'bad', level: 'bad' };
}

// Hunger and thirst (0..100): told once either passes NEEDS.warn, the worst at 100.
function needsState(hunger, thirst) {
  const words = [];
  if (hunger >= NEEDS.warn) words.push(hunger >= 100 ? 'Starving' : 'Hungry');
  if (thirst >= NEEDS.warn) words.push(thirst >= 100 ? 'Parched' : 'Thirsty');
  if (!words.length) return { word: 'Fine', icon: 'ok', level: 'ok' };
  const bad = hunger >= 100 || thirst >= 100;
  return { word: words.join(' · '), icon: bad ? 'bad' : 'warn', level: bad ? 'bad' : 'warn' };
}
