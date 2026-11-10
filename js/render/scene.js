// Canvas scene: racetrack, swimming fish, merge board, fishing pond, effects and touch input.
import { computeLayout, slotRect, slotAt } from './layout.js';
import { Effects, drawStar } from './effects.js';
import { paintGround, makeCausticTile, stone, stoneRim, reeds, lilyPad, dock, tackle, drawRod, rodHolder, mix, rng } from './nature.js';
import { getFishSprite } from './fishArt.js';
import { ENV_MAP } from '../data/environments.js';
import { fishByLevel, RARITIES, MAX_LEVEL } from '../data/fish.js';
import { fishIncome, levelSpeed } from '../systems/economy.js';
import { PHASE } from '../systems/fishing.js';

const TAU = Math.PI * 2;
const FRAMES = 12;
const BASE_LAP = 9; // seconds per lap at speed 1
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (k) => 1 - Math.pow(1 - k, 3);

export function makeCoinIcon(size = 32) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = size / 2;
  const grad = g.createRadialGradient(r * 0.7, r * 0.6, r * 0.1, r, r, r);
  grad.addColorStop(0, '#fff6a8'); grad.addColorStop(0.5, '#ffd23f'); grad.addColorStop(1, '#e09a10');
  g.fillStyle = grad;
  g.beginPath(); g.arc(r, r, r - 1.5, 0, TAU); g.fill();
  g.lineWidth = size * 0.07; g.strokeStyle = '#a8650a'; g.stroke();
  g.beginPath(); g.arc(r, r, r * 0.62, 0, TAU); g.strokeStyle = 'rgba(168,101,10,0.6)'; g.lineWidth = size * 0.05; g.stroke();
  g.fillStyle = '#b8730d'; g.font = `900 ${size * 0.5}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('$', r, r + size * 0.03);
  return c;
}

export class Scene {
  constructor(canvas, game, audio, hooks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.game = game;
    this.audio = audio;
    this.hooks = hooks;
    this.fx = new Effects();
    this.coinImg = makeCoinIcon(48);
    this.swimmers = new Map();
    this.born = new Map(); // fish id -> time it appeared (for pop animation)
    this.hidden = new Map(); // fish id -> time until which it's hidden (merge/catch animation)
    this.anims = []; // merge ghosts, catch flights
    this.time = 0;
    this.drag = null;
    this.pointer = null;
    this.lily = [];
    this.pondFish = [];
    this.fishVis = { bobber: null, from: null, line: 0 };
    this.bgKey = '';
    this.dpr = 1;
    this.bindInput();
    this.bindGame();
  }

  // ---------- setup ----------
  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = Math.max(200, Math.floor(rect.width));
    this.H = Math.max(240, Math.floor(rect.height));
    this.canvas.width = Math.floor(this.W * this.dpr);
    this.canvas.height = Math.floor(this.H * this.dpr);
    this.canvas.style.width = `${this.W}px`;
    this.canvas.style.height = `${this.H}px`;
    this.relayout();
  }

  relayout() {
    this.layout = computeLayout(this.W, this.H, this.game.slots);
    this.layoutSlots = this.game.slots;
    const p = this.layout.pond;
    this.pondGeo = {
      cx: p.x + p.w * 0.6, cy: p.y + p.h * 0.54, rx: p.w * 0.39, ry: p.h * 0.4,
      fisher: { x: p.x + p.w * 0.115, y: p.y + p.h * 0.6, s: Math.min(p.h / 100, p.w / 260) * 1.0 },
    };
    const g = this.pondGeo;
    g.tip = { x: g.fisher.x + 46 * g.fisher.s, y: g.fisher.y - 62 * g.fisher.s };
    this.lily = [0.25, 0.7, 0.85].map((a, i) => ({ x: g.cx + Math.cos(a * TAU + 1) * g.rx * 0.75, y: g.cy + Math.sin(a * TAU + 1) * g.ry * 0.65, r: 6 + i * 2, rot: a * 5 }));
    this.pondFish = [0, 1, 2].map((i) => ({ a: i * 2.1, sp: 0.25 + i * 0.07, r: 0.45 + i * 0.15 }));
    this.bgKey = '';
    if (this.hooks.onLayout) this.hooks.onLayout(this.layout);
  }

  bgSignature() {
    const s = this.game.state;
    return [this.W, this.H, this.dpr, s.env, this.game.slots, s.upgrades.aq_coral || 0, s.upgrades.aq_castle || 0, s.upgrades.aq_lights || 0].join('|');
  }

  // ---------- game events → visuals ----------
  bindGame() {
    const g = this.game;
    g.on('merge', (r) => {
      const a = slotRect(this.layout, r.from), b = slotRect(this.layout, r.to);
      const id = g.state.board[r.to]?.id;
      this.hidden.set(id, this.time + 0.2);
      this.born.set(id, this.time + 0.2);
      this.anims.push({ kind: 'merge', t: 0, max: 0.2, level: r.level - (r.skipped ? 2 : 1), a, b, to: r.to, newLevel: r.level, coins: r.coins });
    });
    g.on('fishAdded', (d) => {
      if (d.slot < 0) return;
      const f = g.state.board[d.slot];
      if (!f) return;
      if (d.source === 'catch' && this.catchOrigin) {
        this.hidden.set(f.id, this.time + 0.9);
        this.born.set(f.id, this.time + 0.9);
        const r = slotRect(this.layout, d.slot);
        this.anims.push({ kind: 'fly', t: 0, max: 0.9, level: d.level, x0: this.catchOrigin.x, y0: this.catchOrigin.y, x1: r.cx, y1: r.cy });
      } else {
        this.born.set(f.id, this.time);
        const r = slotRect(this.layout, d.slot);
        this.fx.ring(r.cx, r.cy, '#ffffff', r.w * 0.5, 0.4);
        if (d.source === 'spawn' || d.source === 'bucket' || d.source === 'echo') {
          this.fx.sparkle(r.cx, r.cy, '#bff3ff', 8, 0.6);
          if (this.audio) this.audio.play('pop');
        }
      }
    });
    g.on('fishing', ({ event }) => this.onFishingEvent(event));
  }

  onFishingEvent(event) {
    const g = this.pondGeo;
    const f = this.game.fishing;
    if (event === 'cast') {
      const a = Math.random() * TAU;
      const rr = 0.25 + Math.random() * 0.45;
      this.fishVis.target = { x: g.cx + g.rx * 0.15 + Math.cos(a) * g.rx * rr * 0.75, y: g.cy + Math.sin(a) * g.ry * rr };
      this.fishVis.line = 1;
      this.fishVis.snapT = 0;
    } else if (event === 'landed') {
      const t = this.fishVis.target;
      this.fx.splash(t.x, t.y, '#d9f6ff', 8, 0.6);
    } else if (event === 'bite') {
      const t = this.fishVis.target;
      this.fx.splash(t.x, t.y, '#ffffff', 12, 0.8);
      this.fx.ring(t.x, t.y, '#ffffff', 30, 0.6);
    } else if (event === 'caught') {
      const t = this.bobberPos();
      this.fx.splash(t.x, t.y, '#ffffff', 16, 1.2);
      this.catchOrigin = { x: t.x, y: t.y };
      const c = f.catch;
      if (c && c.kind !== 'fish') {
        this.anims.push({ kind: 'treasure', t: 0, max: 1.1, x: t.x, y: t.y, reward: c.reward });
      }
      // clear origin after board events fire synchronously
      setTimeout(() => { this.catchOrigin = null; }, 0);
    } else if (event === 'snapped') {
      this.fishVis.snapT = 1;
      const t = this.bobberPos();
      this.fx.splash(t.x, t.y, '#ffffff', 10, 0.8);
    }
  }

  // ---------- input ----------
  bindInput() {
    const c = this.canvas;
    const pos = (e) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.hooks.onFirstInput) this.hooks.onFirstInput();
      try { c.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      const p = pos(e);
      this.pointer = { id: e.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, t0: performance.now(), moved: false };
      const slot = slotAt(this.layout, p.x, p.y);
      if (slot >= 0 && slot < this.game.slots && this.game.state.board[slot]) {
        this.pointer.slot = slot;
      } else if (this.inPond(p.x, p.y)) {
        this.pointer.pond = true;
        this.hooks.onPondPress && this.hooks.onPondPress(true);
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.pointer || e.pointerId !== this.pointer.id) return;
      e.preventDefault();
      const p = pos(e);
      this.pointer.x = p.x; this.pointer.y = p.y;
      if (!this.pointer.moved && Math.hypot(p.x - this.pointer.x0, p.y - this.pointer.y0) > 7) {
        this.pointer.moved = true;
        if (this.pointer.slot !== undefined) {
          const fish = this.game.state.board[this.pointer.slot];
          if (fish) {
            this.drag = { slot: this.pointer.slot, fish, x: p.x, y: p.y };
            if (this.audio) this.audio.play('pick');
            if (this.hooks.onDragStart) this.hooks.onDragStart(this.drag);
          }
        }
      }
      if (this.drag) { this.drag.x = p.x; this.drag.y = p.y; }
    });
    const end = (e, cancelled) => {
      if (!this.pointer || e.pointerId !== this.pointer.id) return;
      const p = this.pointer;
      this.pointer = null;
      if (p.pond) this.hooks.onPondPress && this.hooks.onPondPress(false);
      if (this.drag) {
        const d = this.drag;
        this.drag = null;
        if (this.hooks.onDragEnd) this.hooks.onDragEnd();
        if (cancelled) return;
        const t = this.layout.trash;
        if (Math.hypot(p.x - t.x, p.y - t.y) < t.r * 1.6) {
          if (this.hooks.onSell) this.hooks.onSell(d.slot, t);
          return;
        }
        const to = slotAt(this.layout, p.x, p.y);
        if (to >= 0 && to < this.game.slots && to !== d.slot) {
          const res = this.game.drop(d.slot, to);
          if (this.hooks.onDrop) this.hooks.onDrop(res, to);
        } else if (this.audio) this.audio.play('drop');
        return;
      }
      if (cancelled || p.moved) return;
      // taps
      if (p.slot !== undefined) { this.hooks.onSlotTap && this.hooks.onSlotTap(p.slot); return; }
      if (p.pond) return; // handled by onPondPress
      const sw = this.swimmerAt(p.x, p.y);
      if (sw) this.tapSwimmer(sw);
      else if (this.inTrack(p.x, p.y)) this.fx.ring(p.x, p.y, '#ffffff', 16, 0.35, 2);
    };
    c.addEventListener('pointerup', (e) => end(e, false));
    c.addEventListener('pointercancel', (e) => end(e, true));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  inPond(x, y) {
    const p = this.layout.pond;
    return x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
  }

  inTrack(x, y) {
    const o = this.layout.outer, l = this.layout.lane;
    const inside = x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h;
    const inner = x > o.x + l && x < o.x + o.w - l && y > o.y + l && y < o.y + o.h - l;
    return inside && !inner;
  }

  swimmerAt(x, y) {
    let best = null, bd = this.layout.lane * 0.9;
    for (const s of this.swimmers.values()) {
      if (s.leaving) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  tapSwimmer(s) {
    const coins = this.game.tapFish(s.level);
    if (!coins) return;
    s.dash = 0.6;
    this.fx.splash(s.x, s.y, '#e8fbff', 6, 0.5);
    this.fx.text(s.x, s.y - 18, `+${this.hooks.fmt ? this.hooks.fmt(coins) : coins}`, { color: '#ffe066', size: 15, icon: this.coinImg });
    if (this.audio) this.audio.play('tap');
    if (this.game.state.settings.vibrate && navigator.vibrate) try { navigator.vibrate(8); } catch { /* ignore */ }
  }

  // ---------- simulation ----------
  syncSwimmers() {
    const L = this.layout.track.length;
    const live = new Set();
    for (const { fish } of this.game.swimming) {
      live.add(fish.id);
      let s = this.swimmers.get(fish.id);
      if (!s) {
        // jump into the channel at the point closest to the fish's slot
        const slotIdx = this.game.state.board.findIndex((b) => b && b.id === fish.id);
        let best = Math.random() * L;
        if (slotIdx >= 0 && this.layout) {
          const sr = slotRect(this.layout, slotIdx);
          let bd = Infinity;
          for (let d = 0; d < L; d += 6) { const q = this.layout.track.at(d); const dd = (q.x - sr.cx) ** 2 + (q.y - sr.cy) ** 2; if (dd < bd) { bd = dd; best = d; } }
          const q = this.layout.track.at(best);
          if (this.time > 0.5) this.anims.push({ kind: 'leap', t: 0, max: 0.45, level: fish.level, x0: sr.cx, y0: sr.cy, x1: q.x, y1: q.y });
        }
        s = { id: fish.id, level: fish.level, s: best, speedVar: 0.92 + Math.random() * 0.16, wob: Math.random() * TAU, alpha: 0, dash: 0, bubbleT: 0, frame: Math.random() * FRAMES, laps: 0, x: 0, y: 0 };
        this.swimmers.set(fish.id, s);
        const p = this.layout.track.at(s.s);
        this.fx.splash(p.x, p.y, '#e8fbff', 8, 0.6);
      }
      s.leaving = false;
      s.level = fish.level;
    }
    for (const s of this.swimmers.values()) if (!live.has(s.id)) s.leaving = true;
  }

  update(dt) {
    this.time += dt;
    if (this.layoutSlots !== this.game.slots) this.relayout();
    this.syncSwimmers();
    const L = this.layout.track.length;
    const mods = this.game.mods;
    for (const s of [...this.swimmers.values()]) {
      const lapTime = BASE_LAP / (mods.speedMult * levelSpeed(s.level));
      if (s.leaving) {
        s.alpha -= dt * 3;
        if (s.alpha <= 0) { this.swimmers.delete(s.id); continue; }
      } else s.alpha = Math.min(1, s.alpha + dt * 2.5);
      s.dash = Math.max(0, s.dash - dt);
      const v = (L / lapTime) * s.speedVar * (1 + s.dash * 2.2);
      const prev = s.s;
      s.s = (s.s + v * dt) % L;
      s.frame = (s.frame + dt * FRAMES * (1.1 + 0.6 * levelSpeed(s.level) + s.dash * 3)) % FRAMES;
      const off = Math.sin(this.time * 0.7 + s.wob) * this.layout.lane * 0.14;
      const p = this.layout.track.at(s.s, off);
      s.x = p.x; s.y = p.y; s.angle = p.angle;
      if (s.s < prev && !s.leaving) {
        // crossed the start/finish line → lap payout pop
        s.laps++;
        const earned = fishIncome(s.level, mods) * lapTime * (1 + mods.schoolPer * this.game.swimming.length) * mods.boostMult;
        this.fx.text(p.x - 26, p.y - 4, `+${this.hooks.fmt ? this.hooks.fmt(earned) : Math.round(earned)}`, { color: '#ffe066', size: 12, icon: this.coinImg, life: 1.0, vy: -18 });
      }
      s.bubbleT -= dt;
      if (s.bubbleT <= 0) {
        s.bubbleT = 0.18 + Math.random() * 0.2 - s.dash * 0.1;
        const back = this.layout.fishSize * 0.45;
        this.fx.bubble(p.x - Math.cos(p.angle) * back, p.y - Math.sin(p.angle) * back, 2 + Math.random() * 1.5);
      }
    }
    for (const a of this.anims) a.t += dt;
    for (const a of this.anims) {
      if (a.kind === 'merge' && a.t >= a.max && !a.done) {
        a.done = true;
        const b = a.b;
        const col = RARITIES[fishByLevel(a.newLevel).rarity].color;
        this.fx.ring(b.cx, b.cy, '#ffffff', b.w * 0.7, 0.45, 5);
        this.fx.ring(b.cx, b.cy, col, b.w * 0.9, 0.6, 4);
        this.fx.sparkle(b.cx, b.cy, '#fff6a0', 16, 0.9);
        this.fx.sparkle(b.cx, b.cy, col, 8, 0.7);
        if (a.coins) this.fx.text(b.cx, b.cy - b.h * 0.35, `+${this.hooks.fmt ? this.hooks.fmt(a.coins) : a.coins}`, { color: '#ffe066', size: 15, icon: this.coinImg });
      }
      if (a.kind === 'fly' && a.t >= a.max && !a.done) {
        a.done = true;
        this.fx.sparkle(a.x1, a.y1, '#bff3ff', 12, 0.8);
        this.fx.ring(a.x1, a.y1, '#ffffff', 34, 0.5, 4);
      }
    }
    this.anims = this.anims.filter((a) => a.t < a.max + 0.05);
    // pond ambience
    const g = this.pondGeo;
    if (Math.random() < dt * 0.8) {
      const a = Math.random() * TAU;
      this.fx.bubble(g.cx + Math.cos(a) * g.rx * 0.6 * Math.random(), g.cy + Math.sin(a) * g.ry * 0.5 * Math.random(), 2);
    }
    const f = this.game.fishing;
    if (f.phase === PHASE.REEL && this.game.holding) {
      this.reelTick = (this.reelTick || 0) - dt;
      if (this.reelTick <= 0) { this.reelTick = 0.09; if (this.audio) this.audio.play('reel'); }
      if (Math.random() < dt * 10) { const b = this.bobberPos(); this.fx.bubble(b.x + (Math.random() - 0.5) * 10, b.y, 2.5); }
    }
    if (this.fishVis.snapT > 0) this.fishVis.snapT = Math.max(0, this.fishVis.snapT - dt);
    this.fx.update(dt);
  }

  bobberPos() {
    const f = this.game.fishing;
    const g = this.pondGeo;
    const t = this.fishVis.target || { x: g.cx, y: g.cy };
    if (f.phase === PHASE.CAST) {
      const k = clamp(f.t / f.duration, 0, 1);
      const tip = this.rodTip();
      return { x: tip.x + (t.x - tip.x) * k, y: tip.y + (t.y - tip.y) * k - Math.sin(k * Math.PI) * g.ry * 1.1, air: true };
    }
    if (f.phase === PHASE.REEL) {
      // pulled toward the dock as progress grows, thrashing sideways
      const k = clamp(f.progress, 0, 1);
      const dock = { x: g.cx - g.rx * 0.75, y: g.cy - g.ry * 0.35 };
      const shake = Math.sin(this.time * 23) * 3 * f.catch.power + Math.sin(this.time * 7.3) * 6;
      return { x: t.x + (dock.x - t.x) * k + shake, y: t.y + (dock.y - t.y) * k + Math.cos(this.time * 9) * 2 };
    }
    return { x: t.x, y: t.y };
  }

  // ---------- drawing ----------
  draw() {
    const ctx = this.ctx;
    const sig = this.bgSignature();
    if (sig !== this.bgKey) { this.buildBackground(); this.bgKey = sig; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.fx.shake > 0) ctx.translate((Math.random() - 0.5) * 6 * this.fx.shake, (Math.random() - 0.5) * 6 * this.fx.shake);
    this.drawWater(ctx);
    this.drawSwimmers(ctx);
    this.drawPond(ctx);
    this.drawBoard(ctx);
    this.drawStrip(ctx);
    this.drawAnims(ctx);
    this.fx.draw(ctx, this.coinImg);
    this.drawDrag(ctx);
    if (this.fx.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.fx.flash * 0.5})`;
      ctx.fillRect(0, 0, this.W, this.H);
    }
  }

  env() { return ENV_MAP[this.game.state.env] || ENV_MAP.lagoon; }

  buildBackground() {
    const c = this.bg || (this.bg = document.createElement('canvas'));
    c.width = this.canvas.width; c.height = this.canvas.height;
    const ctx = c.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const E = this.env();
    const L = this.layout;
    const W = this.W, H = this.H;
    const tr = L.track;
    const lane = L.lane;
    // natural ground everywhere
    paintGround(ctx, 0, 0, W, H, E, 11);
    this.drawCornerDecor(ctx, E);
    // shoreline: damp darker band around the channel
    tr.trace(ctx, -lane / 2 - 7);
    ctx.fillStyle = 'rgba(30,25,15,0.35)'; ctx.fill();
    // water channel: shallow at the banks, deep in the middle
    ctx.save();
    tr.trace(ctx, -lane / 2);
    tr.trace(ctx, lane / 2, false);
    ctx.fillStyle = E.deep;
    ctx.fill('evenodd');
    ctx.clip('evenodd');
    ctx.lineJoin = 'round';
    for (let k = 0; k < 6; k++) {
      // banded strokes from the banks inward = smooth depth gradient across the lane
      const off = (lane / 2) * (1 - k / 6);
      ctx.strokeStyle = mix(E.shallow, E.deep, k / 6);
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = lane / 6 + 2;
      tr.trace(ctx, -off + lane / 12); ctx.stroke();
      tr.trace(ctx, off - lane / 12); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // sandy/pebbly bottom speckles
    const r = rng(21);
    for (let i = 0; i < tr.length / 1.5; i++) {
      const p = tr.at(r() * tr.length, (r() - 0.5) * lane * 0.9);
      ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
      ctx.beginPath(); ctx.arc(p.x, p.y, 0.6 + r() * 1.6, 0, TAU); ctx.fill();
    }
    ctx.restore();
    // stone banks on both sides
    const outerPts = [], innerPts = [];
    for (let d = 0; d < tr.length; d += 5.5) { outerPts.push(tr.at(d, -lane / 2 - 1)); innerPts.push(tr.at(d + 3, lane / 2 + 1)); }
    stoneRim(ctx, outerPts, E, 4, Math.max(2.2, lane * 0.065));
    stoneRim(ctx, innerPts, E, 8, Math.max(2.2, lane * 0.065));
    // inner island ground (slightly lighter) + soft vignette towards the water
    ctx.save();
    tr.trace(ctx, lane / 2 + 4);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    // start/finish: a buoy rope across the channel
    const sx = tr.x + tr.w / 2, sy = tr.y + tr.h;
    ctx.strokeStyle = 'rgba(240,235,220,0.8)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(sx, sy - lane / 2); ctx.lineTo(sx, sy + lane / 2); ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const by = sy - lane / 2 + (i + 0.5) * (lane / 5);
      const g = ctx.createRadialGradient(sx - 1, by - 1, 0.5, sx, by, 3.2);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, i % 2 ? '#c8382f' : '#e8e2d6');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, by, 2.8, 0, TAU); ctx.fill();
    }
    // lanterns along the track
    const lights = this.game.state.upgrades.aq_lights || 0;
    for (let i = 0; i < lights * 2; i++) {
      const p = tr.at((tr.length * (i + 0.5)) / (lights * 2), lane / 2 + 9);
      drawLantern(ctx, p.x, p.y, 0.8);
    }
    this.drawPondBase(ctx, E);
    // grid: frosted glass display tiles
    const G = L.grid;
    for (let i = 0; i < G.count; i++) {
      const rr = slotRect(L, i);
      const locked = i >= this.game.slots;
      const pad = Math.max(2, rr.w * 0.05);
      const x = rr.x + pad, y = rr.y + pad, w = rr.w - pad * 2, h = rr.h - pad * 2, rad = rr.w * 0.14;
      roundRect(ctx, x, y + 1.5, w, h, rad);
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fill();
      roundRect(ctx, x, y, w, h, rad);
      const tg = ctx.createLinearGradient(x, y, x, y + h);
      tg.addColorStop(0, locked ? 'rgba(20,28,36,0.35)' : 'rgba(225,240,250,0.30)');
      tg.addColorStop(1, locked ? 'rgba(10,14,20,0.45)' : 'rgba(120,150,170,0.22)');
      ctx.fillStyle = tg; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = locked ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.35)'; ctx.stroke();
      if (!locked) {
        roundRect(ctx, x + 2, y + 2, w - 4, h * 0.3, rad * 0.8);
        ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
      } else drawLock(ctx, rr.cx, rr.cy, rr.w * 0.14);
    }
  }

  drawCornerDecor(ctx, E) {
    const L = this.layout;
    const o = L.outer;
    const u = this.game.state.upgrades;
    const s = Math.min(1.2, L.rOuter / 80);
    const corners = [
      { x: o.x + 14 * s, y: o.y + 16 * s, k: 'tl' }, { x: o.x + o.w - 14 * s, y: o.y + 16 * s, k: 'tr' },
      { x: o.x + 14 * s, y: o.y + o.h - 12 * s, k: 'bl' }, { x: o.x + o.w - 14 * s, y: o.y + o.h - 12 * s, k: 'br' },
    ];
    for (const c of corners) {
      if (c.k === 'tr' && u.aq_coral) drawCoral(ctx, c.x, c.y + 6 * s, s * (0.7 + u.aq_coral * 0.08), E);
      else if (c.k === 'bl' && u.aq_castle) drawCastle(ctx, c.x + 4, c.y - 4, s * (0.6 + u.aq_castle * 0.07));
      else {
        stone(ctx, c.x, c.y, 8 * s, 6 * s, E.stone[0], 0.3);
        stone(ctx, c.x + 9 * s, c.y + 3 * s, 5 * s, 4 * s, E.stone[1], 1);
      }
    }
  }

  drawPondBase(ctx, E) {
    const g = this.pondGeo;
    const p = this.layout.pond;
    ctx.save();
    // damp earth ring, then the water with a deep centre
    ctx.beginPath(); ctx.ellipse(g.cx, g.cy + 2, g.rx + 9, g.ry + 8, 0, 0, TAU);
    ctx.fillStyle = 'rgba(35,28,18,0.45)'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(g.cx, g.cy, g.rx, g.ry, 0, 0, TAU);
    const wg = ctx.createRadialGradient(g.cx + g.rx * 0.1, g.cy + g.ry * 0.1, 2, g.cx, g.cy, g.rx * 1.05);
    wg.addColorStop(0, E.deep); wg.addColorStop(0.65, mix(E.deep, E.shallow, 0.45)); wg.addColorStop(1, E.shallow);
    ctx.fillStyle = wg; ctx.fill();
    // stones around the rim
    const pts = [];
    for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; pts.push({ x: g.cx + Math.cos(a) * (g.rx + 3), y: g.cy + Math.sin(a) * (g.ry + 3) }); }
    stoneRim(ctx, pts, E, 12, Math.max(2.4, p.h * 0.03));
    // dock reaching from the left bank
    const dw = Math.max(30, g.cx - g.rx - p.x + 22);
    const dh = Math.max(16, p.h * 0.2);
    this.dockRect = { x: p.x, y: g.cy - dh * 0.55, w: dw, h: dh };
    dock(ctx, p.x, this.dockRect.y, dw, dh);
    tackle(ctx, p.x + dw * 0.3, this.dockRect.y + dh * 0.62, Math.min(1, dh / 20));
    rodHolder(ctx, p.x + dw - 7, this.dockRect.y + dh * 0.5);
    ctx.restore();
  }

  drawWater(ctx) {
    // moving caustic light on the channel and pond
    if (!this.caustic) {
      this.caustic = makeCausticTile(160, 5);
      this.causticPat = ctx.createPattern(this.caustic, 'repeat');
    }
    const L = this.layout;
    const t = this.time;
    const g = this.pondGeo;
    ctx.save();
    L.track.trace(ctx, -L.lane / 2);
    L.track.trace(ctx, L.lane / 2, false);
    ctx.moveTo(g.cx + g.rx, g.cy);
    ctx.ellipse(g.cx, g.cy, g.rx, g.ry, 0, 0, TAU);
    ctx.clip('evenodd');
    ctx.globalAlpha = 0.11;
    ctx.fillStyle = this.causticPat;
    ctx.translate((t * 9) % 160, (t * 5) % 160);
    ctx.fillRect(-160, -160, this.W + 320, this.H + 320);
    ctx.translate(-((t * 9) % 160) - ((t * 6) % 160), -((t * 5) % 160) + ((t * 8) % 160));
    ctx.globalAlpha = 0.07;
    ctx.scale(1.3, 1.3);
    ctx.fillRect(-200, -200, this.W + 400, this.H + 400);
    ctx.restore();
    // flowing surface glints along the channel
    ctx.save();
    L.track.trace(ctx, L.lane * 0.18);
    ctx.setLineDash([L.lane * 0.25, L.lane * 2.2]);
    ctx.lineDashOffset = t * 32 * this.game.mods.speedMult;
    ctx.strokeStyle = 'rgba(255,255,255,0.13)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    L.track.trace(ctx, -L.lane * 0.22);
    ctx.lineDashOffset = t * 27 + 40;
    ctx.stroke();
    ctx.restore();
  }

  drawSwimmers(ctx) {
    const size = this.layout.fishSize;
    const list = [...this.swimmers.values()].sort((a, b) => a.y - b.y);
    for (const s of list) {
      const sz = size * (0.85 + 0.3 * (s.level / MAX_LEVEL));
      const w = sz, h = sz * 0.8;
      const spr = getFishSprite(s.level, Math.round(w * this.dpr), Math.floor(s.frame), FRAMES);
      const cos = Math.cos(s.angle);
      // flip-turn so fish never swim upside down
      const flip = clamp((cos + 0.5) / 0.18, -1, 1);
      ctx.save();
      ctx.globalAlpha = s.alpha;
      ctx.translate(s.x, s.y);
      // shadow
      ctx.fillStyle = 'rgba(0,30,60,0.22)';
      ctx.beginPath(); ctx.ellipse(3, 5, w * 0.36, h * 0.22, s.angle, 0, TAU); ctx.fill();
      ctx.rotate(s.angle);
      ctx.scale(1, Math.abs(flip) < 0.15 ? 0.15 * Math.sign(flip || 1) : flip);
      ctx.drawImage(spr, -w / 2, -h / 2, w, h);
      ctx.restore();
      // wake ripples
      if (s.alpha > 0.5) {
        ctx.save();
        ctx.translate(s.x, s.y); ctx.rotate(s.angle);
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5;
        const k = (this.time * 2 + s.wob) % 1;
        ctx.globalAlpha = (1 - k) * 0.8;
        ctx.beginPath(); ctx.arc(-w * (0.45 + k * 0.4), 0, h * (0.25 + k * 0.4), -0.9, 0.9); ctx.stroke();
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  drawPond(ctx) {
    const g = this.pondGeo;
    const f = this.game.fishing;
    const t = this.time;
    // fish shadows gliding under the surface
    ctx.save();
    ctx.beginPath(); ctx.ellipse(g.cx, g.cy, g.rx, g.ry, 0, 0, TAU); ctx.clip();
    for (const pf of this.pondFish) {
      const a = t * pf.sp + pf.a;
      const x = g.cx + Math.cos(a) * g.rx * pf.r, y = g.cy + Math.sin(a) * g.ry * pf.r;
      ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = 'rgba(0,15,25,0.25)';
      ctx.beginPath(); ctx.ellipse(0, 0, 9, 3.2, 0, 0, TAU); ctx.fill();
      const wag = Math.sin(t * 7 + pf.a) * 2;
      ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(-13, -3 + wag); ctx.lineTo(-13, 3 + wag); ctx.fill();
      ctx.restore();
    }
    // light surface rings
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const k = ((t * 0.3 + i / 3) % 1);
      ctx.globalAlpha = 1 - k;
      ctx.beginPath(); ctx.ellipse(g.cx + g.rx * 0.35, g.cy - g.ry * 0.25, g.rx * 0.14 * (0.3 + k), g.ry * 0.1 * (0.3 + k), 0, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // sky reflection sheen
    const sh = ctx.createLinearGradient(g.cx, g.cy - g.ry, g.cx, g.cy);
    sh.addColorStop(0, 'rgba(255,255,255,0.10)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sh; ctx.fillRect(g.cx - g.rx, g.cy - g.ry, g.rx * 2, g.ry);
    ctx.restore();
    for (const l of this.lily) lilyPad(ctx, l.x, l.y + Math.sin(t + l.rot) * 0.8, l.r, l.rot + Math.sin(t * 0.3 + l.rot) * 0.05, l.r > 9);
    // reeds on the far bank
    const p = this.layout.pond;
    reeds(ctx, g.cx + g.rx * 0.92, g.cy - g.ry * 0.35, p.h / 110, t, 2, this.env().reed);
    reeds(ctx, g.cx + g.rx * 0.55, g.cy - g.ry * 0.95, p.h / 130, t, 5, this.env().reed);
    this.drawFisher(ctx);
    // line + bobber
    const busy = f.phase !== PHASE.IDLE && !(f.phase === PHASE.RESULT && f.result !== 'caught');
    const tip = this.rodTip();
    if (f.phase !== PHASE.IDLE && !(f.phase === PHASE.RESULT && (f.result === 'snapped'))) {
      const b = this.bobberPos();
      const tension = f.phase === PHASE.REEL ? f.tension : 0;
      ctx.strokeStyle = tension > 0.75 ? 'rgba(255,110,90,0.95)' : 'rgba(235,240,245,0.75)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
      const sag = f.phase === PHASE.REEL ? 5 * (1 - tension) : 16;
      ctx.quadraticCurveTo((tip.x + b.x) / 2, Math.max(tip.y, b.y) + sag, b.x, b.y);
      ctx.stroke();
      if (busy || f.result === 'caught') this.drawBobber(ctx, b, f);
    }
    if (f.phase === PHASE.RESULT && f.result === 'snapped') {
      const k = f.t / f.duration;
      ctx.globalAlpha = 1 - k;
      const tg = this.fishVis.target || { x: g.cx, y: g.cy };
      this.drawBobber(ctx, { x: tg.x + k * 20, y: tg.y + Math.sin(t * 3) * 2 }, f);
      ctx.globalAlpha = 1;
    }
    if (f.phase === PHASE.REEL) this.drawReelMeters(ctx, f);
    if (f.phase === PHASE.BITE) {
      const b = this.bobberPos();
      const s = 1 + Math.sin(t * 20) * 0.12;
      ctx.save(); ctx.translate(b.x, b.y - 24); ctx.scale(s, s);
      ctx.fillStyle = '#ffd34d'; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3;
      ctx.font = '800 24px "Outfit", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeText('!', 0, 0); ctx.fillText('!', 0, 0);
      ctx.restore();
    }
  }

  rodTip() {
    const f = this.game.fishing;
    const d = this.dockRect || { x: 0, y: 0, w: 40, h: 16 };
    let bend = 0.15;
    if (f.phase === PHASE.CAST) bend = -Math.sin(Math.min(1, f.t / f.duration) * Math.PI) * 0.5;
    if (f.phase === PHASE.BITE) bend = 0.35 + Math.sin(this.time * 30) * 0.08;
    if (f.phase === PHASE.REEL) bend = 0.35 + f.tension * 0.5 + Math.sin(this.time * 25) * 0.03 * f.catch.power;
    const ph = this.layout.pond.h;
    const base = { x: d.x + d.w - 6, y: d.y + d.h * 0.5 };
    const tip = { x: base.x + ph * 0.42, y: base.y - ph * 0.42 };
    return { x: tip.x, y: tip.y, base, bend };
  }

  drawFisher(ctx) {
    const f = this.game.fishing;
    const tip = this.rodTip();
    const rodLvl = this.game.state.upgrades.rod_strength || 0;
    const tier = Math.min(4, Math.floor(rodLvl / 2.2));
    const spin = f.phase === PHASE.REEL && this.game.holding ? this.time * 25 : 0;
    const butt = { x: tip.base.x - 10, y: tip.base.y + 6 };
    const res = drawRod(ctx, butt, tip, tip.bend, tier, spin);
    void res;
  }

  drawBobber(ctx, b, f) {
    const t = this.time;
    let dy = Math.sin(t * 3) * 1.5;
    if (f.phase === PHASE.BITE) dy = 5 + Math.sin(t * 28) * 4;
    if (f.phase === PHASE.REEL) dy = 3;
    ctx.save();
    ctx.translate(b.x, b.y + dy);
    if (!b.air) {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.2;
      const k = (t * 1.2) % 1;
      ctx.globalAlpha = 1 - k;
      ctx.beginPath(); ctx.ellipse(0, 3, 6 + k * 14, 2 + k * 5, 0, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = '#1b2a3a'; ctx.lineWidth = 1.8;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff3d3d';
    ctx.beginPath(); ctx.arc(0, 0, 5.5, Math.PI, TAU); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -5.5); ctx.lineTo(0, -10); ctx.stroke();
    ctx.restore();
    if (f.phase === PHASE.REEL) {
      // fighting fish silhouette under the bobber
      const c = f.catch;
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.translate(b.x + 10, b.y + 10);
      const w = c.kind === 'fish' ? 26 + c.power * 10 : 22;
      ctx.rotate(Math.sin(t * 12) * 0.3);
      ctx.fillStyle = '#0b2540';
      ctx.beginPath(); ctx.ellipse(0, 0, w / 2, w / 5, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(w / 2 - 2, 0); ctx.lineTo(w / 2 + 8, -6); ctx.lineTo(w / 2 + 8, 6); ctx.fill();
      ctx.restore();
    }
  }

  drawReelMeters(ctx, f) {
    const p = this.layout.pond;
    const g = this.pondGeo;
    const w = Math.min(g.rx * 1.7, p.w * 0.62), h = 10;
    const x = g.cx - w / 2, y = p.y + 4;
    // progress
    roundRect(ctx, x - 2, y - 2, w + 4, h + 4, 7); ctx.fillStyle = 'rgba(15,30,50,0.75)'; ctx.fill();
    roundRect(ctx, x, y, Math.max(h, w * clamp(f.progress, 0, 1)), h, 5);
    ctx.fillStyle = '#3ee07a'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '800 9px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('CATCH', x + 4, y + h / 2 + 0.5);
    // tension
    const y2 = y + h + 6;
    roundRect(ctx, x - 2, y2 - 2, w + 4, h + 4, 7); ctx.fillStyle = 'rgba(15,30,50,0.75)'; ctx.fill();
    const tens = clamp(f.tension, 0, 1);
    roundRect(ctx, x, y2, Math.max(h, w * tens), h, 5);
    ctx.fillStyle = tens > 0.75 ? '#ff4d4d' : tens > 0.45 ? '#ffc93c' : '#4fc3f7'; ctx.fill();
    // danger zone marker
    ctx.fillStyle = 'rgba(255,80,80,0.35)'; ctx.fillRect(x + w * 0.8, y2, w * 0.2, h);
    ctx.fillStyle = '#fff'; ctx.fillText('TENSION', x + 4, y2 + h / 2 + 0.5);
    if (tens > 0.8 && Math.sin(this.time * 30) > 0) {
      ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 2; roundRect(ctx, x - 3, y2 - 3, w + 6, h + 6, 8); ctx.stroke();
    }
  }

  drawBoard(ctx) {
    const L = this.layout;
    const st = this.game.state;
    const dragLevel = this.drag ? this.drag.fish.level : 0;
    const t = this.time;
    for (let i = 0; i < this.game.slots && i < L.grid.count; i++) {
      const r = slotRect(L, i);
      const f = st.board[i];
      if (this.drag && i !== this.drag.slot && f && f.level === dragLevel && dragLevel < MAX_LEVEL) {
        const pulse = 0.5 + Math.sin(t * 8) * 0.5;
        roundRect(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, r.w * 0.16);
        ctx.strokeStyle = `rgba(255,214,90,${0.5 + pulse * 0.5})`; ctx.lineWidth = 2 + pulse * 1.5; ctx.stroke();
      }
      if (this.drag && this.pointer) {
        const over = slotAt(L, this.pointer.x, this.pointer.y);
        if (over === i && i !== this.drag.slot) {
          roundRect(ctx, r.x + 3, r.y + 3, r.w - 6, r.h - 6, r.w * 0.14);
          ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fill();
        }
      }
      if (!f) continue;
      if (this.drag && this.drag.slot === i) {
        ctx.globalAlpha = 0.25;
        this.drawBoardFish(ctx, f, r, 1, i, false);
        ctx.globalAlpha = 1;
        continue;
      }
      const hid = this.hidden.get(f.id);
      if (hid && hid > t) continue;
      const b = this.born.get(f.id);
      let scale = 1;
      if (b !== undefined) {
        const k = (t - b) / 0.35;
        if (k < 1) scale = k < 0 ? 0 : 0.4 + ease(k) * 0.6 + Math.sin(k * Math.PI) * 0.2;
        else this.born.delete(f.id);
      }
      const swimming = !!f.swim;
      if (swimming) ctx.globalAlpha = 0.85;
      this.drawBoardFish(ctx, f, r, scale, i, swimming);
      ctx.globalAlpha = 1;
      // level tag
      const R = RARITIES[fishByLevel(f.level).rarity];
      const fs = Math.max(9, Math.round(r.w * 0.17));
      ctx.font = `700 ${fs}px "Outfit", system-ui, sans-serif`;
      const label = String(f.level);
      const tw = ctx.measureText(label).width + fs * 0.7;
      const tx = r.x + r.w * 0.1, ty = r.y + r.h * 0.9 - fs;
      roundRect(ctx, tx, ty, tw, fs * 1.15, fs * 0.55);
      ctx.fillStyle = swimming ? 'rgba(60,66,72,0.85)' : 'rgba(10,18,28,0.72)'; ctx.fill();
      ctx.fillStyle = swimming ? '#c3c9ce' : R.color;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, tx + tw / 2, ty + fs * 0.6);
      if (swimming) {
        // small "in the water" wave mark
        const wx = r.x + r.w * 0.8, wy = r.y + r.h * 0.18, wr = Math.max(5, r.w * 0.09);
        ctx.strokeStyle = 'rgba(160,215,240,0.95)'; ctx.lineWidth = 1.5;
        for (let k = 0; k < 2; k++) {
          ctx.beginPath();
          for (let q = 0; q <= 10; q++) { const xx = wx - wr + (q / 10) * wr * 2; const yy = wy + k * wr * 0.6 + Math.sin(q / 10 * TAU + t * 4) * wr * 0.22; q ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
          ctx.stroke();
        }
      }
    }
  }

  graySprite(level, px) {
    const key = `${level}|${px}`;
    this.grayCache ||= new Map();
    let c = this.grayCache.get(key);
    if (c) return c;
    const src = getFishSprite(level, px, 0, 1);
    c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    try {
      const img = g.getImageData(0, 0, c.width, c.height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
        const gv = 70 + v * 0.55;
        d[i] = gv; d[i + 1] = gv + 3; d[i + 2] = gv + 6;
      }
      g.putImageData(img, 0, 0);
    } catch { /* tainted canvas: keep color */ }
    if (this.grayCache.size > 200) this.grayCache.clear();
    this.grayCache.set(key, c);
    return c;
  }

  drawBoardFish(ctx, f, r, scale, i, gray) {
    const w = r.w * 0.86 * scale, h = w * 0.8;
    const px = Math.round(r.w * 0.86 * this.dpr);
    const spr = gray ? this.graySprite(f.level, px) : getFishSprite(f.level, px, Math.floor(this.time * 6 + i) % FRAMES, FRAMES);
    const bob = gray ? 0 : Math.sin(this.time * 2.2 + i * 1.3) * r.h * 0.02;
    ctx.drawImage(spr, r.cx - w / 2, r.cy - h / 2 - r.h * 0.04 + bob, w, h);
  }

  drawStrip(ctx) {
    const L = this.layout;
    const sp = L.spawner;
    const g = this.game;
    // spawner ring
    const k = clamp(g.state.spawnTimer / g.mods.spawnInterval, 0, 1);
    ctx.fillStyle = 'rgba(15,30,50,0.35)';
    ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r - 2, -Math.PI / 2, -Math.PI / 2 + k * TAU); ctx.stroke();
    // egg icon
    ctx.fillStyle = '#fff3d6'; ctx.strokeStyle = '#1b2a3a'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(sp.x, sp.y + 1, sp.r * 0.38, sp.r * 0.48, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffb74d'; ctx.beginPath(); ctx.arc(sp.x - sp.r * 0.1, sp.y - sp.r * 0.05, sp.r * 0.1, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(sp.x + sp.r * 0.12, sp.y + sp.r * 0.2, sp.r * 0.08, 0, TAU); ctx.fill();
    const text = (str, x, y, size, align = 'left', color = '#fff') => {
      ctx.font = `600 ${size}px "Outfit", system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineJoin = 'round';
      ctx.strokeText(str, x, y); ctx.fillStyle = color; ctx.fillText(str, x, y);
    };
    const left = Math.max(0, Math.ceil(g.mods.spawnInterval - g.state.spawnTimer));
    text(`${left}s`, sp.x + sp.r + 4, sp.y, 12);
    if (g.state.bucket.length) {
      text(`+${g.state.bucket.length} waiting`, sp.x + sp.r + 34, sp.y, 11, 'left', '#ffe066');
    }
    // swimming count
    if (!this.drag) text(`${g.swimming.length}/${g.mods.capacity} swimming`, L.strip.x + L.strip.w - 4, sp.y, 12, 'right', '#e8fbff');
    // trash (sell) while dragging
    if (this.drag) {
      const tr = L.trash;
      const near = this.pointer && Math.hypot(this.pointer.x - tr.x, this.pointer.y - tr.y) < tr.r * 1.6;
      const s = near ? 1.25 : 1;
      ctx.save(); ctx.translate(tr.x, tr.y); ctx.scale(s, s);
      ctx.fillStyle = near ? '#ff5d73' : 'rgba(255,93,115,0.85)'; ctx.strokeStyle = '#1b2a3a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, tr.r, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff';
      roundRect(ctx, -tr.r * 0.35, -tr.r * 0.25, tr.r * 0.7, tr.r * 0.7, 3); ctx.fill();
      ctx.fillRect(-tr.r * 0.48, -tr.r * 0.42, tr.r * 0.96, tr.r * 0.12);
      ctx.fillRect(-tr.r * 0.12, -tr.r * 0.55, tr.r * 0.24, tr.r * 0.14);
      ctx.restore();
      text('Sell', tr.x - tr.r - 4, tr.y, 11, 'right', '#ffd0d6');
    }
  }

  drawAnims(ctx) {
    for (const a of this.anims) {
      const k = clamp(a.t / a.max, 0, 1);
      if (a.kind === 'merge' && !a.done) {
        const e = ease(k);
        const w = a.b.w * 0.86, h = w * 0.8;
        const spr = getFishSprite(a.level, Math.round(w * this.dpr), 0, 1);
        const mx = (a.a.cx + a.b.cx) / 2, my = (a.a.cy + a.b.cy) / 2;
        // both fish rush together
        const ax = a.a.cx + (a.b.cx - a.a.cx) * e, ay = a.a.cy + (a.b.cy - a.a.cy) * e;
        ctx.drawImage(spr, ax - w / 2, ay - h / 2, w, h);
        ctx.drawImage(spr, a.b.cx - w / 2 + Math.sin(k * 30) * 3, a.b.cy - h / 2, w, h);
        void mx; void my;
      } else if (a.kind === 'leap') {
        const e = ease(k);
        const x = a.x0 + (a.x1 - a.x0) * e;
        const y = a.y0 + (a.y1 - a.y0) * e - Math.sin(k * Math.PI) * 40;
        const w = this.layout.fishSize, h = w * 0.8;
        const spr = getFishSprite(a.level, Math.round(w * this.dpr), Math.floor(k * 16) % FRAMES, FRAMES);
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(a.y1 - a.y0, a.x1 - a.x0) * 0.4 + (k - 0.5) * 1.2);
        if (a.x1 < a.x0) ctx.scale(-1, 1);
        ctx.drawImage(spr, -w / 2, -h / 2, w, h);
        ctx.restore();
        if (k >= 0.95 && !a.done) { a.done = true; this.fx.splash(a.x1, a.y1, '#dff3ff', 10, 0.8); }
      } else if (a.kind === 'fly') {
        const e = ease(k);
        const x = a.x0 + (a.x1 - a.x0) * e;
        const y = a.y0 + (a.y1 - a.y0) * e - Math.sin(k * Math.PI) * 70;
        const w = this.layout.grid.cell * (0.7 + Math.sin(k * Math.PI) * 0.5), h = w * 0.8;
        const spr = getFishSprite(a.level, Math.round(w * this.dpr), Math.floor(k * 16) % FRAMES, FRAMES);
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(k * 12) * 0.4);
        ctx.drawImage(spr, -w / 2, -h / 2, w, h);
        ctx.restore();
        if (Math.random() < 0.5) this.fx.sparkle(x, y, '#ffffff', 1, 0.3);
      } else if (a.kind === 'treasure') {
        const y = a.y - Math.sin(Math.min(1, k * 1.5) * Math.PI / 2) * 40;
        ctx.save(); ctx.translate(a.x, y); ctx.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1;
        if (a.reward === 'pearls') {
          const gr = ctx.createRadialGradient(-3, -3, 1, 0, 0, 10);
          gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#d6c8ff');
          ctx.fillStyle = gr; ctx.strokeStyle = '#1b2a3a'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(0, 0, 10, 0, TAU); ctx.fill(); ctx.stroke();
        } else {
          drawChest(ctx, 0, 0, a.reward === 'chest' ? 1.3 : 0.9, k);
        }
        ctx.restore();
      }
    }
  }

  drawDrag(ctx) {
    if (!this.drag) return;
    const r = slotRect(this.layout, this.drag.slot);
    const w = r.w * 1.05, h = w * 0.8;
    const spr = getFishSprite(this.drag.fish.level, Math.round(r.w * 0.86 * this.dpr), Math.floor(this.time * 10) % FRAMES, FRAMES);
    const x = this.drag.x, y = this.drag.y - r.h * 0.35;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(x, y + h * 0.6, w * 0.32, h * 0.12, 0, 0, TAU); ctx.fill();
    ctx.drawImage(spr, x - w / 2, y - h / 2, w, h);
  }
}

// ---------- small drawing helpers ----------
export function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function drawRock(ctx, x, y, r) {
  ctx.beginPath(); ctx.ellipse(x, y, r * 1.2, r * 0.8, 0, 0, TAU); ctx.fill();
}

function drawLock(ctx, x, y, s) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = s * 0.35;
  ctx.beginPath(); ctx.arc(x, y - s * 0.4, s * 0.7, Math.PI, 0); ctx.stroke();
  roundRect(ctx, x - s, y - s * 0.4, s * 2, s * 1.6, s * 0.3); ctx.fill();
  ctx.restore();
}

function drawPlant(ctx, x, y, s, E, rnd) {
  ctx.save(); ctx.translate(x, y); ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.35 + (rnd() - 0.5) * 0.2;
    const len = (16 + rnd() * 12) * s;
    ctx.strokeStyle = E.plant; ctx.lineWidth = 5 * s;
    ctx.beginPath(); ctx.moveTo(0, 8 * s); ctx.quadraticCurveTo(Math.cos(a) * len * 0.3, 8 * s + Math.sin(a) * len * 0.6, Math.cos(a) * len, 8 * s + Math.sin(a) * len); ctx.stroke();
  }
  ctx.fillStyle = E.accent;
  ctx.beginPath(); ctx.arc(-6 * s, -14 * s, 3.5 * s, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(7 * s, -18 * s, 3 * s, 0, TAU); ctx.fill();
  ctx.restore();
}

function drawCoral(ctx, x, y, s, E) {
  ctx.save(); ctx.translate(x, y); ctx.lineCap = 'round';
  const cols = ['#ff6f91', '#ff9671', '#c34a9a'];
  cols.forEach((c, i) => {
    ctx.strokeStyle = '#1b2a3a'; ctx.lineWidth = 7 * s;
    const ox = (i - 1) * 10 * s;
    const path = () => { ctx.beginPath(); ctx.moveTo(ox, 10 * s); ctx.lineTo(ox, -10 * s); ctx.moveTo(ox, 0); ctx.lineTo(ox - 7 * s, -8 * s); ctx.moveTo(ox, -4 * s); ctx.lineTo(ox + 7 * s, -14 * s); };
    path(); ctx.stroke();
    ctx.strokeStyle = c; ctx.lineWidth = 4.5 * s; path(); ctx.stroke();
  });
  void E;
  ctx.restore();
}

function drawCastle(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = '#b0a6c9'; ctx.strokeStyle = '#1b2a3a'; ctx.lineWidth = 2;
  ctx.fillRect(-14, -18, 28, 26); ctx.strokeRect(-14, -18, 28, 26);
  ctx.fillRect(-20, -26, 10, 34); ctx.strokeRect(-20, -26, 10, 34);
  ctx.fillRect(10, -26, 10, 34); ctx.strokeRect(10, -26, 10, 34);
  ctx.fillStyle = '#ff6f91';
  ctx.beginPath(); ctx.moveTo(-22, -26); ctx.lineTo(-15, -38); ctx.lineTo(-8, -26); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8, -26); ctx.lineTo(15, -38); ctx.lineTo(22, -26); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#4a3f6b';
  ctx.beginPath(); ctx.arc(0, 2, 6, Math.PI, 0); ctx.lineTo(6, 8); ctx.lineTo(-6, 8); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawLantern(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = 'rgba(255,220,120,0.35)';
  ctx.beginPath(); ctx.arc(0, 0, 10, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffcf4a'; ctx.strokeStyle = '#1b2a3a'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.ellipse(0, 0, 4.5, 6, 0, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawChest(ctx, x, y, s, k) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = '#a0612b'; ctx.strokeStyle = '#1b2a3a'; ctx.lineWidth = 2;
  roundRect(ctx, -12, -4, 24, 14, 3); ctx.fill(); ctx.stroke();
  ctx.save(); ctx.translate(0, -4); ctx.rotate(-Math.min(1, k * 2) * 0.6);
  roundRect(ctx, -12, -8, 24, 8, 4); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(-2, -2, 4, 6);
  if (k > 0.2) { ctx.fillStyle = 'rgba(255,230,100,0.6)'; drawStar(ctx, 0, -12, 6, k * 4); }
  ctx.restore();
}
