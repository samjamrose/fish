import test from 'node:test';
import assert from 'node:assert/strict';
import { FISH, MAX_LEVEL, baseIncome } from '../js/data/fish.js';
import { UPGRADES, upgradeCost } from '../js/data/upgrades.js';
import { createState, normalizeState } from '../js/systems/state.js';
import { computeMods, incomePerSecond, fishPrice, swimmers, offlineEarnings } from '../js/systems/economy.js';
import { dropFish } from '../js/systems/merge.js';
import { makeGame, MemStorage } from './helpers.js';
import { Game } from '../js/systems/game.js';

test('has 55 unique species and 40+ upgrades', () => {
  assert.equal(FISH.length, 55);
  assert.equal(new Set(FISH.map((f) => f.id)).size, 55);
  assert.ok(FISH.filter((f) => f.rarity === 'ancient').length >= 8);
  assert.ok(FISH.filter((f) => f.rarity === 'mythic').length >= 8);
  assert.ok(UPGRADES.length >= 40, `upgrades: ${UPGRADES.length}`);
  assert.equal(new Set(UPGRADES.map((u) => u.id)).size, UPGRADES.length);
});

test('upgrade costs increase with level', () => {
  for (const u of UPGRADES) {
    if (u.boost) { assert.ok(u.pearls > 0); continue; }
    for (let l = 1; l < u.max; l++) assert.ok(upgradeCost(u, l) >= upgradeCost(u, l - 1), u.id);
    assert.ok(typeof u.desc(1) === 'string');
  }
});

test('identical fish merge into the next level', () => {
  const s = createState(0);
  s.board[0] = { id: 1, level: 3 };
  s.board[1] = { id: 2, level: 3 };
  s.nextId = 3;
  const r = dropFish(s, 0, 1, 12, computeMods(s, 0), () => 0.99);
  assert.equal(r.type, 'merge');
  assert.equal(s.board[0], null);
  assert.equal(s.board[1].level, 4);
});

test('different fish swap and empty slot moves', () => {
  const s = createState(0);
  s.board[0] = { id: 1, level: 3 };
  s.board[1] = { id: 2, level: 5 };
  assert.equal(dropFish(s, 0, 1, 12, null).type, 'swap');
  assert.equal(s.board[0].level, 5);
  assert.equal(dropFish(s, 0, 7, 12, null).type, 'move');
  assert.equal(s.board[7].level, 5);
  assert.equal(s.board[0], null);
});

test('max level fish do not merge', () => {
  const s = createState(0);
  s.board[0] = { id: 1, level: MAX_LEVEL };
  s.board[1] = { id: 2, level: MAX_LEVEL };
  assert.equal(dropFish(s, 0, 1, 12, null).type, 'swap');
});

test('buying fish costs coins, escalates price, fills board', () => {
  const { game } = makeGame({ fresh: true });
  const p1 = game.buyInfo(1).price;
  const before = game.state.coins;
  assert.ok(game.buy(1).ok);
  assert.equal(game.state.coins, before - p1);
  assert.ok(game.buyInfo(1).price > p1);
  game.state.coins = 1e9;
  for (let i = 0; i < 20; i++) game.buy(1);
  assert.equal(game.state.board.slice(0, 12).filter(Boolean).length, 12);
  assert.equal(game.buy(1).reason, 'full');
});

test('merging via game discovers new species and pays reward', () => {
  const { game } = makeGame({ fresh: true });
  game.state.coins = 1000;
  game.buy(1); game.buy(1);
  const found = [];
  game.on('discover', (d) => found.push(d.level));
  const coins = game.state.coins;
  const r = game.drop(0, 1);
  assert.equal(r.type, 'merge');
  assert.deepEqual(found, [2]);
  assert.equal(game.state.highest, 2);
  assert.ok(game.state.coins > coins);
  assert.equal(game.state.stats.merges, 1);
});

test('passive income equals sum of swimming fish incomes', () => {
  const { game } = makeGame({ fresh: true });
  game.state.board[0] = { id: 1, level: 1, swim: true };
  game.state.board[1] = { id: 2, level: 4, swim: true };
  game.state.board[2] = { id: 3, level: 9 };
  game.refresh();
  assert.ok(Math.abs(game.income - (baseIncome(1) + baseIncome(4))) < 1e-9, 'resting fish earn nothing');
  const c = game.state.coins;
  game.tick(1);
  assert.ok(Math.abs(game.state.coins - c - game.income) < 1e-6);
});

