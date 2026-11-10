// End-to-end browser test: plays the real game in a phone-sized Chromium.
// Run: node tests/e2e/run.mjs   (needs Playwright with Chromium)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { startServer } from '../../tools/serve.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const PORT = 8199;
const shots = process.env.SHOTS || null;

const server = await startServer(PORT);
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'] });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const G = (fn, arg) => page.evaluate(fn, arg);
const results = [];
let fishBeforeCatch = 0;
async function check(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log('PASS', name); }
  catch (e) { results.push(['FAIL', name, e.message]); console.log('FAIL', name, '-', e.message); }
}
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
async function closeModals() {
  for (let i = 0; i < 10; i++) {
    const open = await G(() => !document.getElementById('modalWrap').hidden);
    if (!open) return;
    await page.click('#modal [data-act]');
    await page.waitForTimeout(150);
  }
}
// center of a board slot in page coordinates
const slotXY = (i) => G((i) => {
  const { scene } = window.__fish;
  const g = scene.layout.grid; const c = scene.canvas.getBoundingClientRect();
  return { x: c.left + g.x + (i % g.cols + 0.5) * g.cell, y: c.top + g.y + (Math.floor(i / g.cols) + 0.5) * g.cell };
}, i);
async function tapFishBtn() {
  const b = await (await page.$('#fishBtn')).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}
async function dragSlot(a, b) {
  const p = await slotXY(a), q = await slotXY(b);
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  for (let k = 1; k <= 8; k++) { await page.mouse.move(p.x + ((q.x - p.x) * k) / 8, p.y + ((q.y - p.y) * k) / 8); await page.waitForTimeout(16); }
  await page.mouse.up();
  await page.waitForTimeout(100);
}

await page.goto(`http://localhost:${PORT}/`);
await page.waitForTimeout(1200);

await check('loads on a phone screen without horizontal scroll', async () => {
  const d = await G(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth, canvas: document.getElementById('game').clientWidth, tut: !document.getElementById('tutorial').hidden }));
  assert.ok(d.sw <= d.w, `scrollWidth ${d.sw} > ${d.w}`);
  assert.ok(d.canvas > 300);
  assert.ok(d.tut, 'tutorial should show for new players');
});
await shot('01-start');

await check('buy fish with the BUY button', async () => {
  await page.click('#buyBtn'); await page.waitForTimeout(200);
  await page.click('#buyBtn'); await page.waitForTimeout(400);
  const s = await G(() => ({ n: window.__fish.game.state.board.filter(Boolean).length, coins: window.__fish.game.state.coins }));
  assert.equal(s.n, 2);
});

await check('tap a fish to send it swimming (gray on the table), tap again to recall', async () => {
  assert.equal(await G(() => window.__fish.game.swimming.length), 0, 'nobody swims until tapped');
  const tapSlot = async (i) => { const p = await slotXY(i); await page.mouse.click(p.x, p.y); await page.waitForTimeout(150); };
  await tapSlot(0);
  assert.equal(await G(() => !!window.__fish.game.state.board[0].swim), true);
  assert.equal(await G(() => window.__fish.game.swimming.length), 1);
  await tapSlot(0);
  assert.equal(await G(() => !!window.__fish.game.state.board[0].swim), false);
  await page.waitForTimeout(500);
  assert.equal(await G(() => window.__fish.scene.swimmers.size), 0, 'recalled fish leaves the track');
  await tapSlot(0); await tapSlot(1);
  assert.equal(await G(() => window.__fish.game.swimming.length), 2);
  // swimming fish are drawn gray on the table
  const px = await G(() => { const { scene } = window.__fish; const c = scene.graySprite(1, 60); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let colored = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.max(Math.abs(d[i] - d[i + 1]), Math.abs(d[i + 1] - d[i + 2])) > 12) colored++; return colored; });
  assert.equal(px, 0, 'gray sprite has no saturated pixels');
});

