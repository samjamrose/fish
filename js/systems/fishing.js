// Fishing: catch table + the cast/wait/bite/reel state machine. No rendering here.
import { BAITS } from './economy.js';

// Catches are always between (level - 16) and your current level. The higher your
// level, the better the fish you catch. The usual catch sits a few levels below your
// level; rod upgrades, bait and luck move it closer to the top.
const SPAN = 16;
const TOP_FACTOR = 0.15;

export function catchWindow(state, mods) {
  const H = Math.max(1, state.highest);
  const lo = Math.max(1, H - SPAN);
  // levels below H of a typical catch: grows slowly with level so late levels take longer
  const mode = Math.max(Math.min(2, H - 1), 1 + Math.floor(H / 4) - mods.qualityBonus);
  return { lo, hi: H, H, mode };
}

export function rollChances(state, mods) {
  const bait = BAITS[state.bait] || BAITS.worm;
  const legend = Math.min(0.25, mods.legendChance * bait.legend);
  const rare = Math.min(0.5, mods.rareChance * bait.rare);
  const treasure = Math.min(0.4, mods.treasureChance);
  return { legend, rare, treasure, normal: Math.max(0, 1 - legend - rare - treasure) };
}

function weighted(levels, weightFn, rng) {
  const ws = levels.map(weightFn);
  const total = ws.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < levels.length; i++) { r -= ws[i]; if (r <= 0) return levels[i]; }
  return levels[levels.length - 1];
}

const range = (a, b) => { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; };

function normalLevels(state, mods) {
  const { lo, hi, mode } = catchWindow(state, mods);
  // Your own top level is a special catch: much rarer than its neighbours, so you
  // mostly reel in lower fish and the top one stays exciting (especially at low levels,
  // where only a few species are possible).
  return { levels: range(lo, hi), w: (l) => Math.pow(0.35, Math.abs(hi - l - mode)) * (l === hi && hi > 1 ? TOP_FACTOR : 1) };
}

// "Rare" bites are near the top: one or two levels below yours.
function rareLevels(state) {
  const H = Math.max(1, state.highest);
  return range(Math.max(1, H - 2), Math.max(1, H - 1));
}
const rareWeight = (H) => (l) => (l === H - 1 ? 0.4 : 0.6);

/** Fight strength: fish close to your level fight harder. */
export function fishPower(state, level) {
  const d = Math.max(0, state.highest - level);
  return Math.max(0.55, Math.min(1.6, 1.6 - 0.15 * d));
}

/** Full probability table for the UI: [{ kind, level?, p }] */
export function catchTable(state, mods) {
  const c = rollChances(state, mods);
  const H = Math.max(1, state.highest);
  const out = [];
  const add = (level, p) => {
    const e = out.find((o) => o.level === level);
    if (e) e.p += p; else out.push({ kind: 'fish', level, p });
  };
  const n = normalLevels(state, mods);
  const nt = n.levels.reduce((a, l) => a + n.w(l), 0);
  for (const l of n.levels) add(l, c.normal * n.w(l) / nt);
  for (const l of rareLevels(state)) add(l, c.rare * (rareLevels(state).length === 1 ? 1 : rareWeight(H)(l)));
  add(H, c.legend);
  out.sort((a, b) => a.level - b.level);
  out.push({ kind: 'treasure', p: c.treasure });
  return out;
}

/** Decide what bit the hook. Never above the player's level. */
export function rollCatch(state, mods, rng = Math.random) {
  const c = rollChances(state, mods);
  const H = Math.max(1, state.highest);
  let r = rng();
  if (r < c.legend) return { kind: 'fish', level: H, tier: 'legend', power: fishPower(state, H) };
  r -= c.legend;
  if (r < c.rare) {
    const level = weighted(rareLevels(state), rareWeight(H), rng);
    return { kind: 'fish', level, tier: 'rare', power: fishPower(state, level) };
  }
  r -= c.rare;
  if (r < c.treasure) {
    const t = rng();
    if (t < 0.65) return { kind: 'treasure', reward: 'coins', seconds: 20 + Math.floor(rng() * 40), power: 0.5 };
    if (t < 0.93) return { kind: 'treasure', reward: 'pearls', pearls: 1 + Math.floor(rng() * 2), power: 0.6 };
    return { kind: 'treasure', reward: 'chest', seconds: 120, pearls: 3, power: 0.9 };
  }
  const n = normalLevels(state, mods);
  const level = weighted(n.levels, n.w, rng);
  return { kind: 'fish', level, tier: level >= H - 1 ? 'rare' : 'normal', power: fishPower(state, level) };
}

