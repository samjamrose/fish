import test from 'node:test';
import assert from 'node:assert/strict';
import { FishingSession, catchTable, rollCatch, catchWindow } from '../js/systems/fishing.js';
import { computeMods } from '../js/systems/economy.js';
import { createState } from '../js/systems/state.js';
import { makeGame } from './helpers.js';

const run = (f, secs, holding = false, dt = 1 / 60) => { for (let t = 0; t < secs; t += dt) f.update(dt, holding); };

test('catch table probabilities sum to 1', () => {
  for (const H of [1, 5, 12, 30, 55]) {
    const s = createState(0); s.highest = H;
    for (const bait of ['worm', 'shrimp', 'squid', 'golden']) {
      s.bait = bait;
      const t = catchTable(s, computeMods(s, 0));
      const sum = t.reduce((a, r) => a + r.p, 0);
      assert.ok(Math.abs(sum - 1) < 1e-9, `H${H} ${bait}: ${sum}`);
      for (const r of t) if (r.kind === 'fish') assert.ok(r.level >= 1 && r.level <= 55);
    }
  }
});

test('rare-chance upgrades and squid bait increase rare odds', () => {
  const s = createState(0); s.highest = 15;
  const rareP = (st) => catchTable(st, computeMods(st, 0)).filter((r) => r.level >= 13).reduce((a, r) => a + r.p, 0);
  const base = rareP(s);
  s.upgrades.rod_line = 5;
  const up = rareP(s);
  assert.ok(up > base);
  s.upgrades.bait_squid = 1; s.bait = 'squid';
  assert.ok(rareP(s) > up);
});

test('catches never exceed your level, and higher levels catch better fish', () => {
  for (const H of [1, 3, 10, 25, 55]) {
    const s = createState(0); s.highest = H;
    const mods = computeMods(s, 0);
    let seed = 1;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 2000; i++) { const c = rollCatch(s, mods, rng); if (c.kind === 'fish') assert.ok(c.level <= H && c.level >= 1, `H${H}: ${c.level}`); }
    const top = rollCatch(s, mods, () => 0.0001);
    assert.equal(top.level, H);
    assert.equal(top.tier, 'legend');
  }
  const avg = (H) => { const s = createState(0); s.highest = H; return catchTable(s, computeMods(s, 0)).filter((r) => r.kind === 'fish').reduce((a, r) => a + r.p * r.level, 0); };
  assert.ok(avg(30) > avg(20) && avg(20) > avg(10));
});

test('master angler moves typical catches closer to your level', () => {
  const s = createState(0); s.highest = 20;
  const a = catchWindow(s, computeMods(s, 0)).mode;
  s.upgrades.rod_quality = 4;
  assert.equal(catchWindow(s, computeMods(s, 0)).mode, a - 1);
  assert.equal(catchWindow(s, computeMods(s, 0)).hi, 20);
});

test('full fishing cycle: cast → wait → bite → hook → reel → caught', () => {
  const s = createState(0); s.highest = 3;
  const events = [];
  const f = new FishingSession((e) => events.push(e), () => 0.5);
  const mods = computeMods(s, 0);
  assert.ok(f.cast(s, mods));
  assert.equal(f.cast(s, mods), false, 'cannot cast twice');
  run(f, 1.0);
  assert.equal(f.phase, 'wait');
  run(f, 10);
  assert.ok(events.includes('bite'));
  assert.equal(f.phase, 'missed' === f.result ? 'result' : f.phase);
  // retry and hook in time
  run(f, 2); assert.equal(f.phase, 'idle');
  f.cast(s, mods);
  while (f.phase !== 'bite') f.update(1 / 60, false);
  assert.ok(f.tap());
  assert.equal(f.phase, 'reel');
  // smart reeling: hold while tension low
  for (let i = 0; i < 60 * 30 && f.phase === 'reel'; i++) f.update(1 / 60, f.tension < 0.6);
  assert.equal(f.result, 'caught');
});

test('holding the reel forever snaps the line on a strong fish', () => {
  const s = createState(0); s.highest = 3;
  const f = new FishingSession(() => {}, () => 0.5);
  f.cast(s, computeMods(s, 0));
  f.catch.power = 1.6;
  while (f.phase !== 'bite') f.update(1 / 60, false);
  f.tap();
  for (let i = 0; i < 600 && f.phase === 'reel'; i++) f.update(1 / 60, true);
  assert.equal(f.result, 'snapped');
});

test('auto-hook and strength upgrades help', () => {
  const s = createState(0); s.highest = 10; s.upgrades.rod_auto = 1;
  const f = new FishingSession(() => {}, () => 0.5);
  f.cast(s, computeMods(s, 0));
  while (f.phase === 'cast' || f.phase === 'wait') f.update(1 / 60, false);
  assert.equal(f.phase, 'reel');
  const m0 = computeMods(createState(0), 0);
  s.upgrades.rod_strength = 5; s.upgrades.rod_reel = 5; s.upgrades.bait_scent = 5; s.upgrades.rod_cast = 5;
  const m1 = computeMods(s, 0);
  assert.ok(m1.tensionMult < m0.tensionMult && m1.reelMult > m0.reelMult && m1.biteMult < m0.biteMult && m1.castMult < m0.castMult);
});

test('caught fish land on the board, or the bucket when it is full', () => {
  const { game } = makeGame({ fresh: true, rng: () => 0.5 });
  game.onFishing('caught', { kind: 'fish', level: 2, tier: 'normal', power: 0.6 });
  assert.equal(game.state.board.filter(Boolean).length, 1);
  assert.equal(game.state.stats.catches, 1);
  for (let i = 0; i < 12; i++) game.state.board[i] = { id: 100 + i, level: (i % 5) + 1 };
  game.onFishing('caught', { kind: 'fish', level: 3, tier: 'normal', power: 0.6 });
  assert.deepEqual(game.state.bucket, [3]);
  game.state.board[0] = null;
  game.tick(0.016);
  assert.equal(game.state.bucket.length, 0);
  assert.equal(game.state.board[0].level, 3);
});

test('treasure catches pay coins or pearls', () => {
  const { game } = makeGame({ fresh: true });
  const c = game.state.coins, p = game.state.pearls;
  game.onFishing('caught', { kind: 'treasure', reward: 'chest', seconds: 120, pearls: 3 });
  assert.ok(game.state.coins > c);
  assert.equal(game.state.pearls, p + 3);
});

test('your own top level is a rare catch at every level', () => {
  for (let H = 2; H <= 55; H++) {
    const s = createState(0); s.highest = H;
    const top = catchTable(s, computeMods(s, 0)).find((r) => r.level === H);
    assert.ok(top.p < 0.06, `H${H}: top-level chance ${(top.p * 100).toFixed(1)}%`);
  }
});
