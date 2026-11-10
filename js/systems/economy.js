// Economy: income, prices and the aggregated effect of all upgrades ("mods").
import { baseIncome, basePrice, MAX_LEVEL } from '../data/fish.js';
import { UPGRADES, UPGRADE_MAP, upgradeCost, spawnInterval } from '../data/upgrades.js';
import { BASE_SLOTS, BASE_CAPACITY, MAX_SLOTS } from './state.js';

export const BAITS = {
  worm: { id: 'worm', name: 'Worm', desc: 'Reliable all-rounder', upgrade: null, bite: 1, rare: 1, legend: 1 },
  shrimp: { id: 'shrimp', name: 'Shrimp', desc: 'Bites 40% faster', upgrade: 'bait_shrimp', bite: 0.6, rare: 1, legend: 1 },
  squid: { id: 'squid', name: 'Squid', desc: '2x rare fish', upgrade: 'bait_squid', bite: 1.15, rare: 2, legend: 1.3 },
  golden: { id: 'golden', name: 'Golden Lure', desc: '3x legendary fish', upgrade: 'bait_golden', bite: 1.5, rare: 1.3, legend: 3 },
};

export function lvl(state, id) {
  return state.upgrades[id] || 0;
}

export function boostActive(state, id, now = Date.now()) {
  return (state.boosts[id] || 0) > now;
}

export function computeMods(state, now = Date.now()) {
  const L = (id) => lvl(state, id);
  const envCount = UPGRADES.filter((u) => u.env && L(u.id) > 0).length;
  let incomeMult = (1 + 0.1 * L('nutrients')) * Math.pow(1.25, L('golden'));
  incomeMult *= 1 + 0.05 * (L('aq_coral') + L('aq_castle') + L('aq_lights'));
  incomeMult *= 1 + 0.1 * envCount;
  let boostMult = 1;
  if (boostActive(state, 'boost_double', now)) boostMult *= 2;
  if (boostActive(state, 'boost_frenzy', now)) boostMult *= 5;
  const luck = boostActive(state, 'boost_luck', now);
  return {
    incomeMult,
    boostMult,
    tierBonus: [L('tier1'), L('tier2'), L('tier3'), L('tier4')].map((l) => 1 + 0.15 * l),
    schoolPer: 0.02 * L('school'),
    speedMult: 1 + 0.08 * L('aq_speed'),
    tapSeconds: 1 + 0.5 * L('tap'),
    // fishing rod
    castMult: Math.max(0.2, 1 - 0.12 * L('rod_cast')),
    reelMult: 1 + 0.15 * L('rod_reel'),
    tensionMult: Math.max(0.25, 1 - 0.07 * L('rod_strength')),
    biteWindow: 1.4 + 0.2 * L('rod_hook'),
    slipMult: Math.max(0.3, 1 - 0.08 * L('rod_hook')),
    autoHook: L('rod_auto') > 0,
    doubleChance: 0.04 * L('rod_double'),
    qualityBonus: L('rod_quality') * 0.5,
    rareChance: (0.07 + 0.02 * L('rod_line') + 0.02 * L('bait_attract')) * (luck ? 2 : 1),
    legendChance: (0.01 + 0.005 * L('bait_legend')) * (luck ? 2 : 1),
    // bait
    biteMult: Math.max(0.25, 1 - 0.07 * L('bait_scent')) * (luck ? 0.6 : 1),
    treasureChance: 0.08 + 0.03 * L('bait_treasure'),
    instantBite: 0.06 * L('bait_frenzy'),
    // merging
    mergeSeconds: 2 + 2 * L('merge_bonus'),
    xpMult: 1 + 0.2 * L('merge_xp'),
    skipChance: 0.015 * L('merge_lucky'),
    discount: Math.max(0.4, 1 - 0.04 * L('merge_discount')),
    echoChance: 0.015 * L('merge_echo'),
    pearlChance: 0.015 * L('merge_pearl'),
    spawnInterval: spawnInterval(L('merge_spawn')) / (boostActive(state, 'boost_spawn', now) ? 4 : 1),
    hatchBonus: L('merge_hatch'),
    // aquarium
    slots: Math.min(MAX_SLOTS, BASE_SLOTS + L('aq_slots')),
    capacity: BASE_CAPACITY + L('aq_capacity'),
    // offline / boosts
    offlineHours: 2 + L('boost_offline_cap'),
    offlineRate: 0.4 + 0.1 * L('boost_offline_rate'),
    boostDuration: 1 + 0.2 * L('boost_duration'),
  };
}

