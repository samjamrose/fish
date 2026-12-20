// Entry point: creates the game, renderer, audio and UI, then runs the main loop.
import { Game } from './systems/game.js';
import { Scene } from './render/scene.js';
import { Audio } from './audio.js';
import { UI } from './ui/ui.js';
import { Tutorial } from './ui/tutorial.js';
import { fmt } from './ui/format.js';
import { offlineEarnings } from './systems/economy.js';
import { CloudSave } from './systems/cloud.js';

const game = new Game();
const audio = new Audio();
audio.sfxOn = game.state.settings.sound;
audio.musicOn = game.state.settings.music;

let ui = null;
const scene = new Scene(document.getElementById('game'), game, audio, {
  fmt,
  onFirstInput: () => audio.unlock(),
  onLayout: () => ui && ui.positionFishButton(),
  onSlotTap: (slot) => ui.toggleSwim(slot),
  onPondPress: (down) => ui.pressFishing(down),
  onSell: (slot) => {
    const refund = game.sell(slot);
    if (!refund) { audio.play('error'); ui.toast('Keep at least one fish!'); }
  },
  onDrop: (res) => {
    if (res.type === 'move' || res.type === 'swap') audio.play('drop');
  },
});
ui = new UI(game, audio, scene);
const tutorial = new Tutorial(game, ui, scene);
ui.tutorial = tutorial;

// Keep the app height correct on iOS Safari (address bar changes the viewport).
function fitHeight() {
  document.documentElement.style.setProperty('--app-h', `${window.innerHeight}px`);
  scene.resize();
  ui.positionFishButton();
  tutorial.place();
}
window.addEventListener('resize', fitHeight);
window.addEventListener('orientationchange', () => setTimeout(fitHeight, 200));
fitHeight();

// Block page scrolling / pinch zoom gestures during play.
document.addEventListener('touchmove', (e) => {
  if (!e.target.closest('.sheet-body, .modal')) e.preventDefault();
}, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('pointerdown', () => audio.unlock(), { once: true });

// ----- welcome flows -----
if (game.offline) ui.offlineModal(game.offline);
if (game.isNew) {
  game.state.tutorial = 0;
  game.discover(1, 'start');
  setTimeout(() => tutorial.start(), 300);
} else if (tutorial.active) setTimeout(() => tutorial.start(), 300);
if (!tutorial.active) setTimeout(() => ui.dailyModal(), 400);

// ----- account save (private to each player, follows them across devices) -----
const cloud = new CloudSave(game, {
  onStatus: (s) => { ui.cloudStatus = s; },
  onRestore: (raw) => {
    game.loadState(raw);
    audio.setSfx(game.state.settings.sound);
    audio.setMusic(game.state.settings.music);
    if (tutorial.active) tutorial.start(); else document.getElementById('tutorial').hidden = true;
    ui.toast('Your saved progress was restored');
    if (game.offline) ui.offlineModal(game.offline);
  },
});
let cloudTimer = null;
const cloudSoon = () => { clearTimeout(cloudTimer); cloudTimer = setTimeout(() => cloud.push(), 3000); };
for (const ev of ['merge', 'buy', 'upgrade', 'catch', 'swim', 'sell', 'reward', 'env', 'levelUp']) game.on(ev, cloudSoon);
game.on('reset', () => cloud.push(true));
ui.cloud = cloud;
setTimeout(() => cloud.start(), 0);

// ----- main loop -----
let last = performance.now();
let slowT = 0;
let saveT = 0;
let cloudTick = 0;
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.25) dt = 0.25; // tab was in background; offline handler covers long gaps
  game.tick(dt);
  scene.update(dt);
  scene.draw();
  ui.update();
  slowT += dt;
  if (slowT > 0.5) { slowT = 0; ui.slowUpdate(); tutorial.place(); }
  saveT += dt;
  if (saveT > 5) { saveT = 0; game.save(); cloudTick += 5; if (cloudTick >= 30) { cloudTick = 0; cloud.push(); } }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ----- saving & returning from background -----
function onHide() {
  game.save();
  audio.suspend();
  // coins keep growing, so always send the latest totals when leaving (at most every 5 s)
  if (Date.now() - cloud.lastPush > 5000) cloud.push(true);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) onHide();
  else {
    audio.resume();
    const away = Date.now() - game.state.lastTick;
    if (away > 60 * 1000) {
      const off = offlineEarnings(game.state, game.mods, away);
      if (off.coins > 0) { game.offline = off; ui.offlineModal(off); }
    }
    game.state.lastTick = Date.now();
    last = performance.now();
    if (!tutorial.active) ui.dailyModal();
  }
});
window.addEventListener('pagehide', () => { game.save(); if (Date.now() - cloud.lastPush > 5000) cloud.push(true); });
window.addEventListener('beforeunload', () => game.save());

// Debug/testing hook (used by automated browser tests).
window.__fish = { game, scene, ui, audio, tutorial, cloud };
