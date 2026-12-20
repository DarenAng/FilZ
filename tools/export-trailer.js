'use strict';
// Saves the start-screen trailer as an MP4 video: 1920 x 1080, 30 frames a second, with sound.
// It plays the trailer one frame at a time (no matter how fast the computer is), draws the words
// on each frame the way the start screen shows them, then encodes the picture (H.264) and the sound
// (AAC) with the browser's own encoders and packs both into an .mp4 file.
// Open tools/export-trailer.html through the game's local server (node serve.js) and press the button.

const FilmExport = {
  W: 1920,
  H: 1080,
  FPS: 30,
  RATE: 48000,
  last: null, // the last video made: { blob, seconds, frames, codec }

  // Make the video. onProgress(fraction, words) is told how far along it is. Gives back a Blob.
  async run(onProgress = () => {}, onFrame = null) {
    if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
      throw new Error('This browser cannot encode video. Use Chrome, Edge or Brave.');
    }
    const { W, H, FPS } = this;
    onProgress(0, 'Building the town...');
    await this.yieldTask();

    // The game, drawn at a fixed size, with the trailer filling the whole frame.
    const game = new Game();
    const view = document.createElement('canvas');
    const R = new Renderer(view, game);
    game.renderer = R;
    R.resize = function fixedSize() {
      this.dpr = 1;
      this.cssW = W;
      this.cssH = H;
      for (const c of [this.canvas, this.fog, this.roofCanvas]) {
        c.width = W;
        c.height = H;
      }
      this.baseZoom = clamp(Math.min(W / (26 * TILE), H / (16 * TILE)), 0.45, 1.7);
    };
    R.resize();
    R.snapCamera();
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d');

    // The picture encoder. Constrained baseline H.264 first: it plays everywhere (phones included).
    const codec = await this.pickCodec();
    const video = [];
    let videoDesc = null;
    let failure = null;
    const venc = new VideoEncoder({
      output: (chunk, meta) => {
        if (!videoDesc && meta && meta.decoderConfig && meta.decoderConfig.description) videoDesc = this.bytes(meta.decoderConfig.description);
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        video.push({ data, key: chunk.type === 'key', ts: chunk.timestamp });
      },
      error: e => { failure = e; },
    });
    venc.configure({ codec, width: W, height: H, bitrate: 12e6, framerate: FPS, avc: { format: 'avc' }, latencyMode: 'quality' });

    // Play it through once, frame by frame, noting every sound as it happens.
    const T = Trailer;
    const events = []; // { t, source, vol, pan, tone }
    const frames = []; // { dark, car }
    const cuts = []; // { t, title }
    const keep = { play: Sound.play, ctx: Sound.ctx, muted: Sound.muted, quiet: Sound.quiet };
    let now = 0;
    const total = T.shots.reduce((a, s) => a + s.len, 0);
    const fake = Object.create(game); // the game as Sound.shuffles expects it while you play
    fake.state = 'play';
    let thump = 0;
    try {
      Sound.play = (source, vol = 1, pan = 0, tone) => { events.push({ t: now, source, vol, pan, tone }); };
      T.stop();
      T.film = true;
      T.begin(game);
      let shot = T.shot;
      cuts.push({ t: 0, title: !!T.shots[shot].title });
      for (let i = 0; ; i++) {
        now = i / FPS;
        if (i > 0) {
          T.tick(1 / FPS);
          if (T.shot !== shot) {
            if (T.shot < shot) break; // round to the start again: the film is over
            shot = T.shot;
            cuts.push({ t: now, title: !!T.shots[shot].title });
          }
        }
        const s = T.shots[T.shot];
        // Sounds the trailer does not make itself: feet shuffling close by, the helicopter.
        Sound.ctx = keep.ctx || {};
        Sound.muted = false;
        Sound.quiet = false;
        if (!s.title) Sound.shuffles(fake, 1 / FPS);
        Sound.ctx = keep.ctx;
        if (s.setup === 'camp' && game.camp && game.camp.heli) {
          thump -= 1 / FPS;
          if (thump <= 0) {
            thump = 0.13;
            const hp = game.heliPos();
            const p = game.player;
            events.push({ t: now, source: 'rotor', vol: clamp(1.1 - Math.hypot(hp.x - p.x, hp.y - p.y) / 160, 0.15, 1), pan: 0 });
          }
        }
        const v = game.player.vehicle;
        frames.push({
          dark: s.title ? 0 : 1 - game.daylight(),
          car: v ? { kind: v.kind, speed: v.speed, running: v.running } : null,
        });
        R.updateCamera(1 / FPS);
        R.draw(now);
        this.compose(ctx, R, T);
        if (onFrame && i % 6 === 0) onFrame(out);
        const frame = new VideoFrame(out, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
        venc.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
        frame.close();
        if (failure) throw failure;
        while (venc.encodeQueueSize > 6) await new Promise(r => venc.addEventListener('dequeue', r, { once: true }));
        if (i % 10 === 0) {
          onProgress(0.85 * Math.min(1, now / total), `Filming: ${now.toFixed(1)} of about ${Math.round(total)} s`);
          await this.yieldTask();
        }
      }
    } finally {
      Object.assign(Sound, keep);
      T.stop();
      T.film = false;
    }
    await venc.flush();
    venc.close();
    if (failure) throw failure;
    if (!videoDesc) throw new Error('The video encoder gave no stream description.');
    for (let i = 1; i < video.length; i++) {
      if (video[i].ts <= video[i - 1].ts) throw new Error('The encoder reordered frames; this exporter cannot pack that.');
    }

    // The sound: every noise at its moment, the engine and crickets, a low drone and hits at the cuts.
    const seconds = frames.length / FPS;
    onProgress(0.88, 'Mixing the sound...');
    await this.yieldTask();
    const mix = await this.sound(seconds, events, frames, cuts);
    onProgress(0.93, 'Encoding the sound...');
    const audio = await this.encodeAudio(mix);

    onProgress(0.97, 'Packing the MP4...');
    await this.yieldTask();
    const blob = this.mux({ video, videoDesc, audio: audio.chunks, audioDesc: audio.desc, frames: frames.length });
    this.last = { blob, seconds, frames: frames.length, codec, sounds: events.length };
    onProgress(1, 'Done.');
    return blob;
  },

  async pickCodec() {
    for (const codec of ['avc1.42E028', 'avc1.4D4028', 'avc1.640028']) {
      try {
        const r = await VideoEncoder.isConfigSupported({ codec, width: this.W, height: this.H, bitrate: 12e6, framerate: this.FPS, avc: { format: 'avc' } });
        if (r.supported) return codec;
      } catch { /* try the next */ }
    }
    throw new Error('This browser has no H.264 encoder for 1920 x 1080.');
  },

  // One frame of the film: the game, the black bars, the words, the fades.
  compose(ctx, R, T) {
    const { W, H } = this;
    const s = T.shots[T.shot];
    const t = T.t;
    const ease = x => x * x * (3 - 2 * x);
    const k = (a, b) => ease(clamp((t - a) / (b - a), 0, 1));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(R.canvas, 0, 0);
    // In and out of black between scenes (the words sit above it).
    const fade = s.title ? 1 : Math.max(clamp(1 - t / 0.6, 0, 1), clamp(1 - (s.len - t) / 0.6, 0, 1));
    if (fade > 0) {
      ctx.fillStyle = `rgba(5, 6, 7, ${fade})`;
      ctx.fillRect(0, 0, W, H);
    }
    // Black bars, and the map credit in the lower one.
    const bar = Math.round(H * 0.08);
    ctx.fillStyle = '#050607';
    ctx.fillRect(0, 0, W, bar);
    ctx.fillRect(0, H - bar, W, bar);
    ctx.font = '16px "Segoe UI", system-ui, Arial, sans-serif';
    ctx.fillStyle = 'rgba(236, 230, 216, 0.55)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Map data \u00a9 OpenStreetMap contributors', W - 16, H - 12);

    ctx.save();
    if (s.title) {
      // The name, coming up out of the dark, and gone again at the very end.
      const a = k(0, 1.2) * (1 - k(s.len - 0.9, s.len));
      const z = 0.96 + 0.04 * k(0, 1.2);
      const name = (T.el && T.el.querySelector('.tr-title b').textContent) || 'FilZ';
      const tag = (T.el && T.el.querySelector('.tr-title span').textContent) || 'Get out alive.';
      ctx.globalAlpha = a;
      ctx.translate(W / 2, H / 2);
      ctx.scale(z, z);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ece6d8';
      ctx.font = '900 190px "Segoe UI", system-ui, Arial, sans-serif';
      ctx.letterSpacing = '4px';
      ctx.fillText(name, 0, 30);
      ctx.fillStyle = '#f0c46a';
      ctx.font = '600 24px "Cascadia Mono", Consolas, "Courier New", monospace';
      ctx.letterSpacing = '8px';
      ctx.fillText(tag.toUpperCase(), 0, 100);
    } else {
      // The words: in half a second after the cut, out with the picture.
      const a = k(0.5, 1.2) * (1 - k(s.len - 0.7, s.len));
      if (a > 0) {
        const rise = (1 - k(0.5, 1.2)) * 18;
        const x = Math.round(W * 0.06);
        let y = H - bar - 52 + rise;
        ctx.globalAlpha = a;
        ctx.textAlign = 'left';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
        if (s.sub) {
          ctx.font = '30px "Segoe UI", system-ui, Arial, sans-serif';
          ctx.fillStyle = 'rgba(236, 230, 216, 0.92)';
          ctx.shadowBlur = 14;
          ctx.fillText(s.sub, x, y);
          y -= 58;
        }
        ctx.font = '900 76px "Segoe UI", system-ui, Arial, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.shadowBlur = 30;
        ctx.shadowOffsetY = 3;
        ctx.fillText(s.line || '', x, y);
        y -= 82;
        ctx.font = '600 22px "Cascadia Mono", Consolas, "Courier New", monospace';
        ctx.letterSpacing = '4px';
        ctx.fillStyle = '#f0c46a';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 1;
        ctx.fillText((s.kicker || '').toUpperCase(), x, y);
      }
    }
    ctx.restore();
    ctx.letterSpacing = '0px';
  },

  // The sound track, made offline: the game's own sounds played at the moments they happened.
  async sound(seconds, events, frames, cuts) {
    const RATE = this.RATE;
    const oc = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
    let at = 0;
    // The game's sound code asks its context for "now": here, now is whenever the sound belongs.
    const ctx = new Proxy(oc, {
      get(target, prop) {
        if (prop === 'currentTime') return at;
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const out = oc.createGain();
    out.gain.value = 0.7;
    out.connect(oc.destination);
    const buf = oc.createBuffer(1, RATE, RATE);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const keep = {
      ctx: Sound.ctx, out: Sound.out, buf: Sound.buf, muted: Sound.muted, quiet: Sound.quiet,
      eng: Sound.eng, voiceEnds: Sound.voiceEnds, cricketT: Sound.cricketT,
    };
    try {
      Object.assign(Sound, { ctx, out, buf, muted: false, quiet: false, eng: null, voiceEnds: [], cricketT: 0 });
      for (const e of events) {
        at = e.t;
        Sound.play(e.source, e.vol, e.pan, e.tone);
      }
      const fakeGame = { state: 'play', player: { vehicle: null }, daylight: () => 1 };
      for (let i = 0; i < frames.length; i++) {
        at = i / this.FPS;
        const f = frames[i];
        fakeGame.player.vehicle = f.car;
        fakeGame.daylight = () => 1 - f.dark;
        Sound.engineHum(fakeGame);
        Sound.ambience(fakeGame, 1 / this.FPS);
      }
      at = seconds;
      fakeGame.player.vehicle = null;
      Sound.engineHum(fakeGame);
    } finally {
      Object.assign(Sound, keep);
    }
    this.score(oc, out, cuts, seconds);
    const mix = await oc.startRendering();
    // As loud as it can be without clipping, a quick fade in, and a slow fade out at the end.
    const L = mix.getChannelData(0);
    const Rt = mix.getChannelData(1);
    let peak = 1e-6;
    for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(Rt[i]));
    const gain = Math.min(4, 0.89 / peak);
    const fadeIn = Math.round(0.05 * RATE);
    const fadeOut = Math.round(1.5 * RATE);
    for (let i = 0; i < L.length; i++) {
      let g = gain;
      if (i < fadeIn) g *= i / fadeIn;
      if (i > L.length - fadeOut) g *= (L.length - i) / fadeOut;
      L[i] *= g;
      Rt[i] *= g;
    }
    return mix;
  },

  // Under it all: a low drone, and a deep hit at each cut (a bigger one for the title).
  score(oc, out, cuts, seconds) {
    const lp = oc.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 170;
    lp.Q.value = 0.8;
    const g = oc.createGain();
    g.gain.setValueAtTime(0.0001, 0);
    g.gain.exponentialRampToValueAtTime(0.06, 4);
    g.gain.setValueAtTime(0.06, Math.max(4, seconds - 3));
    g.gain.linearRampToValueAtTime(0, seconds);
    lp.connect(g);
    g.connect(out);
    for (const [f, type, amp] of [[55, 'sawtooth', 0.5], [55.35, 'sawtooth', 0.5], [82.4, 'sine', 0.4]]) {
      const o = oc.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const a = oc.createGain();
      a.gain.value = amp;
      o.connect(a);
      a.connect(lp);
      o.start(0);
      o.stop(seconds);
    }
    for (const c of cuts) {
      if (c.t === 0) continue;
      const k = c.title ? 1 : 0.55;
      const o = oc.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(64, c.t);
      o.frequency.exponentialRampToValueAtTime(30, c.t + 1.6);
      const og = oc.createGain();
      og.gain.setValueAtTime(0.0001, c.t);
      og.gain.exponentialRampToValueAtTime(0.55 * k, c.t + 0.02);
      og.gain.exponentialRampToValueAtTime(0.0001, c.t + (c.title ? 2.6 : 1.6));
      o.connect(og);
      og.connect(out);
      o.start(c.t);
      o.stop(c.t + 2.8);
      const n = oc.createBufferSource();
      const nb = oc.createBuffer(1, Math.round(0.6 * this.RATE), this.RATE);
      const nd = nb.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      n.buffer = nb;
      const nf = oc.createBiquadFilter();
      nf.type = 'lowpass';
      nf.frequency.value = 240;
      const ng = oc.createGain();
      ng.gain.setValueAtTime(0.0001, c.t);
      ng.gain.exponentialRampToValueAtTime(0.4 * k, c.t + 0.01);
      ng.gain.exponentialRampToValueAtTime(0.0001, c.t + 0.55);
      n.connect(nf);
      nf.connect(ng);
      ng.connect(out);
      n.start(c.t);
    }
  },

  async encodeAudio(mix) {
    const RATE = this.RATE;
    const chunks = [];
    let desc = null;
    let failure = null;
    const enc = new AudioEncoder({
      output: (chunk, meta) => {
        if (!desc && meta && meta.decoderConfig && meta.decoderConfig.description) desc = this.bytes(meta.decoderConfig.description);
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        chunks.push({ data, ts: chunk.timestamp });
      },
      error: e => { failure = e; },
    });
    enc.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: 192000 });
    const L = mix.getChannelData(0);
    const Rt = mix.getChannelData(1);
    const step = 4800;
    for (let i = 0; i < L.length; i += step) {
      const m = Math.min(step, L.length - i);
      const data = new Float32Array(m * 2);
      data.set(L.subarray(i, i + m), 0);
      data.set(Rt.subarray(i, i + m), m);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round((i * 1e6) / RATE), data });
      enc.encode(ad);
      ad.close();
    }
    await enc.flush();
    enc.close();
    if (failure) throw failure;
    // AAC-LC, 48 kHz, two channels, if the encoder did not say.
    return { chunks, desc: desc || new Uint8Array([0x11, 0x90]) };
  },

  // ---------------------------------------------------------------- the .mp4 file itself

  // Picture and sound samples, interleaved in time, after a header (moov) that says where each one is.
  mux({ video, videoDesc, audio, audioDesc, frames }) {
    const { W, H, FPS, RATE } = this;
    const VS = 90000; // picture time units a second
    const vDelta = VS / FPS;
    const vDur = video.length * vDelta;
    const aDur = audio.length * 1024;
    const movieMs = Math.round(Math.max((video.length / FPS) * 1000, (aDur / RATE) * 1000));
    const order = [];
    video.forEach((s, i) => order.push({ track: 0, i, t: s.ts, data: s.data }));
    audio.forEach((s, i) => order.push({ track: 1, i, t: s.ts, data: s.data }));
    order.sort((a, b) => a.t - b.t || a.track - b.track);
    const vOff = new Array(video.length).fill(0);
    const aOff = new Array(audio.length).fill(0);
    const ftyp = this.box('ftyp', this.str('isom'), this.u32(0x200), this.str('isom'), this.str('iso2'), this.str('avc1'), this.str('mp41'));
    const moov = () => this.box('moov',
      this.full('mvhd', 0, 0, this.u32(0), this.u32(0), this.u32(1000), this.u32(movieMs), this.u32(0x00010000), this.u16(0x0100), this.u16(0),
        this.u32(0), this.u32(0), this.matrix(), new Array(24).fill(0), this.u32(3)),
      this.trak({
        id: 1, kind: 'vide', name: 'FilZ video', scale: VS, dur: vDur, ms: Math.round((video.length / FPS) * 1000), w: W, h: H,
        entry: this.box('avc1', new Array(6).fill(0), this.u16(1), this.u16(0), this.u16(0), new Array(12).fill(0),
          this.u16(W), this.u16(H), this.u32(0x00480000), this.u32(0x00480000), this.u32(0), this.u16(1),
          this.name32('FilZ'), this.u16(0x18), this.u16(0xffff), this.box('avcC', Array.from(videoDesc))),
        delta: vDelta, sizes: video.map(s => s.data.length), offsets: vOff,
        sync: video.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean),
      }),
      this.trak({
        id: 2, kind: 'soun', name: 'FilZ sound', scale: RATE, dur: aDur, ms: Math.round((aDur / RATE) * 1000),
        entry: this.box('mp4a', new Array(6).fill(0), this.u16(1), this.u32(0), this.u32(0), this.u16(2), this.u16(16), this.u16(0), this.u16(0),
          this.u32(RATE * 65536), this.esds(audioDesc)),
        delta: 1024, sizes: audio.map(s => s.data.length), offsets: aOff, sync: null,
      }));
    const head = moov().length;
    let pos = ftyp.length + head + 8;
    for (const s of order) {
      (s.track === 0 ? vOff : aOff)[s.i] = pos;
      pos += s.data.length;
    }
    const moovBytes = moov();
    if (moovBytes.length !== head) throw new Error('MP4 header size changed.');
    const mdatSize = pos - ftyp.length - head;
    const parts = [new Uint8Array(ftyp), new Uint8Array(moovBytes), new Uint8Array([...this.u32(mdatSize), ...this.str('mdat')])];
    for (const s of order) parts.push(s.data);
    return new Blob(parts, { type: 'video/mp4' });
  },

  trak({ id, kind, name, scale, dur, ms, w = 0, h = 0, entry, delta, sizes, offsets, sync }) {
    const video = kind === 'vide';
    const n = sizes.length;
    const table = (type, count, perEntry) => this.full(type, 0, 0, this.u32(count), perEntry);
    return this.box('trak',
      this.full('tkhd', 0, 3, this.u32(0), this.u32(0), this.u32(id), this.u32(0), this.u32(ms), this.u32(0), this.u32(0),
        this.u16(0), this.u16(0), this.u16(video ? 0 : 0x0100), this.u16(0), this.matrix(), this.u32(w * 65536), this.u32(h * 65536)),
      this.box('mdia',
        this.full('mdhd', 0, 0, this.u32(0), this.u32(0), this.u32(scale), this.u32(dur), this.u16(0x55c4), this.u16(0)),
        this.full('hdlr', 0, 0, this.u32(0), this.str(kind), this.u32(0), this.u32(0), this.u32(0), this.str(name), [0]),
        this.box('minf',
          video ? this.full('vmhd', 0, 1, this.u16(0), this.u16(0), this.u16(0), this.u16(0)) : this.full('smhd', 0, 0, this.u16(0), this.u16(0)),
          this.box('dinf', this.full('dref', 0, 0, this.u32(1), this.full('url ', 0, 1))),
          this.box('stbl',
            this.full('stsd', 0, 0, this.u32(1), entry),
            table('stts', 1, [...this.u32(n), ...this.u32(delta)]),
            sync ? table('stss', sync.length, sync.flatMap(k => this.u32(k))) : [],
            table('stsc', 1, [...this.u32(1), ...this.u32(1), ...this.u32(1)]),
            this.full('stsz', 0, 0, this.u32(0), this.u32(n), sizes.flatMap(s => this.u32(s))),
            table('stco', n, offsets.flatMap(o => this.u32(o)))))));
  },

  // How to read the AAC: an MPEG-4 elementary stream descriptor around the encoder's config.
  esds(asc) {
    const desc = (tag, body) => [tag, ...this.len(body.length), ...body];
    const dsi = desc(0x05, Array.from(asc));
    const dcd = desc(0x04, [0x40, 0x15, 0, 0, 0, ...this.u32(192000), ...this.u32(192000), ...dsi]);
    const es = desc(0x03, [...this.u16(2), 0, ...dcd, ...desc(0x06, [0x02])]);
    return this.full('esds', 0, 0, es);
  },

  len(n) { return n < 128 ? [n] : [0x80 | (n >> 21), 0x80 | ((n >> 14) & 127), 0x80 | ((n >> 7) & 127), n & 127]; },
  box(type, ...parts) {
    const body = [];
    for (const p of parts) for (let i = 0; i < p.length; i++) body.push(p[i]);
    return [...this.u32(body.length + 8), ...this.str(type), ...body];
  },
  full(type, version, flags, ...parts) { return this.box(type, [version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...parts); },
  u16(v) { return [(v >>> 8) & 255, v & 255]; },
  u32(v) { return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; },
  str(s) { return Array.from(s, c => c.charCodeAt(0) & 255); },
  name32(s) { const a = new Array(32).fill(0); a[0] = s.length; for (let i = 0; i < s.length; i++) a[i + 1] = s.charCodeAt(i); return a; },
  matrix() { return [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].flatMap(v => this.u32(v)); },
  bytes(d) {
    if (d instanceof ArrayBuffer) return new Uint8Array(d.slice(0));
    return new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice();
  },

  // Let the page breathe (and the encoders hand back their work) without waiting on a timer.
  yieldTask() {
    return new Promise(r => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => r();
      ch.port2.postMessage(0);
    });
  },
};