export function tierIndex(level) {
  return level <= 10 ? 0 : level <= 20 ? 1 : level <= 30 ? 2 : 3;
}

// Income per second of a single swimming fish, before the school bonus / boosts.
export function fishIncome(level, mods) {
  return baseIncome(level) * mods.tierBonus[tierIndex(level)] * mods.incomeMult * mods.speedMult;
}

// Which fish are on the track: the best `capacity` fish on the board.
export function swimmers(state, mods) {
  const list = [];
  for (let i = 0; i < mods.slots; i++) {
    const f = state.board[i];
    if (f) list.push({ slot: i, fish: f });
  }
  list.sort((a, b) => b.fish.level - a.fish.level || a.slot - b.slot);
  return list.slice(0, mods.capacity);
}

export function incomePerSecond(state, mods, { boosts = true } = {}) {
  const sw = swimmers(state, mods);
  let sum = 0;
  for (const s of sw) sum += fishIncome(s.fish.level, mods);
  sum *= 1 + mods.schoolPer * sw.length;
  if (boosts) sum *= mods.boostMult;
  return sum;
}

export function maxBuyLevel(state) {
  return Math.max(1, Math.min(MAX_LEVEL - 4, state.highest - 3));
}

export function fishPrice(state, level, mods) {
  const n = state.bought[level] || 0;
  return Math.ceil(basePrice(level) * Math.pow(1.07, n) * mods.discount);
}

// The level the big BUY button buys: the highest buyable level that is still good value.
export function recommendedBuyLevel(state, mods) {
  const max = maxBuyLevel(state);
  let best = max;
  let bestRatio = Infinity;
  for (let l = Math.max(1, max - 3); l <= max; l++) {
    // Price per unit of income, accounting for merge value (2^l basis).
    const ratio = fishPrice(state, l, mods) / Math.pow(2, l);
    if (ratio < bestRatio * 0.92) { bestRatio = ratio; best = l; }
  }
  return best;
}

export function upgradeLevel(state, id) {
  return lvl(state, id);
}

export function upgradeInfo(state, id, now = Date.now()) {
  const def = UPGRADE_MAP[id];
  const level = lvl(state, id);
  const maxed = !def.boost && level >= def.max;
  const locked = state.highest < def.req;
  const cost = maxed ? 0 : upgradeCost(def, level);
  const currency = def.boost ? 'pearls' : 'coins';
  const active = def.boost ? Math.max(0, (state.boosts[id] || 0) - now) : 0;
  const affordable = !maxed && !locked && (currency === 'pearls' ? state.pearls >= cost : state.coins >= cost);
  return { def, level, maxed, locked, cost, currency, affordable, active };
}

export function spawnLevel(state, mods) {
  return Math.max(1, Math.min(MAX_LEVEL - 1, maxBuyLevel(state) - 7 + mods.hatchBonus));
}

export function xpForLevel(playerLevel) {
  return Math.floor(25 * Math.pow(playerLevel, 1.55) + 25);
}

// Offline earnings for an absence of `ms` milliseconds.
export function offlineEarnings(state, mods, ms) {
  if (!(ms > 60 * 1000)) return { seconds: 0, coins: 0 };
  const seconds = Math.min(ms / 1000, mods.offlineHours * 3600);
  const coins = Math.floor(incomePerSecond(state, mods, { boosts: false }) * seconds * mods.offlineRate);
  return { seconds, coins };
}
