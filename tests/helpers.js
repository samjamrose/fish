import { Game } from '../js/systems/game.js';

export class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

export function seqRng(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

export function makeGame(opts = {}) {
  let t = opts.start ?? Date.UTC(2026, 0, 10, 12);
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const storage = opts.storage || new MemStorage();
  const game = new Game({ storage, now: clock.now, rng: opts.rng || (() => 0.5), fresh: opts.fresh });
  return { game, clock, storage };
}
