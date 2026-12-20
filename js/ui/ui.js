// DOM user interface: HUD, bottom bar, panels, popups and the fishing button.
import { icon } from './icons.js';
import { fmt, fmtTime } from './format.js';
import { FISH, RARITIES, fishByLevel, MAX_LEVEL } from '../data/fish.js';
import { UPGRADES, CATEGORIES } from '../data/upgrades.js';
import { ENVIRONMENTS } from '../data/environments.js';
import { fishIconURL, drawFish } from '../render/fishArt.js';
import {
  upgradeInfo, fishIncome, maxBuyLevel, fishPrice, BAITS,
} from '../systems/economy.js';
import { catchTable } from '../systems/fishing.js';
import {
  ACHIEVEMENTS, achievementValue, missionProgress, dailyStatus, DAILY_REWARDS, claimableAchievements, claimableMissions,
} from '../systems/progression.js';
import { slotRect } from '../render/layout.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const coinHTML = `<span data-icon="coin">${icon('coin')}</span>`;
const pearlHTML = `<span data-icon="pearl">${icon('pearl')}</span>`;

export function fillIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    if (!el.firstChild) el.innerHTML = icon(el.dataset.icon);
  });
}

export class UI {
  constructor(game, audio, scene) {
    this.game = game;
    this.audio = audio;
    this.scene = scene;
    this.panel = null;
    this.tab = null;
    this.modalQueue = [];
    this.modalOpen = false;
    this.lastCoins = -1;
    fillIcons();
    this.bind();
    this.bindGame();
  }

  click() { this.audio.play('click'); }

