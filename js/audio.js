// Procedural sound effects and background music using the Web Audio API (no audio files).
export class Audio {
  constructor() {
    this.ctx = null;
    this.sfxOn = true;
    this.musicOn = true;
    this.musicTimer = null;
    this.nextNote = 0;
    this.step = 0;
  }

  /** Must be called from a user gesture (required by iOS). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = 0.16; this.musicBus.connect(this.master);
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (this.musicOn) this.startMusic();
  }

  setSfx(on) { this.sfxOn = on; }
  setMusic(on) { this.musicOn = on; if (on) this.startMusic(); else this.stopMusic(); }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  tone(freq, dur, { type = 'sine', vol = 0.3, at = 0, slide = 0, attack = 0.005, bus = null } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || this.sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  noiseBurst(dur, { vol = 0.3, freq = 1200, q = 1, at = 0, type = 'bandpass', sweep = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfxBus);
    s.start(t); s.stop(t + dur + 0.05);
  }

  play(name, arg = 0) {
    if (!this.ctx || !this.sfxOn) return;
    switch (name) {
      case 'pop': this.tone(520, 0.12, { type: 'triangle', vol: 0.3, slide: 1.8 }); break;
      case 'buy': this.tone(660, 0.08, { type: 'square', vol: 0.12 }); this.tone(990, 0.14, { type: 'triangle', vol: 0.25, at: 0.06 }); break;
      case 'pick': this.tone(400, 0.07, { type: 'triangle', vol: 0.18, slide: 1.4 }); break;
      case 'drop': this.tone(300, 0.08, { type: 'triangle', vol: 0.18, slide: 0.7 }); break;
      case 'merge': {
        const base = 440 * Math.pow(2, Math.min(arg, 24) / 24);
        [0, 4, 7, 12].forEach((n, i) => this.tone(base * Math.pow(2, n / 12), 0.18, { type: 'triangle', vol: 0.22, at: i * 0.05 }));
        this.noiseBurst(0.25, { vol: 0.15, freq: 3000, sweep: 0.3 });
        break;
      }
      case 'coin': this.tone(1320, 0.05, { type: 'square', vol: 0.06 }); this.tone(1760, 0.12, { type: 'square', vol: 0.06, at: 0.05 }); break;
      case 'tap': this.tone(880 + Math.random() * 200, 0.06, { type: 'sine', vol: 0.15 }); this.noiseBurst(0.08, { vol: 0.08, freq: 2000 }); break;
      case 'error': this.tone(180, 0.18, { type: 'sawtooth', vol: 0.12, slide: 0.8 }); break;
      case 'upgrade': [0, 7, 12, 16].forEach((n, i) => this.tone(660 * Math.pow(2, n / 12), 0.16, { type: 'sine', vol: 0.2, at: i * 0.06 })); break;
      case 'cast': this.noiseBurst(0.35, { vol: 0.2, freq: 800, sweep: 4, q: 0.7 }); this.tone(900, 0.3, { type: 'sine', vol: 0.06, slide: 0.5 }); break;
      case 'splash': this.noiseBurst(0.3, { vol: 0.35, freq: 900, sweep: 0.4, q: 0.8 }); this.tone(240, 0.15, { type: 'sine', vol: 0.15, slide: 0.6 }); break;
      case 'bite': this.tone(300, 0.1, { type: 'sine', vol: 0.3, slide: 0.5 }); this.tone(300, 0.1, { type: 'sine', vol: 0.3, slide: 0.5, at: 0.15 }); this.noiseBurst(0.15, { vol: 0.2, freq: 700, at: 0.02 }); break;
      case 'reel': this.noiseBurst(0.03, { vol: 0.12, freq: 4000, q: 5 }); break;
      case 'surge': this.tone(150, 0.15, { type: 'sawtooth', vol: 0.08, slide: 1.4 }); break;
      case 'catch': [0, 4, 7, 12, 16].forEach((n, i) => this.tone(523 * Math.pow(2, n / 12), 0.22, { type: 'triangle', vol: 0.22, at: i * 0.07 })); this.noiseBurst(0.4, { vol: 0.2, freq: 1000, sweep: 0.3 }); break;
      case 'fail': this.tone(330, 0.2, { type: 'triangle', vol: 0.2, slide: 0.6 }); this.tone(220, 0.3, { type: 'triangle', vol: 0.2, at: 0.15, slide: 0.6 }); break;
      case 'snap': this.noiseBurst(0.12, { vol: 0.35, freq: 5000, q: 2 }); this.tone(1200, 0.2, { type: 'square', vol: 0.06, slide: 0.3 }); break;
      case 'levelup': [0, 4, 7, 12, 7, 12, 16, 19].forEach((n, i) => this.tone(523 * Math.pow(2, n / 12), 0.2, { type: 'square', vol: 0.08, at: i * 0.08 })); break;
      case 'discover': [0, 7, 12, 16, 19, 24].forEach((n, i) => this.tone(392 * Math.pow(2, n / 12), 0.35, { type: 'triangle', vol: 0.2, at: i * 0.09 })); this.noiseBurst(0.8, { vol: 0.12, freq: 6000, q: 0.5, at: 0.3, sweep: 0.5 }); break;
      case 'click': this.tone(700, 0.04, { type: 'triangle', vol: 0.15 }); break;
      case 'whoosh': this.noiseBurst(0.25, { vol: 0.15, freq: 500, sweep: 6, q: 0.8 }); break;
      default: break;
    }
  }

  // ---- Background music: gentle generative island loop ----
  startMusic() {
    if (!this.ctx || this.musicTimer || !this.musicOn) return;
    this.nextNote = this.ctx.currentTime + 0.1;
    this.musicTimer = setInterval(() => this.schedule(), 100);
  }

  stopMusic() {
    clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  schedule() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const beat = 0.27;
    const chords = [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]]; // I vi IV V in C
    const scale = [0, 2, 4, 7, 9, 12, 14, 16];
    while (this.nextNote < this.ctx.currentTime + 0.4) {
      const t = this.nextNote - this.ctx.currentTime;
      const bar = Math.floor(this.step / 8) % 4;
      const pos = this.step % 8;
      const chord = chords[bar];
      const root = 261.63;
      if (pos === 0) this.tone(root / 2 * Math.pow(2, chord[0] / 12), beat * 3.5, { type: 'sine', vol: 0.5, at: t, bus: this.musicBus, attack: 0.02 });
      if (pos === 4) this.tone(root / 2 * Math.pow(2, chord[2] / 12), beat * 3, { type: 'sine', vol: 0.35, at: t, bus: this.musicBus, attack: 0.02 });
      if (pos % 2 === 0) chord.forEach((n) => this.tone(root * Math.pow(2, n / 12), beat * 0.9, { type: 'triangle', vol: 0.08, at: t, bus: this.musicBus, attack: 0.01 }));
      // pseudo-random but repeating melody
      const h = Math.sin((this.step % 64) * 12.9898) * 43758.5453;
      const r = h - Math.floor(h);
      if (r > 0.45) {
        const n = scale[Math.floor(r * 100) % scale.length];
        this.tone(root * 2 * Math.pow(2, n / 12), beat * (r > 0.8 ? 1.8 : 0.9), { type: 'sine', vol: 0.22, at: t, bus: this.musicBus, attack: 0.01 });
      }
      this.nextNote += beat;
      this.step++;
    }
  }
}
