// Screen layout + racetrack geometry. Pure math, no drawing.
import { MAX_SLOTS } from '../systems/state.js';

/** Rounded-rectangle loop parametrized by arc length (clockwise, starting bottom-center going left). */
export class TrackPath {
  constructor(x, y, w, h, r) {
    Object.assign(this, { x, y, w, h, r: Math.min(r, w / 2, h / 2) });
    const sx = this.w - 2 * this.r; // straight lengths
    const sy = this.h - 2 * this.r;
    const arc = (Math.PI / 2) * this.r;
    // segments in travel order (counter-clockwise on screen: bottom → left → top → right)
    this.segs = [
      { type: 'line', len: sx / 2, x0: x + w / 2, y0: y + h, dx: -1, dy: 0 },
      { type: 'arc', len: arc, cx: x + this.r, cy: y + h - this.r, a0: Math.PI / 2, da: Math.PI / 2 },
      { type: 'line', len: sy, x0: x, y0: y + h - this.r, dx: 0, dy: -1 },
      { type: 'arc', len: arc, cx: x + this.r, cy: y + this.r, a0: Math.PI, da: Math.PI / 2 },
      { type: 'line', len: sx, x0: x + this.r, y0: y, dx: 1, dy: 0 },
      { type: 'arc', len: arc, cx: x + w - this.r, cy: y + this.r, a0: -Math.PI / 2, da: Math.PI / 2 },
      { type: 'line', len: sy, x0: x + w, y0: y + this.r, dx: 0, dy: 1 },
      { type: 'arc', len: arc, cx: x + w - this.r, cy: y + h - this.r, a0: 0, da: Math.PI / 2 },
      { type: 'line', len: sx / 2, x0: x + w - this.r, y0: y + h, dx: -1, dy: 0 },
    ];
    this.length = this.segs.reduce((a, s) => a + s.len, 0);
  }

  /** Point + heading angle at arc length s. `offset` shifts sideways (+ = outward). */
  at(s, offset = 0) {
    s = ((s % this.length) + this.length) % this.length;
    for (const g of this.segs) {
      if (s <= g.len || g === this.segs[this.segs.length - 1]) {
        if (g.type === 'line') {
          // outward normal for counter-clockwise travel = rotate heading by +90° (dy, -dx)
          const nx = g.dy, ny = -g.dx;
          return { x: g.x0 + g.dx * s + nx * offset, y: g.y0 + g.dy * s + ny * offset, angle: Math.atan2(g.dy, g.dx) };
        }
        const a = g.a0 + (g.da * s) / g.len;
        const rr = this.r + offset;
        return { x: g.cx + Math.cos(a) * rr, y: g.cy + Math.sin(a) * rr, angle: a + Math.PI / 2 };
      }
      s -= g.len;
    }
    return { x: this.x, y: this.y, angle: 0 };
  }

  /** Trace the path on a canvas context (inset by d; positive = inward). */
  trace(ctx, d = 0, begin = true) {
    const x = this.x + d, y = this.y + d, w = this.w - 2 * d, h = this.h - 2 * d, r = Math.max(2, this.r - d);
    if (begin) ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}

export function computeLayout(W, H, slots) {
  const m = 6;
  const lane = Math.round(Math.max(38, Math.min(62, Math.min(W, H) * 0.125)));
  const outer = { x: m, y: m, w: W - 2 * m, h: H - 2 * m };
  const rOuter = Math.min(outer.w, outer.h) * 0.3;
  const track = new TrackPath(outer.x + lane / 2, outer.y + lane / 2, outer.w - lane, outer.h - lane, rOuter - lane / 2);
  const pad = 8;
  const inner = { x: outer.x + lane + pad, y: outer.y + lane + pad, w: outer.w - 2 * lane - 2 * pad, h: outer.h - 2 * lane - 2 * pad };
  const strip = Math.max(30, Math.min(40, inner.h * 0.08));
  const pondH = Math.max(84, Math.min(170, inner.h * 0.25));
  const pond = { x: inner.x, y: inner.y, w: inner.w, h: pondH };
  const gridTop = pond.y + pond.h + 8;
  const gridAvailH = inner.y + inner.h - strip - 6 - gridTop;
  const shown = Math.min(MAX_SLOTS, slots + 4); // active slots + a row of locked previews
  // try 4 and 5 columns, keep the larger cell
  let best = null;
  for (const cols of [4, 5]) {
    const count = cols === 4 ? Math.min(MAX_SLOTS, Math.ceil(shown / 4) * 4) : Math.min(MAX_SLOTS, Math.ceil(shown / 5) * 5);
    const rows = Math.ceil(count / cols);
    const cell = Math.floor(Math.min(inner.w / cols, gridAvailH / rows, 92));
    if (!best || cell > best.cell + 2) best = { cols, rows, cell, count };
  }
  const { cols, rows, cell } = best;
  const gw = cols * cell, gh = rows * cell;
  const grid = { x: inner.x + (inner.w - gw) / 2, y: gridTop + Math.max(0, (gridAvailH - gh) / 2), w: gw, h: gh, cols, rows, cell, count: best.count };
  const stripY = inner.y + inner.h - strip;
  return {
    W, H, lane, outer, rOuter, track, inner, pond, grid,
    strip: { x: inner.x, y: stripY, w: inner.w, h: strip },
    spawner: { x: inner.x + strip * 0.6, y: stripY + strip / 2, r: strip * 0.42 },
    trash: { x: inner.x + inner.w - strip * 0.6, y: stripY + strip / 2, r: strip * 0.48 },
    fishSize: lane * 1.05,
  };
}

export function slotRect(layout, i) {
  const g = layout.grid;
  const c = i % g.cols, r = Math.floor(i / g.cols);
  return { x: g.x + c * g.cell, y: g.y + r * g.cell, w: g.cell, h: g.cell, cx: g.x + c * g.cell + g.cell / 2, cy: g.y + r * g.cell + g.cell / 2 };
}

export function slotAt(layout, x, y) {
  const g = layout.grid;
  if (x < g.x || y < g.y || x >= g.x + g.w || y >= g.y + g.h) return -1;
  const i = Math.floor((y - g.y) / g.cell) * g.cols + Math.floor((x - g.x) / g.cell);
  return i < g.count ? i : -1;
}
