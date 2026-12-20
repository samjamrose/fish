import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudSave, progressSignature, newerState } from '../js/systems/cloud.js';
import { makeGame } from './helpers.js';

function fakeClaude({ stored = null, fromCacheEmpty = false, failGet = 0 } = {}) {
  const docs = new Map();
  if (stored) docs.set('data/users/u1/game', stored);
  const log = { sets: 0, gets: 0, paths: [] };
  let fails = failGet;
  const db = {
    doc(path) {
      log.paths.push(path);
      return {
        async get() {
          log.gets++;
          if (fails-- > 0) throw { code: 'unavailable' };
          const d = docs.get(path);
          return { exists: !!d, data: () => d, metadata: { fromCache: !d && fromCacheEmpty && log.gets === 1, hasPendingWrites: false } };
        },
        async set(body) { log.sets++; docs.set(path, body); },
      };
    },
  };
  const user = { async id() { return 'u1'; } };
  globalThis.window = { claude: { use: async (n) => (n === 'db' ? db : n === 'user' ? user : null) } };
  return { docs, log };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('newer copy wins', () => {
  assert.equal(newerState({ lastSave: 5 }, { lastSave: 9 }), 'cloud');
  assert.equal(newerState({ lastSave: 9 }, { lastSave: 5 }), 'local');
  assert.equal(newerState({ lastSave: 9 }, null), 'local');
});

test('signature ignores coins ticking up but sees real progress', () => {
  const { game } = makeGame({ fresh: true });
  const a = progressSignature(game.state);
  game.state.coins += 500; game.state.lastTick += 10;
  assert.equal(progressSignature(game.state), a);
  game.state.board[0] = { id: 1, level: 2 };
  assert.notEqual(progressSignature(game.state), a);
});

test('restores a newer save from the account', async () => {
  const { game, clock } = makeGame({ fresh: true });
  const other = makeGame({ fresh: true }).game;
  other.state.highest = 9; other.state.board[0] = { id: 5, level: 9, swim: true };
  other.state.lastSave = clock.now() + 60000;
  fakeClaude({ stored: { save: JSON.stringify(other.state), savedAt: other.state.lastSave } });
  let restored = null;
  const cloud = new CloudSave(game, { onRestore: (raw) => { restored = raw; game.loadState(raw); } });
  await cloud.start();
  assert.ok(restored);
  assert.equal(game.state.highest, 9);
  assert.equal(game.state.board[0].level, 9);
  assert.equal(cloud.status, 'on');
});

test('uploads device progress when the account copy is older or missing, one write at a time', async () => {
  const { game } = makeGame({ fresh: true });
  game.state.coins = 1000; game.buy(1);
  const { docs, log } = fakeClaude();
  const cloud = new CloudSave(game);
  await cloud.start();
  await flush();
  assert.equal(log.paths[0], 'data/users/u1/game');
  assert.equal(log.sets, 1);
  assert.equal(JSON.parse(docs.get('data/users/u1/game').save).board.filter(Boolean).length, 1);
  await cloud.push();
  assert.equal(log.sets, 1, 'nothing changed, nothing written');
  game.buy(1);
  const p1 = cloud.push(); const p2 = cloud.push();
  await p1; await p2; await new Promise((r) => setTimeout(r, 1100));
  assert.ok(log.sets >= 2 && log.sets <= 3);
});

test('never writes before a confirmed read', async () => {
  const { game } = makeGame({ fresh: true });
  game.state.coins = 1000; game.buy(1);
  const { log } = fakeClaude({ fromCacheEmpty: true });
  const cloud = new CloudSave(game);
  await cloud.start();
  assert.equal(cloud.ready, false);
  await cloud.push(true);
  assert.equal(log.sets, 0);
});

test('a brand-new player does not upload starter data on load', async () => {
  const { game } = makeGame({ fresh: true });
  const { log } = fakeClaude();
  const cloud = new CloudSave(game);
  await cloud.start();
  assert.equal(cloud.ready, true);
  assert.equal(log.sets, 0);
});

test('outside a Claude viewer it stays device-only', async () => {
  delete globalThis.window;
  const { game } = makeGame({ fresh: true });
  const cloud = new CloudSave(game);
  await cloud.start();
  assert.equal(cloud.status, 'device');
  assert.equal(cloud.ready, false);
});