export const PHASE = { IDLE: 'idle', CAST: 'cast', WAIT: 'wait', BITE: 'bite', REEL: 'reel', RESULT: 'result' };

/**
 * Fishing state machine. Call update(dt, holding) every frame.
 * Emits events through `onEvent(name, data)`.
 */
export class FishingSession {
  constructor(onEvent = () => {}, rng = Math.random) {
    this.onEvent = onEvent;
    this.rng = rng;
    this.reset();
  }

  reset() {
    this.phase = PHASE.IDLE;
    this.t = 0; // time in phase
    this.duration = 0;
    this.progress = 0;
    this.tension = 0;
    this.surgeT = 0;
    this.slack = 0;
    this.catch = null;
    this.result = null;
  }

  get busy() { return this.phase !== PHASE.IDLE; }

  cast(state, mods) {
    if (this.phase !== PHASE.IDLE) return false;
    const bait = BAITS[state.bait] || BAITS.worm;
    this.phase = PHASE.CAST;
    this.t = 0;
    this.duration = 0.9 * mods.castMult;
    const wait = (2.5 + this.rng() * 4.5) * mods.biteMult * bait.bite;
    this.waitTime = this.rng() < mods.instantBite ? 0.35 : wait;
    this.catch = rollCatch(state, mods, this.rng);
    this.mods = mods;
    this.onEvent('cast');
    return true;
  }

  /** Player tap during wait/bite. Returns true if the tap did something. */
  tap() {
    if (this.phase === PHASE.BITE) { this.hook(); return true; }
    if (this.phase === PHASE.WAIT) { this.finish('early'); return true; }
    return false;
  }

  hook() {
    this.phase = PHASE.REEL;
    this.t = 0;
    this.progress = 0.12;
    this.tension = 0.15;
    this.surgeT = 0.8 + this.rng();
    this.slack = 0;
    this.onEvent('hooked', this.catch);
  }

  finish(outcome) {
    this.phase = PHASE.RESULT;
    this.t = 0;
    this.duration = 1.0;
    this.result = outcome; // 'caught' | 'snapped' | 'escaped' | 'missed' | 'early'
    this.onEvent(outcome, this.catch);
  }

  update(dt, holding) {
    if (this.phase === PHASE.IDLE) return;
    this.t += dt;
    const m = this.mods;
    switch (this.phase) {
      case PHASE.CAST:
        if (this.t >= this.duration) { this.phase = PHASE.WAIT; this.t = 0; this.onEvent('landed'); }
        break;
      case PHASE.WAIT:
        if (this.t >= this.waitTime) {
          this.phase = PHASE.BITE; this.t = 0; this.duration = m.biteWindow;
          this.onEvent('bite', this.catch);
          if (m.autoHook) this.hook();
        }
        break;
      case PHASE.BITE:
        if (this.t >= this.duration) this.finish('missed');
        break;
      case PHASE.REEL: {
        const p = this.catch.power;
        if (holding) {
          this.progress += 0.3 * m.reelMult * dt;
          this.tension += 0.5 * p * m.tensionMult * dt;
          this.slack = 0;
        } else {
          this.tension = Math.max(0, this.tension - 0.95 * dt);
          this.progress = Math.max(0, this.progress - 0.06 * p * m.slipMult * dt);
          this.slack += dt;
        }
        this.surgeT -= dt;
        if (this.surgeT <= 0) {
          this.surgeT = 0.9 + this.rng() * 1.3;
          if (holding) this.tension += 0.1 * p * m.tensionMult;
          else this.progress = Math.max(0, this.progress - 0.03 * p);
          this.onEvent('surge');
        }
        if (this.tension >= 1) this.finish('snapped');
        else if (this.progress >= 1) this.finish('caught');
        else if (this.slack > 5) this.finish('escaped');
        break;
      }
      case PHASE.RESULT:
        if (this.t >= this.duration) { this.reset(); this.onEvent('idle'); }
        break;
    }
  }
}