test('player chooses who swims: tap to send, tap again to recall, capacity enforced', () => {
  const { game } = makeGame({ fresh: true });
  for (let i = 0; i < 10; i++) game.state.board[i] = { id: i + 1, level: i + 1 };
  game.refresh();
  assert.equal(game.swimming.length, 0);
  for (let i = 0; i < 6; i++) assert.ok(game.toggleSwim(i).ok);
  assert.equal(game.swimming.length, 6);
  assert.equal(game.toggleSwim(7).reason, 'full');
  assert.equal(game.toggleSwim(2).swimming, false);
  assert.ok(!game.state.board[2].swim);
  assert.ok(game.toggleSwim(7).ok);
  assert.deepEqual(swimmers(game.state, game.mods).map((x) => x.slot), [0, 1, 3, 4, 5, 7]);
  game.state.upgrades.aq_capacity = 2; game.refresh();
  assert.ok(game.toggleSwim(8).ok);
});

test('merging keeps the result swimming if a parent swam', () => {
  const { game } = makeGame({ fresh: true });
  game.state.board[0] = { id: 1, level: 3, swim: true };
  game.state.board[1] = { id: 2, level: 3 };
  game.refresh();
  game.drop(1, 0);
  assert.equal(game.state.board[0].level, 4);
  assert.ok(game.state.board[0].swim);
  assert.equal(game.swimming.length, 1);
});

test('higher level fish swim faster', async () => {
  const { levelSpeed } = await import('../js/systems/economy.js');
  for (let l = 2; l <= 55; l++) assert.ok(levelSpeed(l) > levelSpeed(l - 1));
});

test('buy button fish improves every 5 levels', async () => {
  const { maxBuyLevel } = await import('../js/systems/economy.js');
  const s = createState(0);
  const at = (h) => { s.highest = h; return maxBuyLevel(s); };
  assert.equal(at(1), 1); assert.equal(at(5), 1); assert.equal(at(6), 2); assert.equal(at(10), 2); assert.equal(at(11), 3); assert.equal(at(55), 11);
});

test('income upgrades increase income', () => {
  const s = createState(0);
  s.board[0] = { id: 1, level: 5, swim: true };
  const base = incomePerSecond(s, computeMods(s, 0));
  s.upgrades.nutrients = 3;
  const up = incomePerSecond(s, computeMods(s, 0));
  assert.ok(Math.abs(up / base - 1.3) < 1e-9);
  s.upgrades.aq_speed = 2;
  assert.ok(incomePerSecond(s, computeMods(s, 0)) > up);
});

test('every coin upgrade can be bought and changes mods or state', () => {
  for (const u of UPGRADES) {
    const { game } = makeGame({ fresh: true });
    game.state.highest = 45;
    game.state.coins = 1e30;
    game.state.pearls = 1000;
    const before = JSON.stringify(game.mods);
    const r = game.buyUpgrade(u.id);
    assert.ok(r.ok, `${u.id}: ${r.reason}`);
    const after = JSON.stringify(game.mods);
    const baitId = { bait_shrimp: 'shrimp', bait_squid: 'squid', bait_golden: 'golden' }[u.id];
    const changed = before !== after || (u.env && game.state.env === u.env) || u.id === 'boost_duration'
      || (baitId && game.setBait(baitId) && game.state.bait === baitId);
    assert.ok(changed, `upgrade ${u.id} had no effect`);
  }
});

test('locked and maxed upgrades cannot be bought', () => {
  const { game } = makeGame({ fresh: true });
  game.state.coins = 1e30;
  assert.equal(game.buyUpgrade('tier4').reason, 'locked');
  assert.ok(game.buyUpgrade('rod_auto').reason === 'locked');
  game.state.highest = 10;
  assert.ok(game.buyUpgrade('rod_auto').ok);
  assert.equal(game.buyUpgrade('rod_auto').reason, 'maxed');
});

test('boosts multiply income and expire', () => {
  const { game, clock } = makeGame({ fresh: true });
  game.state.board[0] = { id: 1, level: 3, swim: true };
  game.state.pearls = 100;
  game.refresh();
  const base = game.income;
  assert.ok(game.buyUpgrade('boost_double').ok);
  assert.ok(Math.abs(game.income - base * 2) < 1e-9);
  clock.advance(301 * 1000);
  game.tick(0.016);
  assert.ok(Math.abs(game.income - base) < 1e-9);
});

test('price discount upgrade lowers prices', () => {
  const s = createState(0);
  const p = fishPrice(s, 3, computeMods(s, 0));
  s.upgrades.merge_discount = 5;
  assert.ok(fishPrice(s, 3, computeMods(s, 0)) < p);
});

test('save and restore round-trips the game', () => {
  const storage = new MemStorage();
  const { game, clock } = makeGame({ storage, fresh: true });
  game.state.coins = 5000;
  game.buy(1); game.buy(1); game.drop(0, 1);
  game.state.upgrades.nutrients = 2;
  game.save();
  clock.advance(1000);
  const g2 = new Game({ storage, now: clock.now });
  assert.equal(g2.isNew, false);
  assert.equal(g2.state.board[1].level, 2);
  assert.equal(g2.state.upgrades.nutrients, 2);
  assert.equal(Math.round(g2.state.coins), Math.round(game.state.coins));
  assert.ok(g2.state.discovered.includes(2));
});