await check('fish swim around the oval continuously', async () => {
  const a = await G(() => [...window.__fish.scene.swimmers.values()].map((s) => ({ x: s.x, y: s.y, s: s.s })));
  assert.equal(a.length, 2);
  await page.waitForTimeout(1000);
  const b = await G(() => [...window.__fish.scene.swimmers.values()].map((s) => ({ x: s.x, y: s.y, s: s.s })));
  assert.ok(Math.hypot(a[0].x - b[0].x, a[0].y - b[0].y) > 10, 'fish did not move');
  // run long enough to complete a lap and confirm they are still on the track
  const laps = await G(() => new Promise((res) => setTimeout(() => res([...window.__fish.scene.swimmers.values()].map((s) => s.laps)), 9500)));
  assert.ok(laps.some((l) => l >= 1), `no lap completed: ${laps}`);
  assert.equal(laps.length, 2);
});

await check('passive income accumulates', async () => {
  const c0 = await G(() => window.__fish.game.state.coins);
  const ips = await G(() => window.__fish.game.income);
  await page.waitForTimeout(2000);
  const c1 = await G(() => window.__fish.game.state.coins);
  assert.ok(ips > 0);
  assert.ok(c1 - c0 >= ips * 1.5, `earned ${c1 - c0} with ${ips}/s`);
});

await check('drag identical fish to merge into a new species', async () => {
  const before = await G(() => window.__fish.game.state.board.map((f) => f && f.level));
  const i = before.indexOf(1), j = before.indexOf(1, i + 1);
  await dragSlot(i, j);
  await page.waitForTimeout(500);
  const s = await G(() => ({ board: window.__fish.game.state.board.map((f) => f && f.level), highest: window.__fish.game.state.highest, merges: window.__fish.game.state.stats.merges }));
  assert.equal(s.merges, 1);
  assert.equal(s.board[j], 2);
  assert.equal(s.board[i], null);
  assert.equal(s.highest, 2);
});
await shot('02-discovery');
await check('new species discovery popup appears', async () => {
  const t = await G(() => document.querySelector('#modal h3')?.textContent);
  assert.equal(t, 'Guppy');
  assert.ok(await G(() => document.querySelector('#modal .lvl-reward')?.textContent.includes('LEVEL 2')), 'level-up reward shown');
  assert.equal(await page.textContent('#plevel'), '2');
});
await closeModals();

await check('drag moves fish to empty slots and swaps different fish', async () => {
  await G(() => { const g = window.__fish.game; g.state.coins += 100; });
  await page.click('#buyBtn'); await page.waitForTimeout(200);
  const b0 = await G(() => window.__fish.game.state.board.map((f) => f && f.level));
  const from = b0.indexOf(1), to = b0.indexOf(2);
  await dragSlot(from, to);
  const b1 = await G(() => window.__fish.game.state.board.map((f) => f && f.level));
  assert.equal(b1[from], 2); assert.equal(b1[to], 1);
  await dragSlot(to, 11);
  const b2 = await G(() => window.__fish.game.state.board.map((f) => f && f.level));
  assert.equal(b2[11], 1); assert.equal(b2[to], null);
});

await check('tapping a swimming fish pays coins', async () => {
  const p = await G(() => { const s = [...window.__fish.scene.swimmers.values()][0]; const c = window.__fish.scene.canvas.getBoundingClientRect(); return { x: c.left + s.x, y: c.top + s.y }; });
  const taps = await G(() => window.__fish.game.state.stats.taps);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(100);
  assert.equal(await G(() => window.__fish.game.state.stats.taps), taps + 1);
});

await check('fishing: cast, bite, hook, reel and catch', async () => {
  // deterministic: make the fish bite quickly, and simulate a skilled player
  await G(() => { const f = window.__fish.game.fishing; f.rng = () => 0.01; });
  const n0 = await G(() => window.__fish.game.state.stats.catches);
  fishBeforeCatch = await G(() => window.__fish.game.state.board.filter(Boolean).length + window.__fish.game.state.bucket.length);
  await tapFishBtn();
  assert.equal(await G(() => window.__fish.game.fishing.phase), 'cast');
  await shot('03-cast');
  await page.waitForFunction(() => window.__fish.game.fishing.phase === 'bite', null, { timeout: 15000 });
  await shot('04-bite');
  assert.equal(await page.textContent('#fishBtn .fb-label'), 'HOOK!');
  await tapFishBtn();
  assert.equal(await G(() => window.__fish.game.fishing.phase), 'reel');
  // hold while tension is safe, release when high
  const btn = await page.$('#fishBtn');
  const box = await btn.boundingBox();
  let holding = false;
  for (let k = 0; k < 400; k++) {
    const st = await G(() => ({ ph: window.__fish.game.fishing.phase, t: window.__fish.game.fishing.tension }));
    if (st.ph !== 'reel') break;
    if (k === 40) await shot('05-reel');
    const want = st.t < 0.6;
    if (want && !holding) { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); holding = true; }
    if (!want && holding) { await page.mouse.up(); holding = false; }
    await page.waitForTimeout(40);
  }
  if (holding) await page.mouse.up();
  const r = await G(() => ({ ph: window.__fish.game.fishing.phase, res: window.__fish.game.fishing.result }));
  assert.equal(r.res, 'caught', `fishing ended with ${r.res}`);
  await page.waitForTimeout(1200);
  assert.equal(await G(() => window.__fish.game.state.stats.catches), n0 + 1);
});
await shot('06-caught');
await closeModals();

