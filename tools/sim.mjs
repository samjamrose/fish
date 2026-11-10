// Economy pacing simulation: a greedy bot plays without fishing and reports
// how long it takes to reach each fish level. Run: node tools/sim.mjs
import { Game } from '../js/systems/game.js';
import { UPGRADES } from '../js/data/upgrades.js';
import { MAX_LEVEL } from '../js/data/fish.js';
import { upgradeInfo } from '../js/systems/economy.js';
import { rollCatch } from '../js/systems/fishing.js';

class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, v); } removeItem(k) { this.m.delete(k); } }
let t = 0;
let seed = 7;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const g = new Game({ storage: new Mem(), now: () => t, rng, fresh: true });
const marks = {};
const src = {}; let mergeCoins = 0, skips = 0;
g.on('fishAdded', (d) => { src[d.source] = (src[d.source] || 0) + Math.pow(2, d.level); });
g.on('merge', (d) => { mergeCoins += d.coins; if (d.skipped) skips++; });
const hours = Number(process.argv[2] || 60);
const fmt = (s) => s < 3600 ? `${(s / 60).toFixed(1)}m` : `${(s / 3600).toFixed(2)}h`;
for (let sec = 0; sec < hours * 3600; sec++) {
  t += 1000;
  g.tick(1);
  if (sec % 2 === 0) {
    // merge all pairs
    let merged = true;
    while (merged) {
      merged = false;
      const b = g.state.board;
      for (let i = 0; i < g.slots && !merged; i++) for (let j = i + 1; j < g.slots && !merged; j++) {
        if (b[i] && b[j] && b[i].level === b[j].level && b[i].level < MAX_LEVEL) { g.drop(i, j); merged = true; }
      }
    }
    // cheapest upgrade if it's cheap relative to income
    const ups = UPGRADES.filter((u) => !u.boost).map((u) => upgradeInfo(g.state, u.id, t)).filter((i) => !i.maxed && !i.locked).sort((a, b) => a.cost - b.cost);
    if (!process.env.NOUP && ups[0] && ups[0].cost < g.state.coins && ups[0].cost < Math.max(200, g.income * 90)) g.buyUpgrade(ups[0].def.id);
    // keep the best fish swimming (the player taps fish to send / recall them)
    const b0 = g.state.board;
    const ranked = b0.slice(0, g.slots).map((f, i) => ({ f, i })).filter((x) => x.f).sort((x, y) => y.f.level - x.f.level);
    ranked.forEach((x, k) => { const want = k < g.mods.capacity; if (!!x.f.swim !== want) { if (x.f.swim) g.toggleSwim(x.i); } });
    ranked.forEach((x, k) => { if (k < g.mods.capacity && !x.f.swim) g.toggleSwim(x.i); });
    // buy fish
    for (let k = 0; k < 3; k++) { const info = g.buyInfo(); if (info.affordable && !info.full) g.buy(info.level); else break; }
    // full board with no merges: sell lowest
    const b = g.state.board.slice(0, g.slots);
    if (b.every(Boolean)) { let lo = 0; b.forEach((f, i) => { if (f.level < b[lo].level) lo = i; }); g.sell(lo); }
  }
  // fishing: a cast roughly every 10s, 75% of hooked fish landed
  if (!process.env.NOFISH && sec % 10 === 0 && rng() < 0.75) g.onFishing('caught', rollCatch(g.state, g.mods, rng));
  const h = g.state.highest;
  if (!marks[h]) { marks[h] = sec; if (h % 5 === 0 || h <= 3 || h > 45) console.log(`Lv ${h} (${g.state.highest}) at ${fmt(sec)}  income ${g.income.toExponential(2)}/s  upgrades ${g.state.stats.upgrades}`); if (process.env.SRC) { console.log('   value by source', Object.fromEntries(Object.entries(src).map(([k, v]) => [k, v.toExponential(1)])), 'mergeCoins', mergeCoins.toExponential(1), 'spent', g.state.stats.spent.toExponential(1), 'skips', skips); for (const k in src) src[k] = 0; mergeCoins = 0; skips = 0; } }
}
console.log('final highest', g.state.highest, 'player level', g.state.playerLevel);