// The page: a button, a peek at the frames as they are made, and the file at the end.
(function page() {
  const go = document.getElementById('go');
  if (!go) return;
  const status = document.getElementById('status');
  const fill = document.getElementById('fill');
  const save = document.getElementById('save');
  const peek = document.getElementById('peek').getContext('2d');
  if (typeof VideoEncoder === 'undefined') {
    status.textContent = 'This browser cannot encode video. Open this page in Chrome, Edge or Brave.';
    go.disabled = true;
    return;
  }
  go.addEventListener('click', async () => {
    go.disabled = true;
    save.hidden = true;
    const started = performance.now();
    try {
      const blob = await FilmExport.run(
        (k, words) => {
          fill.style.width = (k * 100).toFixed(1) + '%';
          status.textContent = words;
        },
        frame => peek.drawImage(frame, 0, 0, peek.canvas.width, peek.canvas.height),
      );
      if (save.href) URL.revokeObjectURL(save.href);
      save.href = URL.createObjectURL(blob);
      save.hidden = false;
      save.click();
      const L = FilmExport.last;
      status.textContent = `Done: ${L.seconds.toFixed(1)} s, ${(blob.size / 1e6).toFixed(1)} MB, made in ${((performance.now() - started) / 1000).toFixed(0)} s.`;
    } catch (e) {
      status.textContent = 'It did not work: ' + (e && e.message ? e.message : e);
    }
    go.disabled = false;
  });
})();
