// Game state shape + factory. Everything here is plain JSON so it can be saved.
import { MAX_LEVEL } from '../data/fish.js';

export const SAVE_VERSION = 2;
export const MAX_SLOTS = 20;
export const BASE_SLOTS = 12;
export const BASE_CAPACITY = 6;
export const GRID_COLS = 4;

export function createState(now = Date.now()) {
  return {
    version: SAVE_VERSION,
    coins: 80,
    pearls: 5,
    board: new Array(MAX_SLOTS).fill(null), // { id, level } | null
    nextId: 1,
    bucket: [], // fish levels waiting for a free slot
    highest: 1,
    discovered: [], // levels discovered
    bought: {}, // level -> purchases count (price escalation)
    upgrades: {}, // id -> level
    boosts: {}, // id -> end time (ms)
    xp: 0,
    playerLevel: 1,
    bait: 'worm',
    env: 'lagoon',
    spawnTimer: 0,
    stats: {
      merges: 0, catches: 0, bought: 0, taps: 0, upgrades: 0, earned: 0,
      casts: 0, treasures: 0, legendary: 0, snapped: 0, escaped: 0, spent: 0,
    },
    daily: { lastClaimDay: null, streak: 0, missionDay: null, missions: [] },
    achievements: {}, // id -> 'claimed'
    settings: { sound: true, music: true, vibrate: true },
    tutorial: 0, // step index, -1 = done
    created: now,
    lastSave: now,
    lastTick: now,
  };
}

// Repair / migrate a loaded save so missing fields never crash the game.
export function normalizeState(raw, now = Date.now()) {
  const base = createState(now);
  if (!raw || typeof raw !== 'object') return base;
  const s = { ...base, ...raw };
  s.stats = { ...base.stats, ...(raw.stats || {}) };
  s.daily = { ...base.daily, ...(raw.daily || {}) };
  s.settings = { ...base.settings, ...(raw.settings || {}) };
  s.upgrades = { ...(raw.upgrades || {}) };
  s.boosts = { ...(raw.boosts || {}) };
  s.bought = { ...(raw.bought || {}) };
  s.achievements = { ...(raw.achievements || {}) };
  const board = Array.isArray(raw.board) ? raw.board.slice(0, MAX_SLOTS) : [];
  while (board.length < MAX_SLOTS) board.push(null);
  s.board = board.map((f) => (f && Number.isFinite(f.level) && f.level >= 1 && f.level <= MAX_LEVEL ? { id: f.id, level: f.level, ...(f.swim ? { swim: true } : {}) } : null));
  let maxId = 0;
  for (const f of s.board) if (f && Number.isFinite(f.id)) maxId = Math.max(maxId, f.id);
  s.nextId = Math.max(Number(raw.nextId) || 1, maxId + 1);
  for (const f of s.board) if (f && !Number.isFinite(f.id)) f.id = s.nextId++;
  s.bucket = Array.isArray(raw.bucket) ? raw.bucket.filter((l) => l >= 1 && l <= MAX_LEVEL) : [];
  s.discovered = Array.isArray(raw.discovered) ? raw.discovered.filter((l) => l >= 1 && l <= MAX_LEVEL) : [];
  for (const k of ['coins', 'pearls', 'xp']) if (!Number.isFinite(s[k]) || s[k] < 0) s[k] = base[k];
  if (!Number.isFinite(s.highest) || s.highest < 1) s.highest = 1;
  s.highest = Math.min(MAX_LEVEL, Math.max(s.highest, ...s.board.filter(Boolean).map((f) => f.level), 1));
  s.playerLevel = s.highest;
  if ((raw.version || 1) < 2) {
    const best = s.board.map((f, i) => ({ f, i })).filter((x) => x.f).sort((x, y) => y.f.level - x.f.level).slice(0, BASE_CAPACITY + ((s.upgrades.aq_capacity) || 0));
    for (const x of best) x.f.swim = true;
    s.version = SAVE_VERSION;
  }
  return s;
}
