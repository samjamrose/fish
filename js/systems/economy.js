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
    doubleChance: 0.02 * L('rod_double'),
    qualityBonus: L('rod_quality') * 0.25,
    rareChance: (0.02 + 0.003 * L('rod_line') + 0.003 * L('bait_attract')) * (luck ? 2 : 1),
    legendChance: (0.004 + 0.001 * L('bait_legend')) * (luck ? 2 : 1),
    // bait
    biteMult: Math.max(0.25, 1 - 0.07 * L('bait_scent')) * (luck ? 0.6 : 1),
    treasureChance: 0.08 + 0.03 * L('bait_treasure'),
    instantBite: 0.06 * L('bait_frenzy'),
    // merging
    mergeSeconds: 2 + 2 * L('merge_bonus'),
    xpMult: 1 + 0.25 * L('merge_xp'), // level-up reward multiplier
    skipChance: 0.005 * L('merge_lucky'),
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

export const TIER_RANGES = [[1, 12], [13, 25], [26, 39], [40, 55]];

export function tierIndex(level) {
  return level <= 12 ? 0 : level <= 25 ? 1 : level <= 39 ? 2 : 3;
}

/** Swim speed multiplier for a fish level: every level swims faster than the one before. */
export function levelSpeed(level) {
  return 1 + 0.045 * (level - 1);
}

// Income per second of a single swimming fish, before the school bonus / boosts.
export function fishIncome(level, mods) {
  return baseIncome(level) * mods.tierBonus[tierIndex(level)] * mods.incomeMult * mods.speedMult;
}

// Which fish are on the track: the ones the player tapped to send swimming.
export function swimmers(state, mods) {
  const list = [];
  for (let i = 0; i < mods.slots; i++) {
    const f = state.board[i];
    if (f && f.swim) list.push({ slot: i, fish: f });
  }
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

// The BUY button's fish improves by one level for every 5 player levels.
export const BUY_TIER = 5;
export function maxBuyLevel(state) {
  return Math.min(MAX_LEVEL - 1, 1 + Math.floor((state.highest - 1) / BUY_TIER));
}

export function fishPrice(state, level, mods) {
  const n = state.bought[level] || 0;
  return Math.ceil(basePrice(level) * Math.pow(1.07, n) * mods.discount);
}

// The level the big BUY button buys.
export function recommendedBuyLevel(state) {
  return maxBuyLevel(state);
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
  return Math.max(1, Math.min(state.highest, maxBuyLevel(state) + mods.hatchBonus));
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