test('corrupt saves fall back safely', () => {
  const storage = new MemStorage();
  storage.setItem('fishmerge.save.v1', '{not json');
  const g = new Game({ storage });
  assert.equal(g.isNew, true);
  const s = normalizeState({ board: [{ level: 99 }, { level: 2 }], coins: -5 }, 0);
  assert.equal(s.board[0], null);
  assert.equal(s.board[1].level, 2);
  assert.ok(s.coins >= 0);
  assert.equal(s.board.length, 20);
});

test('offline earnings are capped and rate-limited', () => {
  const storage = new MemStorage();
  const { game, clock } = makeGame({ storage, fresh: true });
  game.state.board[0] = { id: 1, level: 5, swim: true };
  game.refresh();
  const ips = game.income;
  game.save();
  clock.advance(10 * 3600 * 1000);
  const g2 = new Game({ storage, now: clock.now });
  assert.ok(g2.offline);
  assert.equal(g2.offline.seconds, 2 * 3600);
  assert.equal(g2.offline.coins, Math.floor(ips * 7200 * 0.4));
  const c = g2.state.coins;
  g2.collectOffline();
  assert.equal(g2.state.coins, c + g2.offline?.coins || c + Math.floor(ips * 7200 * 0.4));
  const s = createState(0);
  assert.equal(offlineEarnings(s, computeMods(s, 0), 30 * 1000).coins, 0);
});

test('daily rewards, missions and achievements pay out once', async () => {
  const { claimableAchievements } = await import('../js/systems/progression.js');
  const { game, clock } = makeGame({ fresh: true });
  const p0 = game.state.pearls;
  assert.ok(game.claimDaily());
  assert.equal(game.claimDaily(), null);
  clock.advance(24 * 3600 * 1000);
  assert.ok(game.claimDaily());
  assert.equal(game.state.daily.streak, 2);
  clock.advance(3 * 24 * 3600 * 1000);
  game.claimDaily();
  assert.equal(game.state.daily.streak, 1, 'streak resets after a missed day');
  assert.ok(game.state.pearls > p0);
  game.tick(0.01);
  assert.equal(game.state.daily.missions.length, 3);
  const m = game.state.daily.missions[0];
  game.state.stats[m.type] += m.target;
  assert.ok(game.claimMission(0));
  assert.equal(game.claimMission(0), false);
  game.state.stats.merges = 10;
  assert.ok(claimableAchievements(game.state).some((a) => a.id === 'merge_10'));
  assert.ok(game.claimAchievement('merge_10'));
  assert.equal(game.claimAchievement('merge_10'), false);
});

test('player level is the best fish level and each new level pays a reward', () => {
  const { game } = makeGame({ fresh: true });
  const ups = [];
  game.on('levelUp', (d) => ups.push(d));
  const p0 = game.state.pearls;
  game.state.board[0] = { id: 1, level: 5 }; game.state.board[1] = { id: 2, level: 5 };
  game.state.highest = 5;
  game.drop(0, 1);
  assert.equal(game.state.highest, 6);
  assert.equal(game.state.playerLevel, 6);
  assert.equal(ups.length, 1);
  assert.equal(ups[0].buyLevel, 2, 'level 6 upgrades the buy fish');
  assert.ok(game.state.pearls > p0);
});

test('old saves are migrated: best fish keep swimming', () => {
  const s = normalizeState({ version: 1, board: [{ id: 1, level: 2 }, { id: 2, level: 7 }] }, 0);
  assert.ok(s.board[0].swim && s.board[1].swim);
  assert.equal(s.version, 2);
});

test('free fish spawner delivers fish over time', () => {
  const { game } = makeGame({ fresh: true });
  for (let i = 0; i < 46; i++) game.tick(1);
  assert.equal(game.state.board.filter(Boolean).length, 1);
});

test('a save from the current version loads back unchanged (updates must not lose progress)', () => {
  const { game } = makeGame({ fresh: true });
  const s = game.state;
  s.coins = 123456; s.pearls = 42; s.highest = 23; s.discovered = [1, 2, 3, 23];
  s.board[0] = { id: 7, level: 23, swim: true }; s.board[5] = { id: 9, level: 4 };
  s.upgrades = { nutrients: 4, aq_slots: 2, rod_auto: 1 }; s.bucket = [3];
  s.stats.merges = 99; s.tutorial = -1; s.env = 'lagoon';
  const loaded = normalizeState(JSON.parse(JSON.stringify(s)), Date.now());
  for (const k of ['coins', 'pearls', 'highest', 'discovered', 'board', 'upgrades', 'bucket', 'stats', 'tutorial', 'env', 'daily', 'achievements', 'settings']) {
    assert.deepEqual(loaded[k], s[k], k);
  }
});
