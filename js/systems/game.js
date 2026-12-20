// Game controller: owns the state and exposes every player action.
// Contains no DOM/canvas code so it can be unit-tested in Node.
import { MAX_LEVEL, fishByLevel, RARITIES } from '../data/fish.js';
import { UPGRADE_MAP } from '../data/upgrades.js';
import { ENV_MAP } from '../data/environments.js';
import { createState, normalizeState } from './state.js';
import {
  computeMods, incomePerSecond, fishPrice, maxBuyLevel, recommendedBuyLevel, upgradeInfo,
  spawnLevel, fishIncome, offlineEarnings, swimmers, BAITS,
} from './economy.js';
import { dropFish, placeFish, firstEmptySlot } from './merge.js';
import { FishingSession } from './fishing.js';
import {
  claimDaily, ensureMissions, missionProgress, ACHIEVEMENTS, achievementValue, DAILY_REWARDS,
} from './progression.js';
import { SaveSystem } from './save.js';

export class Game {
  constructor({ storage, now = () => Date.now(), rng = Math.random, fresh = false } = {}) {
    this.now = now;
    this.rng = rng;
    this.saves = new SaveSystem(storage);
    this.listeners = {};
    const loaded = fresh ? null : this.saves.load(now());
    this.state = loaded || createState(now());
    this.isNew = !loaded;
    this.fishing = new FishingSession((e, d) => this.onFishing(e, d), rng);
    this.holding = false;
    this.lastTap = 0;
    this.refresh();
    ensureMissions(this.state, now());
    this.offline = loaded ? this.computeOffline() : null;
    this.state.lastTick = now();
  }

  // ---------- events ----------
  on(name, fn) { (this.listeners[name] ||= []).push(fn); return this; }
  emit(name, data) { for (const fn of this.listeners[name] || []) fn(data); }

  // ---------- derived values ----------
  refresh() {
    this.mods = computeMods(this.state, this.now());
    this.income = incomePerSecond(this.state, this.mods);
    this.swimming = swimmers(this.state, this.mods);
  }

  get slots() { return this.mods.slots; }

  // ---------- fish helpers ----------
  discover(level, source) {
    const s = this.state;
    const first = !s.discovered.includes(level);
    if (first) s.discovered.push(level);
    const prev = s.highest;
    if (level > s.highest) { s.highest = level; s.playerLevel = level; }
    // Player level = best fish level. Each new level pays a reward.
    for (let l = prev + 1; l <= s.highest && prev >= 1; l++) {
      const pearls = 2 + Math.floor(l / 10);
      const coins = Math.floor(Math.max(100, this.income * 60) * this.mods.xpMult);
      s.pearls += pearls;
      this.addCoins(coins);
      const buyUp = (l - 1) % 5 === 0;
      this.emit('levelUp', { level: l, pearls, coins, buyLevel: buyUp ? maxBuyLevel(s) : 0 });
    }
    if (first) this.emit('discover', { level, source, fish: fishByLevel(level) });
    return first;
  }

  /** Tap a fish on the board: send it swimming, or call it back to the table. */
  toggleSwim(slot) {
    const f = this.state.board[slot];
    if (!f || slot >= this.slots) return { ok: false, reason: 'empty' };
    if (f.swim) {
      delete f.swim;
      this.refresh();
      this.emit('swim', { slot, fish: f, swimming: false });
      return { ok: true, swimming: false };
    }
    if (this.swimming.length >= this.mods.capacity) return { ok: false, reason: 'full' };
    f.swim = true;
    this.refresh();
    this.emit('swim', { slot, fish: f, swimming: true });
    return { ok: true, swimming: true };
  }

  /** Puts a fish on the board, or into the bucket when full. */
  addFish(level, source = 'gift') {
    level = Math.min(MAX_LEVEL, Math.max(1, level));
    const slot = placeFish(this.state, level, this.slots);
    if (slot < 0) this.state.bucket.push(level);
    this.discover(level, source);
    this.refresh();
    this.emit('fishAdded', { level, slot, source });
    return slot;
  }

  gainXp(amount) {
    this.state.xp += amount;
  }

  addCoins(n) {
    if (!(n > 0)) return;
    this.state.coins += n;
    this.state.stats.earned += n;
  }

  spend(n) {
    if (this.state.coins < n) return false;
    this.state.coins -= n;
    this.state.stats.spent += n;
    return true;
  }

  // ---------- actions ----------
  buyInfo(level = recommendedBuyLevel(this.state, this.mods)) {
    const price = fishPrice(this.state, level, this.mods);
    return { level, price, max: maxBuyLevel(this.state), affordable: this.state.coins >= price,
      full: firstEmptySlot(this.state, this.slots) < 0 };
  }