  // ---------- wiring ----------
  bind() {
    $('buyBtn').addEventListener('click', () => this.buy());
    document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => { this.click(); this.openPanel(b.dataset.panel); }));
    $('settingsBtn').addEventListener('click', () => { this.click(); this.openSettings(); });
    $('lvlBtn').addEventListener('click', () => { this.click(); this.showPlayerLevel(); });
    $('sheetWrap').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) { this.click(); this.closePanel(); } });
    $('sheetBody').addEventListener('click', (e) => this.onSheetClick(e));
    $('sheetTabs').addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]');
      if (t) { this.click(); this.tab = t.dataset.tab; this.renderPanel(); }
    });
    // fishing button: tap to cast / hook, hold to reel
    const fb = $('fishBtn');
    const down = (e) => {
      e.preventDefault();
      this.audio.unlock();
      try { fb.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      this.pressFishing(true);
    };
    const up = (e) => { e.preventDefault(); this.pressFishing(false); };
    fb.addEventListener('pointerdown', down);
    fb.addEventListener('pointerup', up);
    fb.addEventListener('pointercancel', up);
    fb.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  pressFishing(down) {
    const g = this.game;
    const f = g.fishing;
    if (down) {
      $('fishBtn').classList.add('held');
      if (f.phase === 'reel') { g.setHolding(true); return; }
      const r = g.fishAction();
      if (r === 'cast') this.audio.play('cast');
      else if (r === 'reel') { this.audio.play('splash'); g.setHolding(true); }
      if (this.tutorial) this.tutorial.event('fish');
    } else {
      $('fishBtn').classList.remove('held');
      g.setHolding(false);
    }
  }

  bindGame() {
    const g = this.game;
    g.on('discover', (d) => {
      if (d.level === 1) return;
      this.queueModal(() => this.discoveryModal(d));
    });
    // A new level always comes with a new species: the discovery popup shows the level reward too.
    g.on('levelUp', (d) => { (this.pendingLevel ||= {})[d.level] = d; this.bumpLevel(); });
    g.on('merge', (r) => {
      this.audio.play('merge', r.level);
      if (r.skipped) this.toast('Lucky merge! Skipped a level!');
      if (r.pearl) this.toast('Found a pearl!');
      if (g.state.settings.vibrate && navigator.vibrate) try { navigator.vibrate(15); } catch { /* ignore */ }
    });
    g.on('echo', () => this.toast('Merge Echo: a free fish appeared!'));
    g.on('upgrade', () => { this.audio.play('upgrade'); });
    g.on('reward', () => { this.audio.play('coin'); this.bumpCoins(); });
    g.on('catch', (d) => this.onCatch(d));
    g.on('fishing', ({ event }) => {
      const a = this.audio;
      if (event === 'landed') a.play('splash');
      if (event === 'bite') { a.play('bite'); if (g.state.settings.vibrate && navigator.vibrate) try { navigator.vibrate([30, 40, 30]); } catch { /* ignore */ } }
      if (event === 'hooked') a.play('splash');
      if (event === 'surge') a.play('surge');
      if (event === 'snapped') { a.play('snap'); this.toast('The line snapped! Release when tension is red.'); }
      if (event === 'escaped') { a.play('fail'); this.toast('The fish got away…'); }
      if (event === 'missed') { a.play('fail'); this.toast('Too slow! Tap HOOK when the bobber dips.'); }
      if (event === 'early') this.toast('Reeled in too early.');
    });
    g.on('sell', (d) => { this.audio.play('coin'); this.toast(`Sold for ${fmt(d.refund)} coins`); });
  }

  // ---------- frame update ----------
  update() {
    const g = this.game;
    const s = g.state;
    if (Math.floor(s.coins) !== this.lastCoins) {
      this.lastCoins = Math.floor(s.coins);
      $('coins').textContent = fmt(s.coins);
    }
    $('ips').textContent = `+${fmt(g.income)}/s`;
    $('pearls').textContent = fmt(s.pearls);
    $('plevel').textContent = s.highest;
    // bar: progress through the current 5-level block (the BUY fish improves at the end of it)
    $('xpfill').style.width = `${(((s.highest - 1) % 5) + 1) * 20}%`;
    this.updateBuy();
    this.updateFishButton();
  }

  slowUpdate() {
    const g = this.game;
    // red dots
    const anyUpgrade = UPGRADES.some((u) => !u.boost && upgradeInfo(g.state, u.id).affordable);
    $('dotUpgrades').classList.toggle('on', anyUpgrade);
    const missions = claimableMissions(g.state).length + claimableAchievements(g.state).length + (dailyStatus(g.state).canClaim ? 1 : 0);
    $('dotMissions').classList.toggle('on', missions > 0);
    $('dotCollection').classList.toggle('on', !!this.newDex);
    // boosts
    const now = g.now();
    const chips = [];
    for (const u of UPGRADES) {
      if (!u.boost) continue;
      const left = (g.state.boosts[u.id] || 0) - now;
      if (left > 0) chips.push(`<div class="boost-chip">${`<span data-icon="bolt">${icon('bolt')}</span>`}${esc(u.name)} ${fmtTime(left / 1000)}</div>`);
    }
    const html = chips.join('');
    if (html !== this.boostHTML) { $('boostBar').innerHTML = html; this.boostHTML = html; }
    if (this.panel) this.refreshPanel();
  }

  updateBuy() {
    const g = this.game;
    const info = g.buyInfo();
    const key = `${info.level}|${info.price}|${info.affordable}|${info.full}`;
    if (key === this.buyKey) return;
    this.buyKey = key;
    $('buyImg').src = fishIconURL(info.level, 100);
    $('buyLvl').textContent = info.full ? 'Board full' : `Buy Lv ${info.level}`;
    $('buyPrice').textContent = fmt(info.price);
    $('buyBtn').classList.toggle('poor', !info.affordable || info.full);
    $('buyBtn').classList.toggle('full', info.full);
  }

  buy(level) {
    this.audio.unlock();
    const r = this.game.buy(level);
    if (r.ok) {
      this.audio.play('buy');
      const rect = slotRect(this.scene.layout, r.slot);
      this.scene.fx.splash(rect.cx, rect.cy, '#ffffff', 6, 0.5);
      if (this.tutorial) this.tutorial.event('buy');
    } else {
      this.audio.play('error');
      if (r.reason === 'full') this.toast('Board is full! Merge fish or drag one to Sell.');
      else if (r.reason === 'coins') this.toast('Not enough coins yet — your fish are earning!');
    }
    return r;
  }

  updateFishButton() {
    const f = this.game.fishing;
    const fb = $('fishBtn');
    let label = 'CAST', cls = '';
    if (f.phase === 'cast') { label = 'CASTING'; cls = 'wait'; }
    else if (f.phase === 'wait') { label = 'WAIT…'; cls = 'wait'; }
    else if (f.phase === 'bite') { label = 'HOOK!'; cls = 'hook'; }
    else if (f.phase === 'reel') { label = 'HOLD TO REEL'; cls = 'reel'; }
    else if (f.phase === 'result') { label = f.result === 'caught' ? 'CAUGHT!' : 'MISSED'; cls = 'result'; }
    const key = label + cls;
    if (key !== this.fbKey) {
      this.fbKey = key;
      fb.className = `fish-btn ${cls}`;
      fb.querySelector('.fb-label').textContent = label;
      this.positionFishButton();
    }
  }

  positionFishButton() {
    const L = this.scene.layout;
    if (!L) return;
    const fb = $('fishBtn');
    const p = L.pond;
    const reel = fb.classList.contains('reel');
    const w = fb.offsetWidth || 80, h = fb.offsetHeight || 34;
    let x = p.x + 2, y = p.y + p.h - h + 6;
    if (reel) { x = p.x - 4; y = p.y + p.h - h + 8; }
    fb.style.left = `${Math.round(x)}px`;
    fb.style.top = `${Math.round(y)}px`;
  }

  bumpCoins() {
    const el = $('coinPill');
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  }

  toast(msg, ms = 2200) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('show'), ms);
  }

  onCatch(d) {
    const sc = this.scene;
    this.audio.play('catch');
    if (d.kind === 'fish') {
      const name = d.fish.name;
      const extra = d.count > 1 ? ' x2 (Double Hook!)' : '';
      const bucket = d.slots.some((s) => s < 0) ? ' — board full, it waits in your bucket' : '';
      if (d.tier === 'legend') {
        sc.fx.confetti(sc.W / 2, sc.layout.pond.y + 20, 50);
        sc.fx.flash = 1; sc.fx.shake = 0.6;
        this.toast(`LEGENDARY CATCH! ${name}${extra}`, 3000);
      } else if (d.tier === 'rare') this.toast(`Rare catch! ${name}${extra}${bucket}`, 2600);
      else this.toast(`Caught a ${name}!${extra}${bucket}`);
    } else {
      const parts = [];
      if (d.coins) parts.push(`${fmt(d.coins)} coins`);
      if (d.pearls) parts.push(`${d.pearls} pearl${d.pearls > 1 ? 's' : ''}`);
      const what = d.reward === 'chest' ? 'Sunken treasure chest!' : d.reward === 'pearls' ? 'An oyster with pearls!' : 'A pouch of coins!';
      this.toast(`${what} +${parts.join(' +')}`, 2600);
      this.bumpCoins();
    }
  }

  // ---------- panels ----------
  openPanel(name, tab) {
    this.panel = name;
    const tabs = {
      upgrades: CATEGORIES.map((c) => ({ id: c.id, name: c.name, icon: c.icon })),
      collection: [{ id: 'dex', name: 'Fish', icon: 'book' }, { id: 'env', name: 'Places', icon: 'globe' }],
      shop: [{ id: 'fish', name: 'Fish', icon: 'fish' }, { id: 'boosts', name: 'Boosts', icon: 'bolt' }, { id: 'bait', name: 'Bait', icon: 'bait' }, { id: 'odds', name: 'Catch odds', icon: 'rod' }],
      missions: [{ id: 'daily', name: 'Daily', icon: 'calendar' }, { id: 'ach', name: 'Achievements', icon: 'trophy' }],
    }[name];
    this.tabs = tabs;
    this.tab = tab || (this.lastTabs?.[name]) || tabs[0].id;
    $('sheetTitle').textContent = { upgrades: 'Upgrades', collection: 'Fishdex', shop: 'Shop', missions: 'Missions' }[name];
    $('sheetWrap').hidden = false;
    if (name === 'collection') this.newDex = false;
    this.renderPanel();
    $('sheetBody').scrollTop = 0;
    if (this.tutorial) this.tutorial.event(`panel:${name}`);
  }

  closePanel() {
    $('sheetWrap').hidden = true;
    this.panel = null;
    if (this.tutorial) this.tutorial.event('panelClosed');
  }

  renderPanel() {
    (this.lastTabs ||= {})[this.panel] = this.tab;
    $('sheetTabs').innerHTML = this.tabs.map((t) => `<button class="tab ${t.id === this.tab ? 'on' : ''}" data-tab="${t.id}"><span data-icon="${t.icon}">${icon(t.icon)}</span>${esc(t.name)}</button>`).join('');
    const body = $('sheetBody');
    const fn = {
      upgrades: () => this.renderUpgrades(),
      collection: () => (this.tab === 'env' ? this.renderEnvs() : this.renderDex()),
      shop: () => ({ fish: () => this.renderShopFish(), boosts: () => this.renderBoosts(), bait: () => this.renderBait(), odds: () => this.renderOdds() })[this.tab](),
      missions: () => (this.tab === 'ach' ? this.renderAchievements() : this.renderDaily()),
    }[this.panel];
    const scroll = body.scrollTop;
    body.innerHTML = fn();
    body.scrollTop = scroll;
    this.panelKey = this.panelSignature();
  }

  // Re-render only when something visible changed (keeps taps reliable).
  panelSignature() {
    const g = this.game;
    const s = g.state;
    if (this.panel === 'upgrades') return UPGRADES.filter((u) => u.cat === this.tab).map((u) => { const i = upgradeInfo(s, u.id); return `${i.level}${i.affordable}${i.locked}${Math.ceil(i.active / 1000)}`; }).join() + this.tab;
    if (this.panel === 'shop') {
      if (this.tab === 'fish') return `${maxBuyLevel(s)}|${Math.floor(Math.log10(s.coins + 1) * 20)}|${JSON.stringify(s.bought)}|${g.buyInfo().full}`;
      if (this.tab === 'boosts') return `${s.pearls}|${UPGRADES.filter((u) => u.boost).map((u) => Math.ceil(Math.max(0, (s.boosts[u.id] || 0) - g.now()) / 1000)).join()}`;
      return `${s.bait}|${s.highest}|${JSON.stringify(s.upgrades)}`;
    }
    if (this.panel === 'missions') return `${JSON.stringify(s.daily)}|${JSON.stringify(s.stats)}|${JSON.stringify(s.achievements)}|${s.highest}|${s.playerLevel}`;
    if (this.panel === 'collection') return `${s.discovered.length}|${s.env}|${JSON.stringify(s.upgrades)}`;
    return '';
  }

  refreshPanel() {
    if (!this.panel) return;
    const sig = this.panelSignature();
    if (sig !== this.panelKey) this.renderPanel();
  }

  renderUpgrades() {
    const s = this.game.state;
    const list = UPGRADES.filter((u) => u.cat === this.tab);
    const intro = {
      income: 'Make every swimming fish earn more coins.',
      rod: 'Better rods cast faster, reel harder and hook rarer fish.',
      bait: 'Bait decides what bites — and how quickly.',
      merge: 'Bonuses every time you merge, plus cheaper fish.',
      aquarium: 'More slots, a wider channel, faster currents and new places.',
      special: 'Spend pearls on powerful timed boosts, or coins on offline perks.',
    }[this.tab];
    return `<p class="note">${intro}</p>` + list.map((u) => {
      const i = upgradeInfo(s, u.id, this.game.now());
      const cur = u.boost ? u.desc(1) : (i.level ? u.desc(i.level) : 'Not purchased yet');
      const nx = u.boost ? (i.active ? `Active: ${fmtTime(i.active / 1000)} left` : '') : (i.maxed ? 'Fully upgraded!' : `Next: ${u.next}`);
      const pips = !u.boost && u.max > 1 && u.max <= 25 ? `<div class="lvl-pips">${Array.from({ length: u.max }, (_, k) => `<i class="${k < i.level ? 'on' : ''}"></i>`).join('')}</div>` : '';
      let btn;
      if (i.locked) btn = `<button class="btn off" disabled><span data-icon="lock">${icon('lock')}</span>Lv ${u.req}</button>`;
      else if (i.maxed) btn = `<button class="btn maxed" disabled>MAX</button>`;
      else btn = `<button class="btn ${i.currency === 'pearls' ? 'pearl' : ''} ${i.affordable ? '' : 'off'}" data-buyup="${u.id}">${i.currency === 'pearls' ? pearlHTML : coinHTML}${fmt(i.cost)}</button>`;
      const catIcon = CATEGORIES.find((c) => c.id === u.cat).icon;
      return `<div class="row ${i.locked ? 'locked' : ''} ${i.maxed ? 'maxed' : ''}">
        <div class="row-ico"><span data-icon="${catIcon}" style="width:100%;height:100%">${icon(catIcon)}</span></div>
        <div class="row-main">
          <div class="row-title">${esc(u.name)} ${u.boost ? '' : `<small>Lv ${i.level}/${u.max}</small>`}</div>
          <div class="row-desc">${esc(cur)}${nx ? ` · <span class="nx">${esc(nx)}</span>` : ''}${i.locked ? ` · Unlocks at level ${u.req}` : ''}</div>
          ${pips}
        </div>${btn}</div>`;
    }).join('');
  }

  renderDex() {
    const s = this.game.state;
    const n = s.discovered.length;
    const head = `<div class="dex-head"><span>${n}/${MAX_LEVEL} found</span><span class="dex-bar"><i style="width:${(n / MAX_LEVEL) * 100}%"></i></span><span>${Math.round((n / MAX_LEVEL) * 100)}%</span></div>`;
    return head + `<div class="dex">${FISH.map((f) => {
      const known = s.discovered.includes(f.level);
      const rc = RARITIES[f.rarity].color;
      return `<button class="card ${known ? '' : 'unknown'}" style="--rc:${rc}" data-fish="${f.level}">
        <span class="lv">${f.level}</span>
        <img src="${fishIconURL(f.level, 120, !known)}" alt="">
        <span class="nm">${known ? esc(f.name) : '???'}</span></button>`;
    }).join('')}</div>`;
  }

  renderEnvs() {
    const s = this.game.state;
    return `<p class="note">Each new place adds +10% income forever. Unlock them in Upgrades → Aquarium.</p><div class="env-grid">${ENVIRONMENTS.map((e) => {
      const unlocked = !e.upgrade || (s.upgrades[e.upgrade] || 0) > 0;
      const on = s.env === e.id;
      return `<button class="env-card ${on ? 'on' : ''} ${unlocked ? '' : 'locked'}" data-env="${e.id}">
        <div class="sw" style="background:${e.field};--w:${e.water}"><i></i></div>
        <div class="tx">${esc(e.name)} ${on ? `<span class="rar" style="background:#1fb85a">ON</span>` : unlocked ? '' : `<span data-icon="lock" style="width:18px;height:18px">${icon('lock')}</span>`}</div></button>`;
    }).join('')}</div>`;
  }

  renderShopFish() {
    const g = this.game;
    const s = g.state;
    const max = maxBuyLevel(s);
    const full = g.buyInfo().full;
    let html = `<p class="note">The shop sells fish up to Lv ${max}. It improves every 5 levels (next at level ${g.state.highest + (5 - ((g.state.highest - 1) % 5))}).${full ? ' <b>Your board is full.</b>' : ''}</p>`;
    for (let l = max; l >= 1; l--) {
      const f = fishByLevel(l);
      const price = fishPrice(s, l, g.mods);
      const ok = s.coins >= price && !full;
      html += `<div class="row"><div class="row-ico"><img src="${fishIconURL(l, 96)}" alt=""></div>
        <div class="row-main"><div class="row-title">${esc(f.name)} <small>Lv ${l}</small></div>
        <div class="row-desc"><span class="rar" style="background:${RARITIES[f.rarity].color}">${RARITIES[f.rarity].name}</span> earns ${fmt(fishIncome(l, g.mods))}/s</div></div>
        <button class="btn ${ok ? '' : 'off'}" data-buyfish="${l}">${coinHTML}${fmt(price)}</button></div>`;
    }
    return html;
  }

  renderBoosts() {
    const s = this.game.state;
    const list = UPGRADES.filter((u) => u.boost);
    return `<p class="note">Boosts cost pearls. Earn pearls from missions, achievements, level-ups, daily rewards, merges and fishing.</p>` + list.map((u) => {
      const i = upgradeInfo(s, u.id, this.game.now());
      return `<div class="row"><div class="row-ico"><span data-icon="bolt" style="width:100%;height:100%">${icon('bolt')}</span></div>
        <div class="row-main"><div class="row-title">${esc(u.name)}</div>
        <div class="row-desc">${esc(u.desc(1))}${i.active ? ` · <span class="nx">${fmtTime(i.active / 1000)} left</span>` : ''}</div></div>
        <button class="btn pearl ${i.affordable ? '' : 'off'}" data-buyup="${u.id}">${pearlHTML}${i.cost}</button></div>`;
    }).join('');
  }

  renderBait() {
    const s = this.game.state;
    return `<p class="note">Choose the bait on your hook. Unlock more in Upgrades → Bait.</p>` + Object.values(BAITS).map((b) => {
      const unlocked = !b.upgrade || (s.upgrades[b.upgrade] || 0) > 0;
      const on = s.bait === b.id;
      const btn = on ? `<button class="btn maxed" disabled>Equipped</button>` : unlocked ? `<button class="btn blue" data-bait="${b.id}">Use</button>` : `<button class="btn off" disabled><span data-icon="lock">${icon('lock')}</span>Locked</button>`;
      return `<div class="row ${unlocked ? '' : 'locked'}"><div class="row-ico"><span data-icon="bait" style="width:100%;height:100%">${icon('bait')}</span></div>
        <div class="row-main"><div class="row-title">${esc(b.name)}</div><div class="row-desc">${esc(b.desc)}</div></div>${btn}</div>`;
    }).join('');
  }

  renderOdds() {
    const g = this.game;
    const table = catchTable(g.state, g.mods);
    return `<p class="note">What you can catch right now with <b>${esc(BAITS[g.state.bait].name)}</b>. Better fish fight harder!</p>` + table.filter((r) => r.p > 0.0005).map((r) => {
      if (r.kind === 'treasure') {
        return `<div class="row"><div class="row-ico"><span data-icon="gift" style="width:100%;height:100%">${icon('gift')}</span></div><div class="row-main"><div class="row-title">Treasure</div><div class="row-desc">Coins, pearls or a sunken chest</div></div><b>${(r.p * 100).toFixed(1)}%</b></div>`;
      }
      const f = fishByLevel(r.level);
      const known = g.state.discovered.includes(r.level);
      return `<div class="row"><div class="row-ico"><img src="${fishIconURL(r.level, 96, !known)}" alt=""></div>
        <div class="row-main"><div class="row-title">${known ? esc(f.name) : '??? (new species!)'} <small>Lv ${r.level}</small></div>
        <div class="row-desc"><span class="rar" style="background:${RARITIES[f.rarity].color}">${RARITIES[f.rarity].name}</span></div></div>
        <b>${(r.p * 100).toFixed(r.p < 0.01 ? 2 : 1)}%</b></div>`;
    }).join('');
  }

  renderDaily() {
    const g = this.game;
    const s = g.state;
    const ds = dailyStatus(s, g.now());
    const days = DAILY_REWARDS.map((r, i) => {
      const done = ds.canClaim ? i < ds.dayIndex : i <= ds.dayIndex;
      const today = ds.canClaim && i === ds.dayIndex;
      const ic = r.pearls ? 'pearl' : r.fish ? 'gift' : 'coin';
      const label = r.pearls ? `${r.pearls}` : r.fish ? 'Fish' : 'Coins';
      return `<div class="day ${done ? 'done' : ''} ${today ? 'today' : ''}">Day ${i + 1}<span data-icon="${ic}">${icon(ic)}</span>${label}</div>`;
    }).join('');
    let html = `<div class="section-title"><span data-icon="calendar">${icon('calendar')}</span>Daily login</div><div class="daily">${days}</div>`;
    html += ds.canClaim ? `<div style="text-align:center;margin-bottom:6px"><button class="btn big orange" data-daily="1"><span data-icon="gift">${icon('gift')}</span>Claim day ${ds.dayIndex + 1}</button></div>` : `<p class="note" style="text-align:center">Come back tomorrow for day ${(ds.dayIndex + 1) % 7 + 1}! Streak: ${ds.streak} day${ds.streak === 1 ? '' : 's'}</p>`;
    html += `<div class="section-title"><span data-icon="target">${icon('target')}</span>Today's missions</div>`;
    html += s.daily.missions.map((m, i) => {
      const p = missionProgress(s, m);
      const done = p >= m.target;
      const btn = m.claimed ? `<button class="btn maxed" disabled>Done</button>` : `<button class="btn pearl ${done ? '' : 'off'}" data-mission="${i}">${pearlHTML}${m.pearls}</button>`;
      return `<div class="row"><div class="row-main"><div class="row-title">${esc(m.text)}</div><div class="row-desc">${p}/${m.target} · also pays coins</div><div class="prog"><i style="width:${(p / m.target) * 100}%"></i></div></div>${btn}</div>`;
    }).join('');
    return html;
  }

  renderAchievements() {
    const s = this.game.state;
    const list = ACHIEVEMENTS.slice().sort((a, b) => {
      const ra = s.achievements[a.id] ? 2 : achievementValue(s, a) >= a.target ? 0 : 1;
      const rb = s.achievements[b.id] ? 2 : achievementValue(s, b) >= b.target ? 0 : 1;
      return ra - rb;
    });
    const done = ACHIEVEMENTS.filter((a) => s.achievements[a.id]).length;
    return `<p class="note">${done}/${ACHIEVEMENTS.length} achievements claimed</p>` + list.map((a) => {
      const v = Math.min(a.target, achievementValue(s, a));
      const claimed = !!s.achievements[a.id];
      const ready = !claimed && v >= a.target;
      const btn = claimed ? `<button class="btn maxed" disabled>${icon('check').replace('#fff', '#1f9e4f')}</button>` : `<button class="btn pearl ${ready ? '' : 'off'}" data-ach="${a.id}">${pearlHTML}${a.pearls}</button>`;
      return `<div class="row ${claimed ? 'maxed' : ''}"><div class="row-ico"><span data-icon="trophy" style="width:100%;height:100%">${icon('trophy')}</span></div>
        <div class="row-main"><div class="row-title">${esc(a.text)}</div><div class="row-desc">${fmt(v)}/${fmt(a.target)}</div><div class="prog"><i style="width:${(v / a.target) * 100}%"></i></div></div>${btn}</div>`;
    }).join('');
  }

  onSheetClick(e) {
    const g = this.game;
    const el = e.target.closest('button');
    if (!el || el.disabled) return;
    const d = el.dataset;
    if (d.buyup) {
      const r = g.buyUpgrade(d.buyup);
      if (r.ok) {
        const u = UPGRADES.find((x) => x.id === d.buyup);
        this.toast(u.boost ? `${u.name} activated!` : `${u.name} upgraded!`);
        this.flyFrom(el);
        if (this.tutorial) this.tutorial.event('upgrade');
      } else { this.audio.play('error'); this.toast(r.reason === 'pearls' ? 'Not enough pearls' : 'Not enough coins yet'); }
      this.renderPanel();
    } else if (d.buyfish) {
      const r = this.buy(Number(d.buyfish));
      if (r.ok) this.flyFrom(el);
      this.renderPanel();
    } else if (d.bait) {
      if (g.setBait(d.bait)) { this.click(); this.toast(`${BAITS[d.bait].name} equipped`); }
      this.renderPanel();
    } else if (d.env) {
      if (g.setEnv(d.env)) { this.click(); this.toast('Welcome to a new place!'); }
      else { this.audio.play('error'); this.toast('Unlock this place in Upgrades → Aquarium'); }
      this.renderPanel();
    } else if (d.fish) {
      this.click();
      this.fishModal(Number(d.fish));
    } else if (d.daily) {
      const r = g.claimDaily();
      if (r) this.rewardModal('Daily reward!', r);
      this.renderPanel();
    } else if (d.mission) {
      if (g.claimMission(Number(d.mission))) { this.toast('Mission complete!'); this.flyFrom(el); }
      this.renderPanel();
    } else if (d.ach) {
      if (g.claimAchievement(d.ach)) { this.toast('Achievement claimed!'); this.flyFrom(el); }
      this.renderPanel();
    }
  }

  flyFrom(el) {
    const r = el.getBoundingClientRect();
    const sparkle = document.createElement('div');
    sparkle.style.cssText = `position:fixed;left:${r.left + r.width / 2 - 20}px;top:${r.top + r.height / 2 - 20}px;width:40px;height:40px;border-radius:50%;pointer-events:none;z-index:40;background:radial-gradient(circle,#fff 0,#ffe066 40%,transparent 70%);transition:transform .5s ease-out,opacity .5s`;
    document.body.appendChild(sparkle);
    requestAnimationFrame(() => { sparkle.style.transform = 'scale(2.4)'; sparkle.style.opacity = '0'; });
    setTimeout(() => sparkle.remove(), 600);
  }

  // ---------- modals ----------
  queueModal(fn) {
    this.modalQueue.push(fn);
    if (!this.modalOpen) this.nextModal();
  }

  nextModal() {
    const fn = this.modalQueue.shift();
    if (!fn) { this.modalOpen = false; $('modalWrap').hidden = true; if (this.tutorial) this.tutorial.event('modalClosed'); return; }
    this.modalOpen = true;
    fn();
  }

  showModal(html, actions = {}) {
    const m = $('modal');
    m.innerHTML = html;
    fillIcons(m);
    $('modalWrap').hidden = false;
    m.onclick = (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      this.click();
      const fn = actions[b.dataset.act];
      const keep = fn ? fn(b) : false;
      if (!keep) this.nextModal();
    };
  }

  closeModal() { this.nextModal(); }

  discoveryModal(d) {
    const f = d.fish;
    const R = RARITIES[f.rarity];
    const rare = ['rare', 'epic', 'legendary', 'mythic'].includes(f.rarity);
    this.audio.play('discover');
    this.newDex = true;
    const sc = this.scene;
    sc.fx.confetti(sc.W / 2, sc.H * 0.35, rare ? 70 : 35);
    if (rare) { sc.fx.flash = 0.8; }
    const how = { merge: 'by merging', catch: 'while fishing', buy: 'in the shop', spawn: 'from the hatchery', echo: 'from a merge echo', daily: 'as a reward', bucket: '' }[d.source] || '';
    const lv = this.pendingLevel && this.pendingLevel[f.level];
    if (lv) delete this.pendingLevel[f.level];
    const lvHTML = lv ? `<div class="lvl-reward"><b>LEVEL ${lv.level}</b><span>${pearlHTML}+${lv.pearls}</span><span>${coinHTML}+${fmt(lv.coins)}</span></div>${lv.buyLevel ? `<p class="note-good">The BUY fish is now Lv ${lv.buyLevel} ${esc(fishByLevel(lv.buyLevel).name)}!</p>` : ''}` : '';
    if (lv) this.audio.play('levelup');
    const kind = f.rarity === 'ancient' ? 'PREHISTORIC DISCOVERY!' : f.rarity === 'mythic' ? 'MYTHICAL CREATURE!' : rare ? 'RARE DISCOVERY!' : 'NEW FISH!';
    this.showModal(`<div class="rays" style="${rare ? '' : 'opacity:.5'}"></div><div class="stack">
      <p style="margin:0;font-weight:700;color:${R.color};letter-spacing:1.5px;font-size:13px">${kind}</p>
      <h3>${esc(f.name)}</h3>
      <canvas class="big-fish" id="bigFish" width="400" height="320"></canvas>
      <span class="rar" style="background:${R.color};font-size:13px">${R.name} · Lv ${f.level}</span>
      <p>${esc(f.blurb)} ${how ? `Found ${how}.` : ''}</p>
      ${lvHTML}
      <div class="kv"><div><small>Income</small>${fmt(fishIncome(f.level, this.game.mods))}/s</div><div><small>Fishdex</small>${this.game.state.discovered.length}/${MAX_LEVEL}</div></div>
      <div class="btns"><button class="btn big" data-act="ok">${lv ? 'Collect' : 'Awesome!'}</button></div></div>`);
    this.animateBigFish(f.level);
  }

  animateBigFish(level) {
    const c = document.getElementById('bigFish');
    if (!c) return;
    const ctx = c.getContext('2d');
    const start = performance.now();
    {
      const loop = (t) => {
        if (!document.body.contains(c)) return;
        const k = (t - start) / 1000;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.save();
        ctx.translate(200, 165 + Math.sin(k * 2) * 8);
        const pop = Math.min(1, k * 3);
        const sc = 3.6 * (0.6 + 0.4 * pop + Math.sin(Math.min(1, k * 3) * Math.PI) * 0.15);
        ctx.scale(sc, sc);
        drawFish(ctx, level, (k * 1.2) % 1);
        ctx.restore();
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }

  rewardModal(title, r) {
    const lines = [];
    if (r.coinsAmount) lines.push(`<div class="reward-line">${coinHTML}+${fmt(r.coinsAmount)}</div>`);
    if (r.pearls) lines.push(`<div class="reward-line">${pearlHTML}+${r.pearls}</div>`);
    if (r.fishLevel) lines.push(`<div class="reward-line"><img src="${fishIconURL(r.fishLevel, 96)}" style="width:60px;height:48px" alt="">${esc(fishByLevel(r.fishLevel).name)}</div>`);
    this.queueModal(() => this.showModal(`<div class="rays"></div><div class="stack"><h3>${esc(title)}</h3>${lines.join('')}<div class="btns"><button class="btn big" data-act="ok">Yay!</button></div></div>`));
  }

  offlineModal(off) {
    const g = this.game;
    this.queueModal(() => this.showModal(`<div class="stack"><h3>Welcome back!</h3>
      <p>Your fish kept swimming for ${fmtTime(off.seconds)} while you were away.</p>
      <div class="reward-line">${coinHTML}+${fmt(off.coins)}</div>
      <div class="btns"><button class="btn big" data-act="take">Collect</button>
      <button class="btn pearl ${g.state.pearls >= 5 ? '' : 'off'}" data-act="double">x2 for ${pearlHTML}5</button></div></div>`, {
      take: () => { g.collectOffline(false); this.audio.play('coin'); this.bumpCoins(); },
      double: () => {
        if (g.state.pearls < 5) { this.toast('Not enough pearls'); return true; }
        g.collectOffline(true); this.audio.play('coin'); this.bumpCoins(); return false;
      },
    }));
  }

  dailyModal() {
    const g = this.game;
    const ds = dailyStatus(g.state, g.now());
    if (!ds.canClaim) return;
    const r = DAILY_REWARDS[ds.dayIndex];
    const what = r.pearls ? `${pearlHTML}${r.pearls} pearls` : r.fish ? `${icon('gift')} A free fish` : `${coinHTML}Coins`;
    this.queueModal(() => this.showModal(`<div class="rays"></div><div class="stack"><p style="margin:0;font-weight:800;color:#ff9f43">DAILY REWARD · DAY ${ds.dayIndex + 1}</p>
      <h3>Welcome!</h3><div class="reward-line" style="font-size:20px">${what}</div>
      <div class="btns"><button class="btn big orange" data-act="claim">Claim</button></div></div>`, {
      claim: () => {
        const res = g.claimDaily();
        if (res) this.rewardModal(`Day ${ds.dayIndex + 1} reward`, res);
      },
    }));
  }

  fishModal(level) {
    const g = this.game;
    const f = fishByLevel(level);
    const known = g.state.discovered.includes(level);
    const R = RARITIES[f.rarity];
    const table = catchTable(g.state, g.mods);
    const odds = table.find((r) => r.level === level);
    const html = known ? `<div class="stack"><h3>${esc(f.name)}</h3><canvas class="big-fish" id="bigFish" width="400" height="320"></canvas>
      <span class="rar" style="background:${R.color};font-size:13px">${R.name} · Lv ${f.level}</span><p>${esc(f.blurb)}</p>
      <div class="kv"><div><small>Income</small>${fmt(fishIncome(level, g.mods))}/s</div>
      <div><small>Shop price</small>${level <= maxBuyLevel(g.state) ? fmt(fishPrice(g.state, level, g.mods)) : 'Merge only'}</div>
      <div><small>Catch chance</small>${odds ? `${(odds.p * 100).toFixed(odds.p < 0.01 ? 2 : 1)}%` : 'Not now'}</div>
      <div><small>Merges into</small>${level < MAX_LEVEL ? (g.state.discovered.includes(level + 1) ? esc(fishByLevel(level + 1).name) : '???') : 'Final form!'}</div></div>
      <div class="btns"><button class="btn big" data-act="ok">Close</button></div></div>`
      : `<div class="stack"><h3>???</h3><img src="${fishIconURL(level, 200, true)}" style="width:200px" alt=""><span class="rar" style="background:${R.color};font-size:13px">${R.name} · Lv ${level}</span>
      <p>Merge two Lv ${level - 1} fish or try fishing to discover this species.</p>
      <div class="btns"><button class="btn big" data-act="ok">OK</button></div></div>`;
    this.queueModal(() => { this.showModal(html); if (known) this.animateBigFish(level); });
  }

  /** Tap a fish on the table: it jumps into the track to swim, or comes back. */
  toggleSwim(slot) {
    const g = this.game;
    const f = g.state.board[slot];
    if (!f) return;
    const fish = fishByLevel(f.level);
    const r = g.toggleSwim(slot);
    if (r.ok && r.swimming) {
      this.audio.play('splash');
      this.toast(`${fish.name} is swimming · +${fmt(fishIncome(f.level, g.mods))}/s`);
      if (this.tutorial) this.tutorial.event('swim');
    } else if (r.ok) {
      this.audio.play('pop');
      this.toast(`${fish.name} is back on the table`);
    } else if (r.reason === 'full') {
      this.audio.play('error');
      this.toast(`The track is full (${g.mods.capacity}). Tap a gray fish to bring it back first.`, 2800);
    }
  }

  bumpLevel() {
    const el = $('lvlBtn');
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  }

  showPlayerLevel() {
    const s = this.game.state;
    const st = s.stats;
    const nextBuy = s.highest + (5 - ((s.highest - 1) % 5));
    this.queueModal(() => this.showModal(`<div class="stack"><h3>Level ${s.highest}</h3>
      <p>Your level is your best fish: <b>${esc(fishByLevel(s.highest).name)}</b>. Merge or catch a Lv ${Math.min(MAX_LEVEL, s.highest + 1)} fish to level up.</p>
      <p>You can catch fish up to Lv ${s.highest} — the higher your level, the better your catches. The BUY fish is Lv ${maxBuyLevel(s)}${s.highest < MAX_LEVEL ? ` and improves at level ${nextBuy}` : ''}.</p>
      <div class="kv"><div><small>Merges</small>${fmt(st.merges)}</div><div><small>Fish caught</small>${fmt(st.catches)}</div>
      <div><small>Fish bought</small>${fmt(st.bought)}</div><div><small>Upgrades</small>${fmt(st.upgrades)}</div>
      <div><small>Coins earned</small>${fmt(st.earned)}</div><div><small>Best fish</small>Lv ${s.highest}</div></div>
      <div class="btns"><button class="btn big" data-act="ok">OK</button></div></div>`));
  }

  openSettings() {
    const s = this.game.state.settings;
    const row = (k, ic, label) => `<div class="toggle-row"><span><span data-icon="${ic}">${icon(ic)}</span>${label}</span><button class="switch ${s[k] ? 'on' : ''}" data-act="toggle" data-k="${k}" aria-label="${label}"></button></div>`;
    this.queueModal(() => this.showModal(`<div class="stack"><h3>Settings</h3><div style="margin:10px 0">
      ${row('sound', 'sound', 'Sound effects')}${row('music', 'music', 'Music')}${row('vibrate', 'vibrate', 'Vibration')}</div>
      <div class="btns"><button class="btn blue" data-act="tutorial">Replay tutorial</button><button class="btn" data-act="save">Save now</button></div>
      <div class="btns"><button class="btn danger" data-act="reset">Reset progress</button></div>
      <p style="font-size:12px;margin-top:10px">${this.cloudStatus === 'on' ? 'Progress saves automatically to your Claude account and this device.' : this.cloudStatus === 'connecting' ? 'Connecting your account save… progress is saved on this device.' : 'Progress saves automatically on this device.'}</p>
      <div class="btns"><button class="btn big" data-act="ok">Done</button></div></div>`, {
      toggle: (b) => {
        const k = b.dataset.k;
        s[k] = !s[k];
        b.classList.toggle('on', s[k]);
        if (k === 'sound') this.audio.setSfx(s.sound);
        if (k === 'music') this.audio.setMusic(s.music);
        this.game.save();
        return true;
      },
      save: () => { this.game.save(); if (this.cloud) this.cloud.push(true); this.toast('Game saved!'); return true; },
      tutorial: () => { if (this.tutorial) this.tutorial.start(true); },
      reset: () => {
        this.queueModal(() => this.showModal(`<div class="stack"><h3>Reset everything?</h3><p>All fish, coins, upgrades and progress will be erased. This cannot be undone.</p>
          <div class="btns"><button class="btn" data-act="ok">Cancel</button><button class="btn danger" data-act="yes">Reset</button></div></div>`, {
          yes: () => { this.game.reset(); this.toast('Progress reset. Have fun!'); if (this.tutorial) this.tutorial.start(true); },
        }));
      },
    }));
  }
}
