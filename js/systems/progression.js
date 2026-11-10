// Player XP/levels, daily login, daily missions and achievements.
import { xpForLevel } from './economy.js';

export function dayKey(now = Date.now()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function prevDayKey(now) {
  return dayKey(now - 24 * 3600 * 1000);
}

/** Adds XP, returns number of level-ups. */
export function addXp(state, amount) {
  state.xp += amount;
  let ups = 0;
  while (state.xp >= xpForLevel(state.playerLevel)) {
    state.xp -= xpForLevel(state.playerLevel);
    state.playerLevel++;
    ups++;
  }
  return ups;
}

// ---------- Daily login ----------
// Reward table for a 7-day streak (coins are in "seconds of income", min floor applied).
export const DAILY_REWARDS = [
  { coins: 120 }, { pearls: 3 }, { coins: 300 }, { pearls: 5 }, { fish: 1 }, { coins: 600 }, { pearls: 15 },
];

export function dailyStatus(state, now = Date.now()) {
  const today = dayKey(now);
  const canClaim = state.daily.lastClaimDay !== today;
  let streak = state.daily.streak || 0;
  if (canClaim && state.daily.lastClaimDay !== prevDayKey(now)) streak = 0;
  return { canClaim, dayIndex: canClaim ? streak % 7 : (Math.max(0, streak - 1)) % 7, streak };
}

export function claimDaily(state, now = Date.now()) {
  const st = dailyStatus(state, now);
  if (!st.canClaim) return null;
  state.daily.streak = st.streak + 1;
  state.daily.lastClaimDay = dayKey(now);
  return { ...DAILY_REWARDS[st.dayIndex], day: st.dayIndex };
}

// ---------- Daily missions ----------
const MISSION_TYPES = [
  { type: 'merges', text: (n) => `Merge ${n} fish`, target: (p) => 10 + p * 2 },
  { type: 'catches', text: (n) => `Catch ${n} fish`, target: (p) => 3 + Math.floor(p / 3) },
  { type: 'bought', text: (n) => `Buy ${n} fish`, target: (p) => 10 + p * 2 },
  { type: 'upgrades', text: (n) => `Buy ${n} upgrades`, target: (p) => 3 + Math.floor(p / 5) },
  { type: 'taps', text: (n) => `Tap swimming fish ${n} times`, target: () => 30 },
  { type: 'casts', text: (n) => `Cast your rod ${n} times`, target: (p) => 5 + Math.floor(p / 3) },
];

function seeded(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

export function ensureMissions(state, now = Date.now()) {
  const today = dayKey(now);
  if (state.daily.missionDay === today && state.daily.missions.length) return false;
  const rng = seeded(today);
  const pool = MISSION_TYPES.slice();
  const missions = [];
  for (let i = 0; i < 3; i++) {
    const t = pool.splice(Math.floor(rng() * pool.length), 1)[0];
    const target = t.target(state.playerLevel);
    missions.push({ type: t.type, target, base: state.stats[t.type] || 0, claimed: false, pearls: 3 + i, text: t.text(target) });
  }
  state.daily.missionDay = today;
  state.daily.missions = missions;
  return true;
}

export function missionProgress(state, m) {
  return Math.min(m.target, (state.stats[m.type] || 0) - m.base);
}

// ---------- Achievements ----------
const A = [];
const tiers = (id, stat, label, list) => list.forEach(([n, pearls]) =>
  A.push({ id: `${id}_${n}`, stat, target: n, pearls, text: label(n) }));
tiers('merge', 'merges', (n) => `Merge ${n} fish`, [[10, 3], [100, 5], [500, 10], [2000, 20], [10000, 40]]);
tiers('catch', 'catches', (n) => `Catch ${n} fish`, [[5, 3], [50, 5], [250, 10], [1000, 25]]);
tiers('highest', 'highest', (n) => `Discover a Lv ${n} fish`, [[5, 3], [10, 5], [15, 8], [20, 10], [25, 12], [30, 15], [35, 20], [40, 25], [45, 50]]);
tiers('legend', 'legendary', (n) => `Land ${n} legendary catch${n > 1 ? 'es' : ''}`, [[1, 5], [10, 15], [50, 30]]);
tiers('treasure', 'treasures', (n) => `Fish up ${n} treasures`, [[10, 5], [100, 15]]);
tiers('upgrade', 'upgrades', (n) => `Buy ${n} upgrades`, [[10, 3], [50, 8], [150, 15], [300, 30]]);
tiers('plevel', 'playerLevel', (n) => `Reach player level ${n}`, [[10, 5], [25, 10], [50, 25]]);
tiers('buy', 'bought', (n) => `Buy ${n} fish`, [[50, 3], [500, 10]]);
tiers('tap', 'taps', (n) => `Tap swimming fish ${n} times`, [[100, 3], [1000, 10]]);
export const ACHIEVEMENTS = A;

export function achievementValue(state, a) {
  if (a.stat === 'highest') return state.highest;
  if (a.stat === 'playerLevel') return state.playerLevel;
  return state.stats[a.stat] || 0;
}

export function claimableAchievements(state) {
  return ACHIEVEMENTS.filter((a) => !state.achievements[a.id] && achievementValue(state, a) >= a.target);
}

export function claimableMissions(state) {
  return state.daily.missions.filter((m) => !m.claimed && missionProgress(state, m) >= m.target);
}
