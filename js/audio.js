'use strict';
// Every sound is made on the fly with the Web Audio API, so there are no audio files to load.

const Sound = {
  ctx: null,
  out: null,
  buf: null,
  muted: false,
  cricketT: 0,

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.out = this.ctx.createGain();
    this.out.gain.value = this.level();
    this.out.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  },

  setMuted(m) {
    this.muted = m;
    this.applyVolume();
  },

  // Volume from the pause menu (80 is how loud it always was).
  level() { return this.muted ? 0 : 0.75 * (Settings.volume / 100); },
  applyVolume() { if (this.out) this.out.gain.value = this.level(); },

  // The dead: a buzz from the throat shaped by the mouth (two resonances), with a wobble and breath.
  // groan: long and low, while they wander. growl: rougher, while they hunt. snarl: short and harsh,
  // when one sees you or has hold of you. tone (0..1) gives each one its own pitch.
  voice(kind, v, pan, tone) {
    const c = this.ctx;
    if (!c || v < 0.03) return;
    // No more than six at once (the nearest ones are loud enough to win anyway).
    this.voiceEnds = (this.voiceEnds || []).filter(t => t > c.currentTime);
    if (this.voiceEnds.length >= 6) return;
    const r = Math.random;
    tone = Number.isFinite(tone) ? tone : r();
    const K = {
      groan: { dur: 1.2 + r() * 1.0, f0: 78 + tone * 40, drop: 0.8, f1: 520, f1to: 380, f2: 1050, wob: 4 + r() * 2, depth: 0.04, rough: 0, gain: 0.3, breath: 0.25, attack: 0.18 },
      growl: { dur: 0.7 + r() * 0.5, f0: 95 + tone * 45, drop: 0.85, f1: 620, f1to: 460, f2: 1250, wob: 6, depth: 0.05, rough: 27, gain: 0.36, breath: 0.35, attack: 0.08 },
      snarl: { dur: 0.45 + r() * 0.2, f0: 150 + tone * 60, drop: 0.7, f1: 780, f1to: 520, f2: 1500, wob: 9, depth: 0.08, rough: 33, gain: 0.45, breath: 0.5, attack: 0.02 },
    }[kind];
    const now = c.currentTime;
    const end = now + K.dur;
    const stopAt = end + 0.05;
    // The throat, wobbling.
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(K.f0, now);
    osc.frequency.linearRampToValueAtTime(K.f0 * K.drop, end);
    const lfo = c.createOscillator();
    lfo.frequency.value = K.wob;
    const lfoAmt = c.createGain();
    lfoAmt.gain.value = K.f0 * K.depth;
    lfo.connect(lfoAmt);
    lfoAmt.connect(osc.frequency);
    const env = c.createGain();
    // The mouth: two resonances that close a little as the breath runs out, and some body.
    const formant = (f, to, q, g) => {
      const b = c.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.setValueAtTime(f, now);
      b.frequency.linearRampToValueAtTime(to, end);
      b.Q.value = q;
      const gg = c.createGain();
      gg.gain.value = g;
      osc.connect(b);
      b.connect(gg);
      gg.connect(env);
    };
    formant(K.f1, K.f1to, 4, 1.6);
    formant(K.f2, K.f2 * 0.85, 6, 0.9);
    formant(240, 200, 0.8, 0.35);
    // Breath through it.
    const br = c.createBufferSource();
    br.buffer = this.buf;
    br.loop = true;
    const bf = c.createBiquadFilter();
    bf.type = 'bandpass';
    bf.frequency.value = 1100;
    bf.Q.value = 0.7;
    const bg = c.createGain();
    bg.gain.value = K.breath;
    br.connect(bf);
    bf.connect(bg);
    bg.connect(env);
    // A rattle in the throat for the angry ones.
    let node = env;
    let am = null;
    if (K.rough) {
      const rattle = c.createGain();
      rattle.gain.value = 0.6;
      am = c.createOscillator();
      am.frequency.value = K.rough;
      const amAmt = c.createGain();
      amAmt.gain.value = 0.4;
      am.connect(amAmt);
      amAmt.connect(rattle.gain);
      env.connect(rattle);
      node = rattle;
    }
    const peak = Math.max(0.0002, K.gain * v);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + K.attack);
    env.gain.setValueAtTime(peak, Math.max(now + K.attack, end - K.dur * 0.4));
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      node.connect(p);
      node = p;
    }
    node.connect(this.out);
    for (const s of [osc, lfo, am]) {
      if (!s) continue;
      s.start(now);
      s.stop(stopAt);
    }
    br.start(now, r() * 0.8);
    br.stop(stopAt);
    this.voiceEnds.push(stopAt);
  },

  // The dead dragging their feet close by: you hear them before you see them.
  shuffles(game, dt) {
    if (!this.ctx || this.muted || this.quiet || game.state !== 'play' || !dt) return;
    const p = game.player;
    let n = 0;
    for (const z of game.zombies) {
      if (z.dead) continue;
      const moved = z.shufX === undefined ? 0 : Math.hypot(z.x - z.shufX, z.y - z.shufY);
      z.shufX = z.x;
      z.shufY = z.y;
      const d = Math.hypot(z.x - p.x, z.y - p.y);
      if (p.vehicle || d > 8 || moved / dt < 0.25 || z.stunT > 0) continue;
      z.shufT = (z.shufT === undefined ? Math.random() * 0.6 : z.shufT) - dt;
      if (z.shufT > 0) continue;
      z.shufT = 0.55 + Math.random() * 0.35;
      if (n++ >= 4) continue;
      let vol = 1 - d / 8;
      if (!hasLineOfSight(game.map, p.x, p.y, z.x, z.y)) vol *= 0.5;
      this.play('shuffle', vol, clamp((z.x - p.x) / 10, -0.85, 0.85));
    }
  },

  // Connect a source through optional filter and stereo pan, with a quick envelope.
  envelope(src, { t, dur, gain, attack, pan, filter }) {
    const c = this.ctx;
    const now = c.currentTime + t;
    let node = src;
    if (filter) {
      const f = c.createBiquadFilter();
      f.type = filter.type;
      f.frequency.value = filter.freq;
      f.Q.value = filter.q ?? 1;
      node.connect(f);
      node = f;
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    node.connect(g);
    node = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      node.connect(p);
      node = p;
    }
    node.connect(this.out);
    return now;
  },

  noise({ t = 0, dur = 0.1, freq = 1000, q = 1, type = 'bandpass', gain = 0.3, attack = 0.004, pan = 0 }) {
    if (!this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buf;
    src.loop = true;
    const now = this.envelope(src, { t, dur, gain, attack, pan, filter: { type, freq, q } });
    src.start(now, Math.random() * 0.8);
    src.stop(now + dur + 0.05);
  },

  tone({ t = 0, dur = 0.2, freq = 220, to = null, type = 'sine', gain = 0.2, attack = 0.01, lp = null, pan = 0 }) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    const now = this.envelope(osc, { t, dur, gain, attack, pan, filter: lp ? { type: 'lowpass', freq: lp } : null });
    osc.frequency.setValueAtTime(freq, now);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, now + dur);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  },

  play(source, vol = 1, pan = 0, tone = Math.random()) {
    if (!this.ctx || this.muted || this.quiet) return; // quiet: the trailer plays without sound
    const v = vol;
    const r = Math.random;
    switch (source) {
      case 'step': this.noise({ dur: 0.06, freq: 650, q: 0.8, gain: 0.05 * v, pan }); break;
      case 'run': this.noise({ dur: 0.08, freq: 480, q: 0.7, gain: 0.13 * v, pan }); break;
      case 'door':
        this.tone({ dur: 0.38, freq: 200, to: 120, type: 'sawtooth', gain: 0.045 * v, lp: 900, pan });
        this.noise({ t: 0.3, dur: 0.08, freq: 300, gain: 0.08 * v, pan });
        break;
      case 'search': this.noise({ dur: 0.2, freq: 2400, q: 0.6, gain: 0.035 * v, type: 'highpass', pan }); break;
      case 'hammer':
        for (let i = 0; i < 2; i++) {
          this.noise({ t: i * 0.17, dur: 0.06, freq: 1800, q: 3, gain: 0.22 * v, pan });
          this.tone({ t: i * 0.17, dur: 0.08, freq: 150, type: 'square', gain: 0.05 * v, lp: 600, pan });
        }
        break;
      case 'strike': this.noise({ dur: 0.13, freq: 1300, q: 0.5, gain: 0.08 * v, type: 'highpass', pan }); break;
      case 'hit':
        this.tone({ dur: 0.13, freq: 120, to: 55, type: 'triangle', gain: 0.25 * v, pan });
        this.noise({ dur: 0.09, freq: 420, gain: 0.15 * v, pan });
        break;
      case 'shatter':
      case 'break':
        this.noise({ dur: 0.4, freq: 3800, q: 0.5, gain: (source === 'break' ? 0.32 : 0.24) * v, type: 'highpass', pan });
        for (let i = 0; i < 4; i++) this.tone({ t: 0.02 + i * 0.045, dur: 0.12, freq: 2400 + r() * 2600, gain: 0.035 * v, pan });
        if (source === 'break') this.tone({ dur: 0.2, freq: 90, to: 45, type: 'triangle', gain: 0.3 * v, pan });
        break;
      case 'bang':
        this.noise({ dur: 0.28, freq: 320, type: 'lowpass', q: 0.5, gain: 0.6 * v, pan });
        this.noise({ dur: 0.05, freq: 3000, type: 'highpass', gain: 0.3 * v, pan });
        break;
      case 'gunshot':
        this.noise({ dur: 0.05, freq: 2500, type: 'highpass', gain: 0.5 * v, pan });
        this.noise({ dur: 0.32, freq: 600, type: 'lowpass', q: 0.6, gain: 0.7 * v, pan });
        this.tone({ dur: 0.18, freq: 140, to: 40, type: 'triangle', gain: 0.45 * v, pan });
        this.noise({ t: 0.07, dur: 0.6, freq: 380, type: 'lowpass', gain: 0.13 * v, pan }); // the echo off the houses
        break;
      case 'shotgun':
        this.noise({ dur: 0.07, freq: 1800, type: 'highpass', gain: 0.55 * v, pan });
        this.noise({ dur: 0.45, freq: 380, type: 'lowpass', q: 0.5, gain: 0.85 * v, pan });
        this.tone({ dur: 0.25, freq: 110, to: 35, type: 'triangle', gain: 0.55 * v, pan });
        this.noise({ t: 0.09, dur: 0.7, freq: 300, type: 'lowpass', gain: 0.16 * v, pan });
        break;
      case 'reload':
        this.noise({ dur: 0.04, freq: 3200, q: 2, gain: 0.12 * v, pan });
        this.noise({ t: 0.12, dur: 0.05, freq: 2200, q: 2, gain: 0.14 * v, pan });
        break;
      case 'dry': this.noise({ dur: 0.03, freq: 4000, q: 3, gain: 0.1 * v, pan }); break;
      case 'cardoor':
        this.noise({ dur: 0.05, freq: 700, q: 1.2, gain: 0.22 * v, pan });
        this.tone({ dur: 0.12, freq: 120, to: 70, type: 'triangle', gain: 0.18 * v, pan });
        break;
      case 'start': // the starter cranks, then it catches
        for (let i = 0; i < 4; i++) this.noise({ t: i * 0.09, dur: 0.07, freq: 380, q: 1.5, gain: 0.12 * v, pan });
        this.tone({ t: 0.36, dur: 0.5, freq: 60, to: 95, type: 'sawtooth', gain: 0.1 * v, lp: 500, pan });
        break;
      case 'horn': // the jeepney's two-note horn
        this.tone({ dur: 0.42, freq: 415, type: 'square', gain: 0.06 * v, lp: 1800, attack: 0.01, pan });
        this.tone({ dur: 0.42, freq: 523, type: 'square', gain: 0.05 * v, lp: 1800, attack: 0.01, pan });
        break;
      case 'crash':
        this.noise({ dur: 0.35, freq: 900, q: 0.6, gain: 0.5 * v, pan });
        this.noise({ dur: 0.6, freq: 3500, type: 'highpass', gain: 0.12 * v, pan }); // glass and loose bits
        this.tone({ dur: 0.25, freq: 85, to: 40, type: 'triangle', gain: 0.5 * v, pan });
        break;
      case 'carhit':
        this.tone({ dur: 0.16, freq: 110, to: 55, type: 'triangle', gain: 0.4 * v, pan });
        this.noise({ dur: 0.1, freq: 300, type: 'lowpass', gain: 0.3 * v, pan });
        break;
      case 'siren': // the town's siren, rising and falling
        for (let i = 0; i < 3; i++) {
          this.tone({ t: i * 1.6, dur: 0.8, freq: 380, to: 760, type: 'sawtooth', gain: 0.05, lp: 1600, attack: 0.2 });
          this.tone({ t: i * 1.6 + 0.8, dur: 0.8, freq: 760, to: 380, type: 'sawtooth', gain: 0.05, lp: 1600, attack: 0.05 });
        }
        break;
      case 'win':
        [523, 659, 784, 1046].forEach((f, i) => this.tone({ t: i * 0.16, dur: 0.9, freq: f, gain: 0.06, attack: 0.02 }));
        break;
      case 'click': this.noise({ dur: 0.025, freq: 3000, q: 4, gain: 0.12 }); break;
      case 'rotor': this.noise({ dur: 0.07, freq: 150, type: 'lowpass', gain: 0.35 }); break;
      case 'engine': break; // the running engine is a steady hum (engineHum), not a series of blips
      case 'bash':
        this.tone({ dur: 0.18, freq: 95, to: 50, type: 'triangle', gain: 0.35 * v, pan });
        this.noise({ dur: 0.12, freq: 260, type: 'lowpass', gain: 0.25 * v, pan });
        break;
      case 'groan':
      case 'growl':
      case 'snarl':
        this.voice(source, v, pan, tone);
        break;
      case 'shuffle': // a dragged foot
        this.noise({ dur: 0.18, freq: 420, q: 0.9, gain: 0.16 * v, attack: 0.03, pan });
        this.noise({ t: 0.06, dur: 0.1, freq: 1700, q: 1.2, gain: 0.03 * v, pan });
        break;
      case 'cough':
        this.noise({ dur: 0.12, freq: 950, q: 1.5, gain: 0.2 * v, pan });
        this.noise({ t: 0.2, dur: 0.15, freq: 820, q: 1.5, gain: 0.17 * v, pan });
        break;
      case 'hurt': this.tone({ dur: 0.25, freq: 300, to: 170, type: 'triangle', gain: 0.12 * v }); break;
      case 'throw': this.noise({ dur: 0.16, freq: 1500, q: 0.7, gain: 0.05 }); break;
      case 'pickup':
        this.tone({ dur: 0.08, freq: 660, gain: 0.05 });
        this.tone({ t: 0.07, dur: 0.12, freq: 880, gain: 0.05 });
        break;
      case 'dusk':
        this.tone({ dur: 1.8, freq: 392, gain: 0.06, attack: 0.02 });
        this.tone({ t: 0.5, dur: 1.8, freq: 330, gain: 0.05, attack: 0.02 });
        break;
      case 'night':
        this.tone({ dur: 3, freq: 55, to: 48, type: 'sawtooth', gain: 0.08, lp: 200, attack: 0.6 });
        break;
      default:
        break;
    }
  },

  // The engine of the vehicle you drive: two detuned saws through a low-pass, pitched by speed.
  engineHum(game) {
    if (!this.ctx) return;
    const v = game.state === 'play' && game.player && game.player.vehicle;
    const on = !!v && v.running && !this.muted;
    if (!this.eng) {
      if (!on) return;
      const c = this.ctx;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 400;
      const g = c.createGain();
      g.gain.value = 0;
      const a = c.createOscillator();
      const b = c.createOscillator();
      a.type = 'sawtooth';
      b.type = 'sawtooth';
      a.connect(lp);
      b.connect(lp);
      lp.connect(g);
      g.connect(this.out);
      a.start();
      b.start();
      this.eng = { a, b, lp, g };
    }
    const now = this.ctx.currentTime;
    const e = this.eng;
    if (!on) {
      e.g.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const def = VEHICLE_TYPES[v.kind];
    const k = Math.min(1, Math.abs(v.speed) / def.maxSpeed);
    const base = v.kind === 'tricycle' ? 70 : v.kind === 'jeepney' ? 38 : 48; // a two-stroke buzz, a diesel, a petrol car
    const f = base * (1 + k * 1.6) + (Input.down('w') || Input.down('arrowup') ? 6 : 0);
    e.a.frequency.setTargetAtTime(f, now, 0.08);
    e.b.frequency.setTargetAtTime(f * 1.012 + 1.5, now, 0.08);
    e.lp.frequency.setTargetAtTime(300 + k * 900, now, 0.1);
    e.g.gain.setTargetAtTime(0.05 + k * 0.05, now, 0.08);
  },

  // Crickets after dark.
  ambience(game, dt) {
    if (!this.ctx || this.muted || game.state !== 'play') return;
    const dark = 1 - game.daylight();
    if (dark < 0.2) return;
    this.cricketT -= dt;
    if (this.cricketT > 0) return;
    this.cricketT = 0.25 + Math.random() * 0.6;
    const pan = (Math.random() - 0.5) * 1.4;
    for (let i = 0; i < 3; i++) {
      this.tone({ t: i * 0.05, dur: 0.035, freq: 4300 + Math.random() * 300, gain: 0.006 * dark, pan });
    }
  },
};