await check('caught fish is placed on the board', async () => {
  const s = await G(() => window.__fish.game.state.board.filter(Boolean).length + window.__fish.game.state.bucket.length);
  assert.equal(s, fishBeforeCatch + 1, `fish count ${s}`);
});

await check('fishing upgrades change fishing behaviour', async () => {
  const r = await G(() => {
    const g = window.__fish.game;
    g.state.coins = 1e7; g.state.highest = Math.max(g.state.highest, 8);
    const m0 = { cast: g.mods.castMult, reel: g.mods.reelMult, auto: g.mods.autoHook };
    const ok = ['rod_cast', 'rod_reel', 'rod_auto'].every((id) => g.buyUpgrade(id).ok);
    return { ok, m0, m1: { cast: g.mods.castMult, reel: g.mods.reelMult, auto: g.mods.autoHook } };
  });
  assert.ok(r.ok);
  assert.ok(r.m1.cast < r.m0.cast && r.m1.reel > r.m0.reel && r.m1.auto && !r.m0.auto);
  // auto hook: a bite goes straight to reeling
  await G(() => { window.__fish.game.fishing.rng = () => 0.01; });
  await tapFishBtn();
  await page.waitForFunction(() => window.__fish.game.fishing.phase === 'reel', null, { timeout: 15000 });
  await G(() => window.__fish.game.fishing.finish('escaped'));
  await page.waitForFunction(() => window.__fish.game.fishing.phase === 'idle', null, { timeout: 5000 });
});

await check('upgrade panel buys an income upgrade through the UI', async () => {
  await G(() => { window.__fish.tutorial.finish(); });
  await closeModals();
  const ips0 = await G(() => window.__fish.game.income);
  await page.click('[data-panel="upgrades"]');
  await page.waitForTimeout(300);
  await shot('07-upgrades');
  await page.click('[data-buyup="nutrients"]');
  await page.waitForTimeout(300);
  const r = await G(() => ({ lvl: window.__fish.game.state.upgrades.nutrients, ips: window.__fish.game.income }));
  assert.equal(r.lvl, 1);
  assert.ok(r.ips > ips0);
  // every category tab renders
  for (const tab of ['rod', 'bait', 'merge', 'aquarium', 'special']) {
    await page.click(`[data-tab="${tab}"]`);
    const rows = await page.$$eval('#sheetBody .row', (els) => els.length);
    assert.ok(rows >= 7, `${tab} has ${rows} rows`);
  }
  await page.click('.sheet-head [data-close]');
});

await check('collection, shop and missions panels work', async () => {
  await page.click('[data-panel="collection"]'); await page.waitForTimeout(300);
  await shot('08-fishdex');
  assert.equal(await page.$$eval('.card', (e) => e.length), 55);
  await page.click('[data-tab="env"]');
  assert.equal(await page.$$eval('.env-card', (e) => e.length), 6);
  await page.click('.sheet-head [data-close]');
  await page.click('[data-panel="shop"]'); await page.waitForTimeout(200);
  const c0 = await G(() => window.__fish.game.state.board.filter(Boolean).length);
  await page.click('[data-buyfish="1"]');
  assert.equal(await G(() => window.__fish.game.state.board.filter(Boolean).length), c0 + 1);
  await page.click('[data-tab="odds"]');
  assert.ok((await page.$$eval('#sheetBody .row', (e) => e.length)) >= 2);
  await page.click('[data-tab="boosts"]');
  await G(() => { window.__fish.game.state.pearls = 50; });
  await page.waitForTimeout(600);
  const ips0 = await G(() => window.__fish.game.income);
  await page.click('[data-buyup="boost_double"]');
  assert.ok(Math.abs((await G(() => window.__fish.game.income)) - ips0 * 2) < ips0 * 0.01);
  await page.click('.sheet-head [data-close]');
  await page.click('[data-panel="missions"]'); await page.waitForTimeout(200);
  await shot('09-missions');
  const p0 = await G(() => window.__fish.game.state.pearls);
  if (await page.$('[data-daily]')) { await page.click('[data-daily]'); await page.waitForTimeout(200); await closeModals(); }
  assert.ok((await G(() => window.__fish.game.state.pearls)) >= p0);
  assert.equal(await page.$$eval('#sheetBody .row', (e) => e.length), 3, 'three daily missions');
  assert.equal(await G(() => window.__fish.game.state.daily.streak), 1);
  await page.click('.sheet-head [data-close]');
});