  buy(level) {
    const info = this.buyInfo(level);
    if (level > info.max) return { ok: false, reason: 'locked' };
    if (info.full) return { ok: false, reason: 'full' };
    if (!this.spend(info.price)) return { ok: false, reason: 'coins' };
    this.state.bought[info.level] = (this.state.bought[info.level] || 0) + 1;
    this.state.stats.bought++;
    const slot = this.addFish(info.level, 'buy');
    this.gainXp(1 + info.level * 0.5);
    this.emit('buy', { level: info.level, slot, price: info.price });
    return { ok: true, slot, level: info.level };
  }

  drop(from, to) {
    const res = dropFish(this.state, from, to, this.slots, this.mods, this.rng);
    if (res.type === 'merge') {
      const s = this.state;
      s.stats.merges++;
      const reward = Math.floor(fishIncome(res.level, this.mods) * this.mods.mergeSeconds * this.mods.boostMult);
      this.addCoins(reward);
      res.coins = reward;
      res.discovered = this.discover(res.level, 'merge');
      if (this.rng() < this.mods.pearlChance) { s.pearls++; res.pearl = true; }
      this.refresh();
      this.gainXp(2 + res.level * 1.5);
      this.emit('merge', res);
      if (this.rng() < this.mods.echoChance) {
        const lvl = spawnLevel(s, this.mods);
        const slot = this.addFish(lvl, 'echo');
        this.emit('echo', { level: lvl, slot });
      }
    } else if (res.type !== 'none') {
      this.refresh();
      this.emit('move', res);
    }
    return res;
  }

  /** Remove a fish (drag to trash). Gives a small refund. */
  sell(slot) {
    const f = this.state.board[slot];
    if (!f || slot >= this.slots) return 0;
    const count = this.state.board.slice(0, this.slots).filter(Boolean).length;
    if (count <= 1) return 0;
    this.state.board[slot] = null;
    const refund = Math.floor(fishPrice(this.state, Math.min(f.level, MAX_LEVEL - 4), this.mods) * 0.25);
    this.addCoins(refund);
    this.refresh();
    this.emit('sell', { slot, level: f.level, refund });
    return refund;
  }

  tapFish(level) {
    const t = this.now();
    if (t - this.lastTap < 80) return 0;
    this.lastTap = t;
    this.state.stats.taps++;
    const coins = Math.max(1, Math.floor(fishIncome(level, this.mods) * this.mods.tapSeconds * this.mods.boostMult));
    this.addCoins(coins);
    this.emit('tap', { level, coins });
    return coins;
  }

  buyUpgrade(id) {
    const info = upgradeInfo(this.state, id, this.now());
    if (info.maxed || info.locked) return { ok: false, reason: info.maxed ? 'maxed' : 'locked' };
    const s = this.state;
    if (info.currency === 'pearls') {
      if (s.pearls < info.cost) return { ok: false, reason: 'pearls' };
      s.pearls -= info.cost;
      const dur = info.def.duration * 1000 * this.mods.boostDuration;
      s.boosts[id] = Math.max(this.now(), s.boosts[id] || 0) + dur;
    } else {
      if (!this.spend(info.cost)) return { ok: false, reason: 'coins' };
      s.upgrades[id] = info.level + 1;
      s.stats.upgrades++;
      if (info.def.env) s.env = info.def.env;
    }
    this.refresh();
    // newly opened slots can take fish from the bucket
    this.flushBucket();
    this.gainXp(3 + info.level);
    this.emit('upgrade', { id, level: s.upgrades[id] || 0, def: info.def });
    return { ok: true };
  }

  setBait(id) {
    const b = BAITS[id];
    if (!b || (b.upgrade && !(this.state.upgrades[b.upgrade] > 0))) return false;
    this.state.bait = id;
    this.refresh();
    return true;
  }

  setEnv(id) {
    const e = ENV_MAP[id];
    if (!e || (e.upgrade && !(this.state.upgrades[e.upgrade] > 0))) return false;
    this.state.env = id;
    this.emit('env', id);
    return true;
  }

  // ---------- fishing ----------
  fishAction() {
    const f = this.fishing;
    if (f.phase === 'idle') {
      if (f.cast(this.state, this.mods)) { this.state.stats.casts++; return 'cast'; }
      return null;
    }
    if (f.tap()) return f.phase;
    return null;
  }

  setHolding(v) { this.holding = !!v; }

