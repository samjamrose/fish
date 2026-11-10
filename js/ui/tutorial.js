// First-time player tutorial with a spotlight ring and animated hand.
import { slotRect } from '../render/layout.js';

const $ = (id) => document.getElementById(id);

export class Tutorial {
  constructor(game, ui, scene) {
    this.game = game;
    this.ui = ui;
    this.scene = scene;
    this.steps = [
      { text: 'Welcome to <b>Fish Merge</b>! Tap <b>BUY</b> to get your first fish.', target: () => $('buyBtn'), until: 'buy' },
      { text: 'Great! Buy <b>one more</b> fish.', target: () => $('buyBtn'), until: 'buy', ready: () => this.pairExists() ? 'skip' : true },
      { text: 'Two identical fish <b>merge</b> into a better one. <b>Drag</b> one fish onto the other!', target: () => this.pairRect(), drag: true, until: 'merge' },
      { text: '<b>Tap</b> your fish to send it <b>swimming</b> around the track. Swimming fish earn coins, even while you are away. Tap it again to bring it back.', target: () => this.fishRect(), until: 'swim' },
      { text: 'Swimming fish turn gray on the table. Higher-level fish swim faster! <b>Tap</b> a fish in the water for bonus coins.', target: () => this.trackRect(), until: 'tap', button: 'Got it' },
      { text: 'Now let\'s go fishing! Tap <b>CAST</b>.', target: () => $('fishBtn'), until: 'fish' },
      { text: 'When the bobber dips, tap <b>HOOK!</b> Then <b>hold</b> to reel — let go when the tension bar turns red.', target: () => this.pondRect(), until: 'fishDone' },
      { text: 'Spend coins on <b>Upgrades</b> to earn more, fish better and unlock new places.', target: () => document.querySelector('[data-panel="upgrades"]'), until: 'panel:upgrades' },
      { text: 'You\'re all set! Your <b>level</b> (top left) is your best fish. Level up to catch better fish and reach prehistoric and mythical creatures! Check <b>Missions</b> for daily rewards.', target: null, until: null, button: 'Let\'s go!' },
    ];
    $('tutSkip').addEventListener('click', () => this.finish());
    game.on('merge', () => this.event('merge'));
    game.on('tap', () => this.event('tap'));
    game.on('fishing', ({ event }) => { if (['caught', 'snapped', 'escaped', 'missed', 'early'].includes(event)) this.event('fishDone'); });
  }

  get active() { return this.game.state.tutorial >= 0 && this.game.state.tutorial < this.steps.length; }

  start(force = false) {
    if (force) this.game.state.tutorial = 0;
    if (!this.active) return;
    $('tutorial').hidden = false;
    this.show();
  }

  pairExists() {
    const b = this.game.state.board;
    const seen = {};
    for (let i = 0; i < this.game.slots; i++) if (b[i]) { if (seen[b[i].level] !== undefined) return [seen[b[i].level], i]; seen[b[i].level] = i; }
    return null;
  }

  rectOf(x, y, w, h) {
    const c = this.scene.canvas.getBoundingClientRect();
    return { left: c.left + x, top: c.top + y, width: w, height: h };
  }

  pairRect() {
    const p = this.pairExists();
    if (!p) return null;
    const a = slotRect(this.scene.layout, p[0]), b = slotRect(this.scene.layout, p[1]);
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    this.dragVec = { from: a, to: b };
    return this.rectOf(x, y, Math.max(a.x, b.x) + a.w - x, Math.max(a.y, b.y) + a.h - y);
  }

  fishRect() {
    const b = this.game.state.board;
    const i = b.findIndex((f, k) => f && k < this.game.slots && !f.swim);
    if (i < 0) return null;
    const r = slotRect(this.scene.layout, i);
    return this.rectOf(r.x, r.y, r.w, r.h);
  }

  trackRect() {
    const L = this.scene.layout;
    return this.rectOf(L.outer.x, L.outer.y, L.outer.w, L.lane + 4);
  }

  pondRect() {
    const p = this.scene.layout.pond;
    return this.rectOf(p.x, p.y, p.w, p.h);
  }

  show() {
    const step = this.steps[this.game.state.tutorial];
    if (!step) return this.finish();
    if (step.ready) {
      const r = step.ready();
      if (r === 'skip') { this.game.state.tutorial++; return this.show(); }
    }
    $('tutText').innerHTML = step.text + (step.button ? `<br><button class="btn" id="tutNext" style="margin-top:6px">${step.button}</button>` : '');
    const nb = document.getElementById('tutNext');
    if (nb) nb.addEventListener('click', () => this.advance());
    this.place();
  }

  place() {
    if (!this.active) return;
    const step = this.steps[this.game.state.tutorial];
    const el = step.target ? step.target() : null;
    const ring = $('tutRing'), hand = $('tutHand'), box = $('tutBox');
    const r = el ? (el.getBoundingClientRect ? el.getBoundingClientRect() : el) : null;
    if (!r || this.ui.modalOpen || (this.ui.panel && step.until !== 'panel:upgrades')) {
      ring.style.display = 'none'; hand.style.display = 'none';
      box.style.display = this.ui.modalOpen || this.ui.panel ? 'none' : '';
      box.style.top = '30%';
      return;
    }
    box.style.display = '';
    ring.style.display = '';
    const pad = 6;
    Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    hand.style.display = '';
    hand.classList.toggle('drag', !!step.drag);
    if (step.drag && this.dragVec) {
      const c = this.scene.canvas.getBoundingClientRect();
      const a = this.dragVec.from, b = this.dragVec.to;
      hand.style.left = `${c.left + a.cx - 10}px`;
      hand.style.top = `${c.top + a.cy - 5}px`;
      hand.style.setProperty('--dx', `${b.cx - a.cx}px`);
      hand.style.setProperty('--dy', `${b.cy - a.cy}px`);
    } else {
      hand.style.left = `${r.left + r.width / 2 - 10}px`;
      hand.style.top = `${r.top + r.height / 2 - 4}px`;
    }
    // keep the box at the top or bottom edge of the play area, away from the target
    const stage = document.getElementById('stage').getBoundingClientRect();
    const boxH = box.offsetHeight || 90;
    const targetMid = r.top + r.height / 2;
    box.style.top = targetMid > stage.top + stage.height / 2 ? `${stage.top + 6}px` : `${stage.bottom - boxH - 6}px`;
  }

  event(name) {
    if (!this.active) return;
    const step = this.steps[this.game.state.tutorial];
    if (step.until === name) this.advance();
    else this.place();
  }

  advance() {
    this.game.state.tutorial++;
    this.game.save();
    if (!this.active) return this.finish();
    setTimeout(() => this.show(), 250);
  }

  finish() {
    this.game.state.tutorial = -1;
    this.game.save();
    $('tutorial').hidden = true;
    this.ui.dailyModal();
  }
}