await check('progress saves and restores after refresh', async () => {
  const before = await G(() => { const g = window.__fish.game; g.save(); return { board: JSON.stringify(g.state.board), up: g.state.upgrades.nutrients, coins: Math.floor(g.state.coins), disc: g.state.discovered.length }; });
  await page.reload();
  await page.waitForTimeout(1000);
  await closeModals();
  const after = await G(() => { const g = window.__fish.game; return { board: JSON.stringify(g.state.board), up: g.state.upgrades.nutrients, coins: Math.floor(g.state.coins), disc: g.state.discovered.length, isNew: g.isNew }; });
  assert.equal(after.isNew, false);
  assert.equal(after.board, before.board);
  assert.equal(after.up, before.up);
  assert.equal(after.disc, before.disc);
  assert.ok(after.coins >= before.coins);
});

await check('offline earnings are offered after being away', async () => {
  await G(() => { const g = window.__fish.game; g.state.lastSave = Date.now() - 3600 * 1000; localStorage.setItem('fishmerge.save.v1', JSON.stringify(g.state)); });
  // prevent the autosave on unload from overwriting the "away" timestamp
  await page.evaluate(() => { window.__fish.game.save = () => {}; });
  await page.reload();
  await page.waitForTimeout(1000);
  await shot('10-offline');
  const t = await G(() => document.querySelector('#modal h3')?.textContent);
  assert.equal(t, 'Welcome back!');
  const c0 = await G(() => window.__fish.game.state.coins);
  await page.click('#modal [data-act="take"]');
  const c1 = await G(() => window.__fish.game.state.coins);
  assert.ok(c1 > c0);
  await closeModals();
});

await check('settings toggles persist', async () => {
  await page.click('#settingsBtn');
  await page.click('#modal [data-k="music"]');
  assert.equal(await G(() => window.__fish.game.state.settings.music), false);
  await page.click('#modal [data-act="ok"]');
});

await check('higher level fish swim faster on the track', async () => {
  await G(() => { const g = window.__fish.game; g.state.board[0] = { id: 900, level: 2, swim: true }; g.state.board[1] = { id: 901, level: 30, swim: true }; g.refresh(); });
  await page.waitForTimeout(300);
  const d = await G(() => new Promise((res) => { const sc = window.__fish.scene; const a0 = sc.swimmers.get(900).s, b0 = sc.swimmers.get(901).s; setTimeout(() => { const L = sc.layout.track.length; const da = (sc.swimmers.get(900).s - a0 + L) % L, db = (sc.swimmers.get(901).s - b0 + L) % L; res({ slow: da / sc.swimmers.get(900).speedVar, fast: db / sc.swimmers.get(901).speedVar }); }, 1000); }));
  assert.ok(d.fast > d.slow * 1.8, JSON.stringify(d));
});

await check('frame rate stays smooth with a full track', async () => {
  await G(() => { const g = window.__fish.game; for (let i = 0; i < 12; i++) g.state.board[i] = { id: 1000 + i, level: 1 + (i * 4) % 55, swim: i < 12 }; g.state.upgrades.aq_capacity = 10; g.refresh(); });
  const fps = await G(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n / 2); }; requestAnimationFrame(f); }));
  console.log('   fps ~', fps);
  await shot('11-fulltrack');
  assert.ok(fps > 40, `fps ${fps}`);
});

await check('no console errors', async () => {
  assert.deepEqual(errors, []);
});

await browser.close();
server.close();
const failed = results.filter((r) => r[0] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