  onFishing(event, data) {
    const s = this.state;
    if (event === 'caught') {
      if (data.kind === 'fish') {
        s.stats.catches++;
        if (data.tier === 'legend') s.stats.legendary++;
        const count = this.rng() < this.mods.doubleChance ? 2 : 1;
        const slots = [];
        for (let i = 0; i < count; i++) slots.push(this.addFish(data.level, 'catch'));
        const rarity = RARITIES[fishByLevel(data.level).rarity];
        this.gainXp(3 + data.level * 2);
        this.emit('catch', { ...data, count, slots, fish: fishByLevel(data.level), rarity });
      } else {
        s.stats.treasures++;
        s.stats.catches++;
        const coins = data.seconds ? Math.max(50, Math.floor(this.income * data.seconds)) : 0;
        this.addCoins(coins);
        if (data.pearls) s.pearls += data.pearls;
        this.gainXp(4);
        this.emit('catch', { ...data, coins });
      }
    }
    if (event === 'snapped') s.stats.snapped++;
    if (event === 'escaped' || event === 'missed') s.stats.escaped++;
    this.emit('fishing', { event, data });
  }

  // ---------- rewards ----------
  claimDaily() {
    const r = claimDaily(this.state, this.now());
    if (!r) return null;
    if (r.coins) { r.coinsAmount = Math.max(r.coins * 5, Math.floor(this.income * r.coins)); this.addCoins(r.coinsAmount); }
    if (r.pearls) this.state.pearls += r.pearls;
    if (r.fish) { r.fishLevel = Math.max(1, maxBuyLevel(this.state)); this.addFish(r.fishLevel, 'daily'); }
    this.emit('reward', r);
    return r;
  }

  claimMission(i) {
    const m = this.state.daily.missions[i];
    if (!m || m.claimed || missionProgress(this.state, m) < m.target) return false;
    m.claimed = true;
    this.state.pearls += m.pearls;
    const coins = Math.max(200, Math.floor(this.income * 120));
    this.addCoins(coins);
    this.emit('reward', { pearls: m.pearls, coinsAmount: coins });
    return true;
  }

  claimAchievement(id) {
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a || this.state.achievements[id] || achievementValue(this.state, a) < a.target) return false;
    this.state.achievements[id] = 'claimed';
    this.state.pearls += a.pearls;
    this.emit('reward', { pearls: a.pearls });
    return true;
  }

  // ---------- offline ----------
  computeOffline() {
    const ms = this.now() - (this.state.lastSave || this.now());
    const r = offlineEarnings(this.state, this.mods, ms);
    return r.coins > 0 ? r : null;
  }

  collectOffline(double = false) {
    if (!this.offline) return 0;
    let coins = this.offline.coins;
    if (double) {
      if (this.state.pearls < 5) return 0;
      this.state.pearls -= 5;
      coins *= 2;
    }
    this.addCoins(coins);
    this.offline = null;
    this.save();
    return coins;
  }

  // ---------- loop ----------
  flushBucket() {
    const s = this.state;
    let moved = false;
    while (s.bucket.length && firstEmptySlot(s, this.slots) >= 0) {
      const level = s.bucket.shift();
      const slot = placeFish(s, level, this.slots);
      this.emit('fishAdded', { level, slot, source: 'bucket' });
      moved = true;
    }
    if (moved) this.refresh();
  }

  tick(dt) {
    dt = Math.min(Math.max(dt, 0), 1);
    const s = this.state;
    const t = this.now();
    // boosts expiring / starting changes income
    if (!this._lastRefresh || t - this._lastRefresh > 1000) { this._lastRefresh = t; this.refresh(); }
    this.addCoins(this.income * dt);
    // free fish spawner
    s.spawnTimer += dt;
    if (s.spawnTimer >= this.mods.spawnInterval) {
      if (s.bucket.length < 6) {
        s.spawnTimer = 0;
        this.addFish(spawnLevel(s, this.mods), 'spawn');
      } else s.spawnTimer = this.mods.spawnInterval;
    }
    this.flushBucket();
    this.fishing.update(dt, this.holding);
    s.lastTick = t;
    ensureMissions(s, t);
  }

  save() { return this.saves.save(this.state, this.now()); }

  /** Replace the whole game with another saved state (e.g. a newer copy from the account save). */
  loadState(raw) {
    this.state = normalizeState(raw, this.now());
    this.fishing.reset();
    this.holding = false;
    this.refresh();
    ensureMissions(this.state, this.now());
    this.offline = this.computeOffline();
    this.state.lastTick = this.now();
    this.saves.save(this.state, this.state.lastSave);
    this.emit('loaded');
  }

  reset() {
    this.saves.clear();
    this.state = createState(this.now());
    this.fishing.reset();
    this.offline = null;
    this.refresh();
    ensureMissions(this.state, this.now());
    this.save();
    this.emit('reset');
  }
}

export { DAILY_REWARDS };
