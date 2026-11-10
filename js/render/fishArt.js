// Procedural fish artwork for Fish Merge.
//
// Every species is drawn with Canvas 2D paths in a 100 x 80 design box centred
// on the origin, facing RIGHT (head toward +x). Everything stays inside
// x ∈ [-50, 50], y ∈ [-40, 40]. The caller scales / translates the context.
//
//   drawFish(ctx, level, phase, opts)   – draw directly into any context
//   getFishSprite(level, size, frame, frames, silhouette) – cached canvas
//   fishIconURL(level, size, silhouette) – cached PNG data URL
//
// `phase` ∈ [0, 1) drives looping animation (sin(2π·phase) based, so phase 0
// and phase 1 are identical).

import { FISH } from '../data/fish.js';

const TAU = Math.PI * 2;
const OUT = '#1b2a3a';      // outline colour
const LW = 2.7;             // outline width (design units)

let SIL = false;            // true while drawing the silhouette pass (decor off)
let PX = 1;                 // device pixels per design unit (for shadowBlur)

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function stroke(ctx, w = LW, color = OUT) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

function paint(ctx, fill, w = LW) {
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (w) stroke(ctx, w);
}

function addStops(g, cols) {
  cols.forEach((c, i) => {
    if (Array.isArray(c)) g.addColorStop(c[0], c[1]);
    else g.addColorStop(cols.length === 1 ? 0 : i / (cols.length - 1), c);
  });
  return g;
}

function lin(ctx, x0, y0, x1, y1, ...cols) {
  return addStops(ctx.createLinearGradient(x0, y0, x1, y1), cols);
}

function rad(ctx, x, y, r, ...cols) {
  return addStops(ctx.createRadialGradient(x, y, 0, x, y, r), cols);
}

function ell(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, TAU);
}

function circ(ctx, x, y, r) { ell(ctx, x, y, r, r); }

function dot(ctx, x, y, r, color) {
  circ(ctx, x, y, r);
  ctx.fillStyle = color;
  ctx.fill();
}

// Soft radial glow. `color` is a hex colour.
function aura(ctx, x, y, r, color, a = 0.55, ry = r) {
  if (SIL) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / r);
  ctx.fillStyle = rad(ctx, 0, 0, r, [0, rgba(color, a)], [0.45, rgba(color, a * 0.45)], [1, rgba(color, 0)]);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// Four-point twinkle star.
function sparkle(ctx, x, y, s, color = '#ffffff', a = 1) {
  if (SIL || s <= 0.05 || a <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x, y, x + s, y);
  ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y);
  ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function withGlow(ctx, color, blur, fn) {
  ctx.save();
  if (!SIL) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * PX;
  }
  fn();
  ctx.restore();
}

function clipTo(ctx, build, fn) {
  if (SIL) return;
  ctx.save();
  build();
  ctx.clip();
  fn();
  ctx.restore();
}

// Build several shapes into ONE path (for clipping to a union of shapes).
// All builders here wind the same (clockwise) way, so nonzero fill = union.
function multi(ctx, ...builders) {
  ctx.beginPath();
  ctx.beginPath = () => {};
  try { for (const b of builders) b(); } finally { delete ctx.beginPath; }
}

// Big friendly eye: white sclera, dark pupil (optional coloured iris), specular dot.
function eye(ctx, x, y, r, o = {}) {
  const { iris = null, look = 0.28, lookY = 0.05, white = '#ffffff', angry = 0, glow = null, pupil = OUT, slit = false } = o;
  if (glow) aura(ctx, x, y, r * 2.8, glow, 0.6);
  circ(ctx, x, y, r);
  paint(ctx, white, LW * 0.8);
  if (SIL) return;
  const pr = r * 0.6;
  const px = x + r * look;
  const py = y + r * lookY;
  if (iris) {
    circ(ctx, px, py, pr);
    ctx.fillStyle = iris;
    ctx.fill();
    if (slit) { ell(ctx, px, py, pr * 0.28, pr * 0.85); ctx.fillStyle = pupil; ctx.fill(); }
    else dot(ctx, px, py, pr * 0.55, pupil);
  } else {
    dot(ctx, px, py, pr, pupil);
  }
  dot(ctx, px + pr * 0.32, py - pr * 0.38, Math.max(0.8, pr * 0.36), '#ffffff');
  dot(ctx, px - pr * 0.35, py + pr * 0.4, Math.max(0.4, pr * 0.14), 'rgba(255,255,255,0.8)');
  if (angry) {
    ctx.beginPath();
    ctx.moveTo(x - r * 1.05, y - r * (0.95 + 0.35 * angry));
    ctx.lineTo(x + r * 1.0, y - r * 0.55);
    stroke(ctx, LW * 1.1);
  }
}

// Glossy highlight ellipse.
function shine(ctx, x, y, rx, ry, rot = 0, a = 0.5) {
  if (SIL) return;
  ell(ctx, x, y, rx, ry, rot);
  ctx.fillStyle = `rgba(255,255,255,${a})`;
  ctx.fill();
  dot(ctx, x + rx * 0.75, y - ry * 0.1, Math.min(rx, ry) * 0.45, `rgba(255,255,255,${Math.min(1, a + 0.25)})`);
}

function smile(ctx, x, y, s, w = LW * 0.8) {
  if (SIL) return;
  ctx.beginPath();
  ctx.moveTo(x + s * 0.15, y - s * 0.15);
  ctx.quadraticCurveTo(x - s * 0.3, y + s * 0.65, x - s, y + s * 0.15);
  stroke(ctx, w);
}

function gill(ctx, x, y, h, a = 0.55) {
  if (SIL) return;
  ctx.beginPath();
  ctx.moveTo(x + h * 0.2, y - h);
  ctx.quadraticCurveTo(x - h * 0.45, y, x + h * 0.2, y + h);
  stroke(ctx, LW * 0.75, rgba(OUT, a));
}

// Quadratic fin: base0 -> (ctrl) -> apex -> (ctrl) -> base1.
function finPath(ctx, p) {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  ctx.quadraticCurveTo(p[2], p[3], p[4], p[5]);
  ctx.quadraticCurveTo(p[6], p[7], p[8], p[9]);
  ctx.closePath();
}

function fin(ctx, p, fill, rays = 3) {
  finPath(ctx, p);
  ctx.fillStyle = fill;
  ctx.fill();
  if (rays && !SIL) {
    ctx.save();
    finPath(ctx, p);
    ctx.clip();
    ctx.beginPath();
    for (let i = 1; i <= rays; i++) {
      const k = i / (rays + 1);
      const bx = p[0] + (p[8] - p[0]) * k, by = p[1] + (p[9] - p[1]) * k;
      const tx = p[4] + (p[8] - p[4]) * k * 0.9, ty = p[5] + (p[9] - p[5]) * k * 0.9;
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + (tx - bx) * 1.3, by + (ty - by) * 1.3);
    }
    stroke(ctx, 1.1, 'rgba(27,42,58,0.22)');
    ctx.restore();
  }
  finPath(ctx, p);
  stroke(ctx);
}

// Petal pectoral fin rooted at (x, y), pointing along `ang`.
function pec(ctx, x, y, len, fill, ang = 2.5, w = 0, wid = 0.45) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang + w * 0.22);
  const h = len * wid;
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.35);
  ctx.quadraticCurveTo(len * 0.55, -h * 0.9, len, -h * 0.1);
  ctx.quadraticCurveTo(len * 0.98, h * 0.6, len * 0.55, h * 0.45);
  ctx.quadraticCurveTo(len * 0.25, h * 0.45, 0, h * 0.35);
  ctx.closePath();
  paint(ctx, fill, LW * 0.85);
  ctx.restore();
}

// Generic fish body. Head at `nose`, peduncle at `tail`.
function bodyPath(ctx, b, open = false) {
  const nose = b.nose ?? 40, tail = b.tail ?? -30;
  const top = b.top ?? 16, bot = b.bot ?? 14, ph = b.ph ?? 4.5;
  const hx = b.hx ?? 6, hb = b.hb ?? hx;
  const blunt = b.blunt ?? 0.55, bluntB = b.bluntB ?? blunt;
  const ny = b.ny ?? 0, ft = b.ft ?? 0.5, rt = b.rt ?? 0.45;
  ctx.beginPath();
  ctx.moveTo(nose, ny);
  ctx.bezierCurveTo(nose, ny - top * blunt, hx + (nose - hx) * ft, -top, hx, -top);
  ctx.bezierCurveTo(hx - (hx - tail) * rt, -top, tail + (hx - tail) * 0.25, -ph, tail, -ph);
  if (open) ctx.moveTo(tail, ph); else ctx.lineTo(tail, ph);
  ctx.bezierCurveTo(tail + (hb - tail) * 0.25, ph, hb - (hb - tail) * rt, bot, hb, bot);
  ctx.bezierCurveTo(hb + (nose - hb) * ft, bot, nose, ny + bot * bluntB, nose, ny);
  if (!open) ctx.closePath();
}

// Tail fin attached at peduncle x. w = wag (-1..1).
function tailFin(ctx, x, w, t) {
  const { type = 'fork', len = 18, spread = 14, ph = 4.5, fill = '#9cc', ang = 0.18, deco = null, rays = 4, flex = 0.22 } = t;
  ctx.save();
  ctx.translate(x + 4, 0);
  ctx.rotate(w * ang);
  const L = -(len + 4), f = w * len * flex, s = spread;
  const build = () => {
    ctx.beginPath();
    ctx.moveTo(0, -ph);
    switch (type) {
      case 'square':
        ctx.quadraticCurveTo(L * 0.5, -ph - s * 0.3, L, -s + f);
        ctx.quadraticCurveTo(L * 0.86, f, L, s + f);
        ctx.quadraticCurveTo(L * 0.5, ph + s * 0.3, 0, ph);
        break;
      case 'round':
        ctx.bezierCurveTo(L * 0.4, -s, L * 1.05, -s * 0.95 + f, L, f);
        ctx.bezierCurveTo(L * 1.05, s * 0.95 + f, L * 0.4, s, 0, ph);
        break;
      case 'fan':
        ctx.bezierCurveTo(L * 0.3, -ph - s * 0.3, L * 0.7, -s * 1.05, L * 0.95, -s + f);
        ctx.bezierCurveTo(L * 1.12, -s * 0.4 + f, L * 1.12, s * 0.4 + f, L * 0.95, s + f);
        ctx.bezierCurveTo(L * 0.7, s * 1.05, L * 0.3, ph + s * 0.3, 0, ph);
        break;
      case 'lunate':
        ctx.quadraticCurveTo(L * 0.55, -s * 0.35, L, -s + f);
        ctx.quadraticCurveTo(L * 0.42, f * 0.4, L, s + f);
        ctx.quadraticCurveTo(L * 0.55, s * 0.35, 0, ph);
        break;
      case 'shark':
        ctx.quadraticCurveTo(L * 0.5, -s * 0.4, L, -s + f);
        ctx.quadraticCurveTo(L * 0.7, -s * 0.15 + f * 0.6, L * 0.52, s * 0.1 + f * 0.4);
        ctx.quadraticCurveTo(L * 0.62, s * 0.35 + f * 0.5, L * 0.7, s * 0.62 + f * 0.6);
        ctx.quadraticCurveTo(L * 0.3, s * 0.35, 0, ph);
        break;
      case 'veil':
        ctx.bezierCurveTo(L * 0.3, -ph - s * 0.6, L * 0.75, -s * 0.9 + f, L * 0.95, -s * 0.45 + f);
        ctx.quadraticCurveTo(L * 1.08, -s * 0.1 + f * 1.2, L * 0.98, s * 0.25 + f * 1.2);
        ctx.quadraticCurveTo(L * 1.04, s * 0.7 + f * 1.4, L * 0.82, s * 1.0 + f * 1.3);
        ctx.quadraticCurveTo(L * 0.7, s * 0.75 + f, L * 0.55, s * 0.92 + f);
        ctx.bezierCurveTo(L * 0.35, s * 0.6, L * 0.2, ph + s * 0.2, 0, ph);
        break;
      case 'tri':
        ctx.quadraticCurveTo(L * 0.3, -s * 0.9, L * 0.68, -s + f);
        ctx.quadraticCurveTo(L * 0.6, -s * 0.4 + f, L * 0.74, -s * 0.2 + f);
        ctx.quadraticCurveTo(L * 1.02, -s * 0.22 + f, L * 1.04, f);
        ctx.quadraticCurveTo(L * 1.02, s * 0.22 + f, L * 0.74, s * 0.2 + f);
        ctx.quadraticCurveTo(L * 0.6, s * 0.4 + f, L * 0.68, s + f);
        ctx.quadraticCurveTo(L * 0.3, s * 0.9, 0, ph);
        break;
      default: // fork
        ctx.quadraticCurveTo(L * 0.45, -ph - s * 0.25, L, -s + f);
        ctx.quadraticCurveTo(L * 0.72, -s * 0.15 + f * 0.6, L * 0.62, f * 0.5);
        ctx.quadraticCurveTo(L * 0.72, s * 0.15 + f * 0.6, L, s + f);
        ctx.quadraticCurveTo(L * 0.45, ph + s * 0.25, 0, ph);
    }
    ctx.closePath();
  };
  build();
  ctx.fillStyle = Array.isArray(fill) ? lin(ctx, 0, 0, L, 0, ...fill) : fill;
  ctx.fill();
  if (!SIL && (rays || deco)) {
    ctx.save();
    build();
    ctx.clip();
    if (deco) deco(ctx, L, s, f);
    if (rays) {
      ctx.beginPath();
      for (let i = 1; i <= rays; i++) {
        const k = (i / (rays + 1)) * 2 - 1;
        ctx.moveTo(0, k * ph);
        ctx.quadraticCurveTo(L * 0.5, k * s * 0.6 + f * 0.3, L * 1.1, k * s * 1.05 + f);
      }
      stroke(ctx, 1.1, 'rgba(27,42,58,0.2)');
    }
    ctx.restore();
  }
  build();
  stroke(ctx);
  ctx.restore();
}

// Rows of scale arcs (call inside a clip).
function scales(ctx, x0, x1, y0, y1, s, color, lw = 1.2) {
  ctx.beginPath();
  let row = 0;
  for (let y = y0; y <= y1; y += s * 0.75, row++) {
    for (let x = x1 - (row % 2) * s * 0.5; x >= x0; x -= s) {
      ctx.moveTo(x, y - s * 0.55);
      ctx.arc(x, y, s * 0.55, -Math.PI / 2, Math.PI / 2, true);
    }
  }
  stroke(ctx, lw, color);
}

function spots(ctx, seed, n, x0, x1, y0, y1, r0, r1, color) {
  const R = rng(seed);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = x0 + R() * (x1 - x0), y = y0 + R() * (y1 - y0), r = r0 + R() * (r1 - r0);
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  }
  ctx.fill();
}

// Draw shapes so only the outer outline of their union is stroked.
function union(ctx, builders, fill, lw = LW) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const b of builders) { b(); stroke(ctx, lw * 2); }
  ctx.fillStyle = fill;
  for (const b of builders) { b(); ctx.fill(); }
}

// --- Ribbon bodies (eels, serpents, arms) ---------------------------------

// Smooth closed path through points (midpoint quadratic smoothing).
function smoothClosed(ctx, pts) {
  const n = pts.length;
  ctx.beginPath();
  const m0x = (pts[n - 1][0] + pts[0][0]) / 2, m0y = (pts[n - 1][1] + pts[0][1]) / 2;
  ctx.moveTo(m0x, m0y);
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  ctx.closePath();
}

function smoothOpen(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  const l = pts[pts.length - 1];
  ctx.lineTo(l[0], l[1]);
}

function normals(P) {
  const N = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    N.push([-ty, tx]);
  }
  return N;
}

// Region between normal offsets a*W and b*W (a=-1 top edge, b=+1 bottom edge).
function band(ctx, P, W, a, b, i0 = 0, i1 = P.length - 1, N = normals(P)) {
  const top = [], bot = [];
  for (let i = i0; i <= i1; i++) {
    top.push([P[i][0] + N[i][0] * a * W[i], P[i][1] + N[i][1] * a * W[i]]);
    bot.push([P[i][0] + N[i][0] * b * W[i], P[i][1] + N[i][1] * b * W[i]]);
  }
  smoothClosed(ctx, top.concat(bot.reverse()));
}

// Curling arm spine.
function armPts(x0, y0, ang, len, curl, wave, ph, n = 12) {
  const P = [[x0, y0]];
  let a = ang, x = x0, y = y0;
  const step = len / n;
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    a += (curl * k * k + wave * Math.sin(ph + k * 3.2) * k) / n * 3;
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
    P.push([x, y]);
  }
  return P;
}

function taper(n, w0, w1, pow = 1) {
  const W = [];
  for (let i = 0; i <= n; i++) W.push(w0 + (w1 - w0) * Math.pow(i / n, pow));
  return W;
}

function suckers(ctx, P, W, side, color, from = 2, every = 2) {
  if (SIL) return;
  const N = normals(P);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = from; i < P.length - 1; i += every) {
    const r = W[i] * 0.42;
    if (r < 0.6) continue;
    const x = P[i][0] + N[i][0] * side * W[i] * 0.45, y = P[i][1] + N[i][1] * side * W[i] * 0.45;
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
  }
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Standard bony fish template
// ---------------------------------------------------------------------------
function std(ctx, p, c) {
  const t = p * TAU;
  const w = Math.sin(t);
  const b = c.body;
  const top = b.top ?? 16, bot = b.bot ?? 14, nose = b.nose ?? 40, tail = b.tail ?? -30;
  const hx = b.hx ?? 6;
  if (c.under) c.under(ctx, w, t);
  if (c.tail) tailFin(ctx, tail, w, { ph: b.ph ?? 4.5, ...c.tail });
  if (c.back) c.back(ctx, w, t);
  const build = () => bodyPath(ctx, b);
  build();
  ctx.fillStyle = c.fill ? c.fill(ctx) : lin(ctx, 0, -top, 0, bot, ...c.col);
  ctx.fill();
  clipTo(ctx, build, () => {
    if (c.pattern) c.pattern(ctx, w, t);
    // soft lower shading + glossy back highlight
    ctx.fillStyle = lin(ctx, 0, -top, 0, bot, [0, 'rgba(255,255,255,0)'], [0.75, 'rgba(255,255,255,0)'], [1, 'rgba(27,42,58,0.18)']);
    ctx.fillRect(-60, -50, 120, 100);
    if (c.shine !== false) {
      const s = c.shine || [hx + (nose - hx) * 0.25, -top * 0.55, (nose - tail) * 0.2, Math.max(2, top * 0.17), -0.08];
      shine(ctx, s[0], s[1], s[2], s[3], s[4] || 0, s[5] ?? 0.45);
    }
  });
  bodyPath(ctx, b, true);
  stroke(ctx);
  if (c.gill) gill(ctx, c.gill[0], c.gill[1], c.gill[2]);
  if (c.pec) pec(ctx, c.pec[0], c.pec[1], c.pec[2], c.pec[3], c.pec[4] ?? 2.55, w * (c.pec[5] ?? 1), c.pec[6] ?? 0.45);
  if (c.front) c.front(ctx, w, t);
  if (c.eye) eye(ctx, c.eye[0], c.eye[1], c.eye[2], c.eye[3] || {});
  if (c.mouth) smile(ctx, c.mouth[0], c.mouth[1], c.mouth[2]);
  if (c.over) c.over(ctx, w, t);
}

// Shark-style gill slits
function slits(ctx, x, y, h, n = 3, gap = 3.2) {
  if (SIL) return;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const xx = x - i * gap;
    ctx.moveTo(xx + 1, y - h);
    ctx.quadraticCurveTo(xx - 1.5, y, xx + 0.5, y + h);
  }
  stroke(ctx, LW * 0.7, rgba(OUT, 0.6));
}

function teethRow(ctx, x0, x1, y, n, h, dir = 1, color = '#ffffff') {
  if (SIL) return;
  ctx.beginPath();
  const step = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + step * i, b = a + step;
    ctx.moveTo(a, y);
    ctx.lineTo((a + b) / 2, y + h * dir);
    ctx.lineTo(b, y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  stroke(ctx, 1.1);
}

// ---------------------------------------------------------------------------
// Species
// ---------------------------------------------------------------------------
const S = {};

S.minnow = (ctx, p) => std(ctx, p, {
  body: { nose: 38, tail: -24, top: 12, bot: 11, hx: 6, ph: 4, blunt: 0.6 },
  col: ['#6c8ea3', '#c4dbe6', '#f4fafd'],
  tail: { type: 'fork', len: 20, spread: 15, fill: ['#9fbccc', '#d8e8ef'] },
  back: () => {
    fin(ctx, [8, -10, 4, -21, -6, -22, -6, -14, -12, -8], '#9fbccc');
    fin(ctx, [-6, 9, -10, 17, -17, 16, -15, 11, -18, 6], '#b6ceda');
  },
  pattern: () => {
    ctx.beginPath();
    ctx.moveTo(-28, 0.5);
    ctx.quadraticCurveTo(5, -3, 34, -1.5);
    stroke(ctx, 3.2, 'rgba(70,100,125,0.45)');
    spots(ctx, 1, 9, -20, 18, -10, -5, 0.7, 1.2, 'rgba(60,85,105,0.5)');
  },
  gill: [17, 1, 8],
  pec: [13, 5, 11, '#b6ceda'],
  eye: [25, -2, 7],
  mouth: [36, 3, 4],
});

S.guppy = (ctx, p) => std(ctx, p, {
  body: { nose: 34, tail: -10, top: 12, bot: 12, hx: 12, ph: 5, blunt: 0.6 },
  col: ['#7e8fa0', '#c9d6dd', '#f1f5f2'],
  tail: {
    type: 'fan', len: 34, spread: 27, ph: 5, ang: 0.14, flex: 0.18, rays: 6,
    fill: ['#ffb13b', [0.35, '#ff5a8a'], [0.75, '#9b5cff'], '#4fb8ff'],
    deco: (c, L, s, f) => {
      spots(c, 22, 14, L * 0.95, L * 0.35, -s, s, 1.3, 2.4, 'rgba(40,20,70,0.45)');
      c.translate(0, f * 0.5);
    },
  },
  back: () => {
    fin(ctx, [8, -10, 0, -24, -14, -22, -10, -14, -8, -9], lin(ctx, 0, -10, -10, -24, '#ffb13b', '#ff5a8a'));
    fin(ctx, [6, 10, 2, 17, -4, 17, -4, 13, -6, 8], '#cbd6de');
  },
  pattern: () => {
    ctx.fillStyle = lin(ctx, 20, 0, -12, 0, 'rgba(70,200,220,0)', 'rgba(70,200,220,0.75)');
    ctx.fillRect(-12, -12, 30, 24);
    spots(ctx, 2, 4, -8, 6, -6, 4, 1.6, 2.6, 'rgba(255,120,60,0.8)');
  },
  gill: [22, 1, 7],
  pec: [18, 4, 9, '#d8e2e8'],
  eye: [26, -2, 6.5],
  mouth: [33, 3, 3.5],
});

S.goldfish = (ctx, p) => std(ctx, p, {
  body: { nose: 34, tail: -18, top: 21, bot: 19, hx: 8, ph: 6, blunt: 0.75, ft: 0.55 },
  col: ['#ff8a1c', '#ffa53a', '#ffe08f'],
  under: (c, w) => {
    tailFin(ctx, -20, -w * 0.8, { type: 'fan', len: 26, spread: 22, ph: 6, ang: 0.2, fill: ['#e8691a', '#ff9a3a'], rays: 0 });
  },
  tail: { type: 'fan', len: 28, spread: 22, ph: 6, ang: 0.22, fill: ['#ff9a2e', [0.7, '#ffc06a'], '#ffe2a8'], rays: 5 },
  back: (c, w) => {
    fin(ctx, [14, -19, 8, -36, -6, -34, -8, -24, -14, -15], lin(ctx, 0, -18, 0, -36, '#ff9a2e', '#ffd18a'));
    fin(ctx, [-2, 18, -8, 28, -16, 27, -14, 21, -14, 14], '#ffb45a');
  },
  pattern: () => {
    scales(ctx, -20, 26, -16, 14, 7, 'rgba(200,80,0,0.22)', 1.2);
  },
  gill: [18, 2, 12],
  pec: [14, 9, 13, '#ffbf6a'],
  eye: [24, -5, 8],
  mouth: [33, 5, 4],
});

S.bluegill = (ctx, p) => std(ctx, p, {
  body: { nose: 36, tail: -26, top: 23, bot: 21, hx: 4, ph: 5.5, blunt: 0.55 },
  col: ['#3f7d6a', '#7fb07a', '#ffb347'],
  tail: { type: 'fork', len: 15, spread: 15, ph: 5.5, fill: ['#5e9a74', '#94c08a'], flex: 0.15 },
  back: () => {
    // spiny + soft dorsal
    ctx.beginPath();
    ctx.moveTo(22, -16);
    for (let i = 0; i < 6; i++) {
      const x = 18 - i * 5;
      ctx.lineTo(x, -29 + i * 0.4);
      ctx.lineTo(x - 2.5, -22);
    }
    ctx.quadraticCurveTo(-14, -32, -22, -12);
    ctx.lineTo(-18, -5);
    ctx.closePath();
    paint(ctx, '#5f9a76');
    fin(ctx, [6, 19, -6, 30, -18, 22, -20, 14, -20, 8], '#6aa57a');
  },
  pattern: () => {
    ctx.fillStyle = 'rgba(30,70,80,0.28)';
    for (let i = 0; i < 6; i++) ctx.fillRect(14 - i * 8, -26, 4, 40);
    ctx.fillStyle = lin(ctx, 0, -5, 0, 24, 'rgba(255,140,40,0)', 'rgba(255,140,40,0.75)');
    ctx.fillRect(-10, -5, 50, 30);
    spots(ctx, 4, 10, 18, 34, 4, 14, 0.8, 1.4, 'rgba(90,160,255,0.6)');
  },
  gill: [16, 0, 14],
  front: () => {
    // blue-black ear flap
    ell(ctx, 13, -1, 4.5, 5.5, 0.2);
    paint(ctx, '#18264a', LW * 0.7);
    if (!SIL) dot(ctx, 12, -3, 1.2, 'rgba(120,170,255,0.8)');
    // blue cheek lines
    if (!SIL) {
      ctx.beginPath();
      ctx.moveTo(32, 6); ctx.quadraticCurveTo(24, 9, 18, 6);
      stroke(ctx, 1.6, '#4aa3ff');
    }
  },
  pec: [10, 7, 13, '#c4d98a'],
  eye: [25, -6, 6.5, { iris: '#6b3a20' }],
  mouth: [35, 2, 4],
});

S.clownfish = (ctx, p) => {
  const finFill = (x0, y0, x1, y1) => lin(ctx, x0, y0, x1, y1, '#ff8a1f', [0.62, '#ff8a1f'], [0.7, '#1b1b1b'], '#1b1b1b');
  std(ctx, p, {
    body: { nose: 36, tail: -24, top: 18, bot: 16, hx: 6, ph: 6, blunt: 0.7 },
    col: ['#ff7a10', '#ff8f24', '#ffb35a'],
    tail: { type: 'round', len: 15, spread: 14, ph: 6, fill: ['#ff8a1f', [0.65, '#ff8a1f'], [0.72, '#ffffff'], [0.78, '#1b1b1b'], '#1b1b1b'], rays: 0 },
    back: () => {
      fin(ctx, [20, -15, 14, -27, 2, -25, -2, -20, -4, -16], finFill(0, -16, 0, -27), 0);
      fin(ctx, [-2, -16, -10, -28, -20, -18, -20, -12, -20, -8], finFill(0, -14, 0, -27), 0);
      fin(ctx, [0, 14, -6, 25, -16, 18, -18, 12, -18, 7], finFill(0, 12, 0, 24), 0);
    },
    pattern: () => {
      const bandAt = (x, wd, bulge) => {
        ctx.beginPath();
        ctx.moveTo(x - wd, -22);
        ctx.quadraticCurveTo(x - wd + bulge, 0, x - wd, 22);
        ctx.lineTo(x + wd, 22);
        ctx.quadraticCurveTo(x + wd + bulge, 0, x + wd, -22);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        stroke(ctx, 2.4, '#1b1b1b');
      };
      bandAt(19, 3.6, 5);
      bandAt(-2, 4.2, 7);
      bandAt(-23, 2.6, 2);
    },
    shine: [10, -12, 9, 2.6, -0.05, 0.4],
    pec: [15, 6, 12, finFill(15, 6, 3, 14), 2.45, 1, 0.5],
    eye: [27, -4, 7],
    mouth: [35, 3, 4],
  });
};

S.neon_tetra = (ctx, p) => std(ctx, p, {
  body: { nose: 38, tail: -24, top: 13, bot: 12, hx: 6, ph: 4.5, blunt: 0.6 },
  col: ['#5f6d7e', '#a8b6c2', '#e9eef2'],
  under: () => aura(ctx, 4, -2, 40, '#29e6ff', 0.25, 18),
  tail: { type: 'fork', len: 18, spread: 13, fill: [[0, 'rgba(255,90,90,0.9)'], [1, 'rgba(225,235,240,0.75)']] },
  back: () => {
    fin(ctx, [6, -11, 2, -22, -8, -21, -6, -14, -10, -9], 'rgba(220,230,236,0.85)');
    fin(ctx, [-16, -7, -18, -12, -21, -11, -20, -8, -21, -5], '#cfd8de', 0);
    fin(ctx, [2, 11, -4, 19, -16, 16, -14, 12, -18, 6], 'rgba(220,230,236,0.85)');
  },
  pattern: () => {
    // red rear lower half
    ctx.fillStyle = lin(ctx, 6, 0, -24, 0, 'rgba(255,40,60,0)', [0.25, '#ff3b4e'], '#e3263b');
    ctx.fillRect(-30, -1, 40, 20);
    // electric blue stripe
    withGlow(ctx, '#2cf0ff', 6, () => {
      ctx.beginPath();
      ctx.moveTo(30, -5);
      ctx.quadraticCurveTo(4, -6, -24, -2.5);
      ctx.lineTo(-24, 0.5);
      ctx.quadraticCurveTo(4, -1, 30, 0.5);
      ctx.closePath();
      ctx.fillStyle = lin(ctx, 30, 0, -24, 0, '#7bf6ff', '#21c7ff', '#3a7bff');
      ctx.fill();
    });
  },
  shine: [14, -8, 9, 2, -0.05, 0.35],
  pec: [15, 5, 9, 'rgba(225,235,240,0.9)'],
  eye: [27, -3, 7, { iris: '#3a2a2a' }],
  mouth: [36, 3, 3.5],
});

S.betta = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), w2 = Math.sin(t + 1);
  const finG = (x0, y0, x1, y1) => lin(ctx, x0, y0, x1, y1, '#4636c8', [0.5, '#8a3fd8'], '#ff3d7f');
  std(ctx, p, {
    body: { nose: 32, tail: -6, top: 11, bot: 10, hx: 12, ph: 5, blunt: 0.6 },
    col: ['#2f2fa8', '#5546d6', '#8c6cf0'],
    tail: { type: 'veil', len: 38, spread: 30, ph: 5, ang: 0.1, flex: 0.2, fill: ['#4636c8', [0.45, '#8a3fd8'], '#ff3d7f'], rays: 7 },
    back: () => {
      // huge flowing dorsal
      ctx.beginPath();
      ctx.moveTo(10, -10);
      ctx.bezierCurveTo(4, -30, -16, -38 + w2 * 2, -32, -34 + w2 * 3);
      ctx.quadraticCurveTo(-28, -28, -36, -24 + w2 * 3);
      ctx.quadraticCurveTo(-24, -18, -12, -8);
      ctx.closePath();
      paint(ctx, finG(0, -8, -30, -34));
      // huge drooping anal fin
      ctx.beginPath();
      ctx.moveTo(14, 8);
      ctx.bezierCurveTo(10, 24, 0, 36, -10 + w2 * 2, 37);
      ctx.quadraticCurveTo(-14, 30, -20 + w2 * 2, 36);
      ctx.quadraticCurveTo(-22, 28, -30 + w2 * 3, 31);
      ctx.quadraticCurveTo(-18, 16, -8, 6);
      ctx.closePath();
      paint(ctx, finG(10, 8, -20, 36));
      if (!SIL) {
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          ctx.moveTo(10 - i * 4, 9);
          ctx.quadraticCurveTo(4 - i * 6, 22, -6 - i * 5 + w2, 33);
          ctx.moveTo(6 - i * 4, -10);
          ctx.quadraticCurveTo(-4 - i * 5, -22, -14 - i * 5 + w2, -31);
        }
        stroke(ctx, 1.1, 'rgba(27,42,58,0.22)');
      }
    },
    pattern: () => scales(ctx, -10, 26, -10, 10, 5, 'rgba(160,200,255,0.35)', 1),
    gill: [22, 1, 7],
    pec: [18, 4, 10, 'rgba(255,90,150,0.85)', 2.5, 1.5],
    eye: [26, -2, 6.5, { iris: '#7a1838' }],
    mouth: [32, 2, 3.5],
    over: () => {},
  });
  void w;
};

S.angelfish = (ctx, p) => {
  const t = p * TAU, w2 = Math.sin(t + 0.8);
  const bars = (c) => {
    c.fillStyle = '#2a2f3a';
    const bar = (x, wd, sk) => {
      c.beginPath();
      c.moveTo(x - wd + sk, -40); c.lineTo(x + wd + sk, -40);
      c.lineTo(x + wd - sk, 40); c.lineTo(x - wd - sk, 40);
      c.closePath(); c.fill();
    };
    bar(21, 2.4, 0);
    bar(4, 3.4, 0);
    bar(-12, 2.6, 0);
  };
  const D = [12, -18, 2, -36, -22, -35 + w2 * 1.5, -16, -20, -12, -8];
  const A = [12, 18, 2, 36, -22, 35 + w2 * 1.5, -16, 20, -12, 8];
  std(ctx, p, {
    body: { nose: 30, tail: -16, top: 22, bot: 22, hx: 2, ph: 5, blunt: 0.35, ft: 0.4, rt: 0.35 },
    col: ['#e8d9a0', '#eef2f5', '#fbfcfd'],
    tail: { type: 'fan', len: 20, spread: 15, ph: 5, fill: ['#e6ecf0', 'rgba(230,236,240,0.75)'], rays: 4 },
    back: () => {
      for (const F of [D, A]) {
        fin(ctx, F, lin(ctx, 0, 0, -20, F[5], '#f2f2ea', '#c8d2da'), 4);
        clipTo(ctx, () => finPath(ctx, F), () => bars(ctx));
        finPath(ctx, F); stroke(ctx);
      }
      // pelvic filaments
      const fil = () => {
        ctx.beginPath();
        ctx.moveTo(10, 16); ctx.quadraticCurveTo(4, 28, -4 + w2 * 3, 34);
        ctx.moveTo(12, 16); ctx.quadraticCurveTo(10, 28, 2 + w2 * 3, 35);
      };
      fil(); stroke(ctx, 4.2);
      if (!SIL) { fil(); stroke(ctx, 1.8, '#e8ecef'); }
    },
    pattern: () => bars(ctx),
    shine: [10, -10, 8, 3, -0.6, 0.45],
    gill: [16, 0, 9],
    pec: [12, 4, 10, 'rgba(240,244,247,0.9)'],
    eye: [21, -5, 6.5, { iris: '#b8401e' }],
    mouth: [29, 2, 3.5],
  });
};

S.koi = (ctx, p) => std(ctx, p, {
  body: { nose: 40, tail: -26, top: 15, bot: 13, hx: 6, ph: 5, blunt: 0.62 },
  col: ['#f3efe8', '#ffffff', '#fdf7ec'],
  tail: { type: 'fork', len: 20, spread: 17, ph: 5, flex: 0.3, fill: ['rgba(255,240,230,0.95)', 'rgba(255,170,120,0.85)'], rays: 5 },
  back: () => {
    fin(ctx, [12, -13, 6, -24, -8, -23, -10, -16, -16, -11], 'rgba(255,236,224,0.95)');
    fin(ctx, [-6, 11, -10, 20, -18, 18, -16, 13, -18, 8], 'rgba(255,236,224,0.95)');
  },
  pattern: () => {
    ctx.fillStyle = '#ff4f1f';
    ell(ctx, 26, -9, 10, 7, 0.2); ctx.fill();
    ell(ctx, 4, -10, 13, 8, -0.1); ctx.fill();
    ell(ctx, 8, -2, 6, 5); ctx.fill();
    ell(ctx, -17, -4, 7, 5, 0.3); ctx.fill();
    ctx.fillStyle = '#e83a12';
    ell(ctx, 4, -12, 8, 4, -0.1); ctx.fill();
    scales(ctx, -24, 24, -12, 10, 6, 'rgba(180,90,60,0.18)', 1);
  },
  gill: [21, 1, 9],
  pec: [16, 7, 14, 'rgba(255,236,224,0.95)', 2.4, 1, 0.55],
  eye: [30, -4, 6.5],
  mouth: [39, 3, 3.5],
  over: (c, w) => {
    ctx.beginPath();
    ctx.moveTo(38, 4); ctx.quadraticCurveTo(43, 7, 44 + w, 11);
    ctx.moveTo(36, 5); ctx.quadraticCurveTo(39, 9, 38 + w, 13);
    stroke(ctx, LW * 1.4);
    ctx.beginPath();
    ctx.moveTo(38, 4); ctx.quadraticCurveTo(43, 7, 44 + w, 11);
    ctx.moveTo(36, 5); ctx.quadraticCurveTo(39, 9, 38 + w, 13);
    stroke(ctx, 1.4, '#f6e8dc');
  },
});

S.pufferfish = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), puff = 1 + 0.025 * Math.sin(t);
  const cx = 0, cy = 0, R = 27 * puff;
  tailFin(ctx, -24, w, { type: 'fan', len: 13, spread: 11, ph: 5, fill: ['#e6c25c', '#f7df95'], rays: 3 });
  fin(ctx, [-8, -22, -12, -32, -20, -30, -18, -24, -18, -18], '#e6c25c', 2);
  // spikes
  ctx.beginPath();
  const n = 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + 0.12;
    if (Math.abs(Math.cos(a) - 1) < 0.08) continue; // keep the mouth clear
    const s = 0.11;
    ctx.moveTo(cx + Math.cos(a - s) * (R - 3), cy + Math.sin(a - s) * (R - 3));
    ctx.lineTo(cx + Math.cos(a) * (R + 7), cy + Math.sin(a) * (R + 7));
    ctx.lineTo(cx + Math.cos(a + s) * (R - 3), cy + Math.sin(a + s) * (R - 3));
  }
  ctx.fillStyle = '#f3e3b0';
  ctx.fill();
  stroke(ctx, LW * 0.85);
  const build = () => ell(ctx, cx, cy, R * 1.04, R);
  build();
  ctx.fillStyle = lin(ctx, 0, -R, 0, R, '#d9a93a', [0.45, '#f2cf62'], [0.6, '#fff4d2'], '#ffffff');
  ctx.fill();
  clipTo(ctx, build, () => {
    spots(ctx, 10, 16, -24, 22, -24, -2, 1.5, 3, 'rgba(120,80,20,0.55)');
    ctx.fillStyle = lin(ctx, 0, -R, 0, R, 'rgba(0,0,0,0)', [0.8, 'rgba(0,0,0,0)'], 'rgba(27,42,58,0.15)');
    ctx.fillRect(-40, -40, 80, 80);
    shine(ctx, -6, -17, 11, 4, -0.25, 0.5);
  });
  build();
  stroke(ctx);
  pec(ctx, 4, 6, 11, '#f0d27a', 2.3, w * 2.5);
  // cheeks + pursed mouth
  if (!SIL) {
    ell(ctx, 18, 8, 4, 2.5); ctx.fillStyle = 'rgba(255,130,120,0.45)'; ctx.fill();
  }
  ell(ctx, 28.5, 4, 2.6, 3.4);
  paint(ctx, '#ff8a8a', LW * 0.8);
  eye(ctx, -1, -12, 5.6, { look: 0.4 });
  eye(ctx, 15, -8, 8.5, { look: 0.25 });
  if (!SIL) {
    ctx.beginPath();
    ctx.moveTo(8, -19); ctx.lineTo(22, -16);
    ctx.moveTo(-6, -19); ctx.lineTo(3, -18);
    stroke(ctx, LW);
  }
};

S.rainbow_trout = (ctx, p) => std(ctx, p, {
  body: { nose: 42, tail: -28, top: 15, bot: 13, hx: 6, ph: 5, blunt: 0.55 },
  col: ['#5e7a3e', '#a7b886', '#f3f1e6'],
  tail: { type: 'square', len: 16, spread: 15, ph: 5, fill: ['#7a8e58', '#a0ad7d'], rays: 4,
    deco: (c, L, s) => spots(c, 31, 14, L, 0, -s, s, 0.9, 1.5, 'rgba(30,30,30,0.7)') },
  back: () => {
    fin(ctx, [12, -13, 8, -26, -4, -25, -4, -17, -8, -12], '#8a9c66');
    fin(ctx, [-16, -9, -18, -15, -22, -14, -21, -10, -22, -6], '#8a9c66', 0);
    fin(ctx, [-4, 11, -8, 21, -16, 18, -16, 13, -18, 8], '#d9a3a6');
    fin(ctx, [12, 12, 8, 20, 2, 19, 4, 15, 2, 12], '#d9a3a6', 0);
  },
  pattern: () => {
    ctx.beginPath();
    ctx.moveTo(40, 0);
    ctx.quadraticCurveTo(6, -6, -30, -2);
    ctx.lineTo(-30, 4);
    ctx.quadraticCurveTo(6, 6, 40, 4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,90,140,0.7)';
    ctx.fill();
    spots(ctx, 11, 40, -28, 30, -15, 3, 0.8, 1.5, 'rgba(25,30,20,0.75)');
  },
  gill: [22, 1, 10],
  pec: [18, 7, 12, '#e3b3a4'],
  eye: [31, -4, 6, { iris: '#7a5a20' }],
  mouth: [41, 3, 4],
});

S.catfish = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), w2 = Math.sin(t + 1.3);
  const whisk = (pts, lw) => {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    ctx.bezierCurveTo(pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]);
    stroke(ctx, lw + 2.2);
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    ctx.bezierCurveTo(pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]);
    stroke(ctx, lw, '#6d6a62');
  };
  std(ctx, p, {
    body: { nose: 42, tail: -28, top: 13, bot: 12, hx: 18, ph: 4.5, blunt: 0.95, ft: 0.75, ny: 2, rt: 0.6 },
    col: ['#4f5966', '#8995a0', '#ece6d6'],
    tail: { type: 'round', len: 16, spread: 13, ph: 4.5, fill: ['#5d6772', '#8a949e'], rays: 4 },
    back: () => {
      fin(ctx, [16, -12, 14, -26, 6, -24, 6, -16, 2, -12], '#5f6a76');
      fin(ctx, [-14, -8, -16, -14, -22, -12, -21, -8, -24, -5], '#5f6a76', 0);
      fin(ctx, [6, 11, 0, 20, -22, 14, -22, 9, -24, 5], '#76818c', 6);
    },
    pattern: () => spots(ctx, 12, 18, -24, 32, -12, 2, 0.8, 1.6, 'rgba(30,35,45,0.5)'),
    shine: [16, -9, 12, 2.4, -0.03, 0.35],
    gill: [26, 2, 9],
    pec: [22, 7, 13, '#76818c', 2.6],
    eye: [33, -5, 5],
    over: () => {
      // wide mouth
      ctx.beginPath();
      ctx.moveTo(42, 4); ctx.quadraticCurveTo(38, 7, 33, 6);
      stroke(ctx, LW * 0.9);
      whisk([39, 0, 47, -2, 46, -12, 36 + w2 * 2, -17], 2);
      whisk([40, 3, 49, 8, 40, 20, 24 + w2 * 2, 26], 2.2);
      whisk([36, 6, 34, 14, 28, 18, 22 + w * 1.5, 22], 1.6);
      whisk([38, 6, 40, 14, 38, 20, 32 + w * 1.5, 26], 1.6);
    },
  });
};

S.bass = (ctx, p) => std(ctx, p, {
  body: { nose: 40, tail: -28, top: 17, bot: 16, hx: 4, ph: 5, blunt: 0.6, ny: -1 },
  col: ['#2f5a23', '#7fa64a', '#f1f0c4'],
  tail: { type: 'fork', len: 15, spread: 15, ph: 5, flex: 0.15, fill: ['#557c34', '#86a85a'], rays: 4 },
  back: () => {
    // spiny dorsal + soft dorsal (notched)
    ctx.beginPath();
    ctx.moveTo(22, -14);
    for (let i = 0; i < 6; i++) {
      const x = 18 - i * 4.5;
      ctx.lineTo(x, -28 + Math.abs(i - 1.5) * 0.9);
      ctx.lineTo(x - 2.2, -20);
    }
    ctx.lineTo(-6, -17);
    ctx.quadraticCurveTo(-10, -30, -20, -20);
    ctx.lineTo(-20, -6);
    ctx.closePath();
    paint(ctx, '#527a33');
    fin(ctx, [-4, 14, -10, 25, -20, 18, -20, 12, -21, 7], '#7c9c4c');
  },
  pattern: () => {
    // jagged dark lateral band
    ctx.beginPath();
    ctx.moveTo(40, -2);
    const R = rng(13);
    for (let x = 34; x >= -32; x -= 4) ctx.lineTo(x, -4 - R() * 4);
    for (let x = -32; x <= 34; x += 4) ctx.lineTo(x, 2 + R() * 4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(28,48,22,0.55)';
    ctx.fill();
    scales(ctx, -26, 30, -14, 12, 5.5, 'rgba(20,50,10,0.18)', 1);
  },
  gill: [17, 1, 13],
  pec: [12, 6, 12, '#a3bf6a'],
  front: () => {
    // big mouth reaching behind the eye
    ctx.beginPath();
    ctx.moveTo(41, -1);
    ctx.quadraticCurveTo(34, 2, 24, 3);
    ctx.quadraticCurveTo(32, 7, 42, 5);
    ctx.closePath();
    paint(ctx, '#7a2f2a', LW * 0.9);
    ctx.beginPath();
    ctx.moveTo(24, 3); ctx.quadraticCurveTo(26, 8, 32, 9);
    stroke(ctx, LW * 0.8);
  },
  eye: [28, -7, 6, { iris: '#c99a1e', angry: 0.4 }],
});

S.salmon = (ctx, p) => std(ctx, p, {
  body: { nose: 40, tail: -28, top: 15, bot: 13, hx: 4, ph: 4.5, blunt: 0.45, ny: 0 },
  col: ['#3e6578', '#d9a2ab', '#f8f0f2'],
  tail: { type: 'fork', len: 19, spread: 17, ph: 4.5, flex: 0.2, fill: ['#5d7f8e', '#8aa4b0'], rays: 4,
    deco: (c, L, s) => spots(c, 41, 8, L, 0, -s, s * 0.2, 0.9, 1.4, 'rgba(25,30,40,0.7)') },
  back: () => {
    fin(ctx, [10, -13, 6, -26, -6, -25, -6, -17, -10, -12], '#6a8a98');
    fin(ctx, [-16, -8, -18, -14, -22, -13, -21, -9, -22, -5], '#6a8a98', 0);
    fin(ctx, [-6, 11, -10, 20, -18, 17, -17, 12, -19, 7], '#e2a7ae');
  },
  pattern: () => {
    ctx.fillStyle = lin(ctx, 0, -6, 0, 10, 'rgba(255,110,130,0)', 'rgba(255,110,130,0.5)', 'rgba(255,110,130,0)');
    ctx.fillRect(-30, -6, 75, 16);
    spots(ctx, 14, 16, -24, 24, -13, -5, 0.8, 1.4, 'rgba(20,30,40,0.7)');
  },
  gill: [20, 1, 10],
  pec: [16, 7, 12, '#e8b4ba'],
  front: () => {
    // hooked kype jaws
    ctx.beginPath();
    ctx.moveTo(30, 5);
    ctx.quadraticCurveTo(40, 8, 45, 3);
    ctx.quadraticCurveTo(46, 0, 43, -1);
    ctx.quadraticCurveTo(40, 4, 30, 3);
    ctx.closePath();
    paint(ctx, '#e9c2c6', LW * 0.9);
    ctx.beginPath();
    ctx.moveTo(32, -3);
    ctx.quadraticCurveTo(42, -5, 45, 0);
    ctx.quadraticCurveTo(46, 3, 43, 3);
    stroke(ctx, LW * 0.9);
  },
  eye: [29, -4, 5.8, { iris: '#a07a30', angry: 0.2 }],
});

S.lionfish = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), w2 = Math.sin(t + 1.1);
  const stripeFill = (cx, cy, r) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (let i = 0; i <= 8; i++) {
      g.addColorStop(Math.min(1, i / 8), i % 2 ? '#fff3e8' : '#d2402a');
      if (i < 8) g.addColorStop(Math.min(1, (i + 0.55) / 8), i % 2 ? '#fff3e8' : '#d2402a');
    }
    return g;
  };
  const spine = (x0, y0, x1, y1, lw = 2.6) => {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    stroke(ctx, lw + 2.4);
    if (SIL) return;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    stroke(ctx, lw, '#fff3e8');
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
    stroke(ctx, lw, '#c8331f');
    ctx.setLineDash([]);
  };
  std(ctx, p, {
    body: { nose: 34, tail: -22, top: 15, bot: 13, hx: 6, ph: 4.5, blunt: 0.6 },
    col: ['#b8442c', '#e9a07a', '#fff0e2'],
    tail: { type: 'round', len: 15, spread: 13, ph: 4.5, fill: 'rgba(255,240,228,0.85)', rays: 5,
      deco: (c, L, s) => spots(c, 51, 12, L, 0, -s, s, 0.8, 1.4, '#c8331f') },
    back: () => {
      // membrane
      ctx.beginPath();
      ctx.moveTo(18, -12);
      for (let i = 0; i < 8; i++) ctx.lineTo(16 - i * 5 - 8 + w2 * 1.2, -33 + i * 1.8 + (i % 2) * 6);
      ctx.lineTo(-20, -6);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,220,205,0.6)';
      ctx.fill();
      for (let i = 0; i < 8; i++) spine(18 - i * 5, -10, 16 - i * 5 - 8 + w2 * 1.2, -34 + i * 2.2);
      fin(ctx, [-6, 11, -10, 21, -18, 18, -17, 13, -19, 8], 'rgba(255,230,215,0.9)');
    },
    pattern: () => {
      ctx.fillStyle = '#9c2a1a';
      for (let i = 0; i < 9; i++) {
        const x = 30 - i * 6.5;
        ctx.beginPath();
        ctx.moveTo(x, -20); ctx.quadraticCurveTo(x + 3, 0, x - 1, 20);
        ctx.lineTo(x - 3.2, 20); ctx.quadraticCurveTo(x, 0, x - 3, -20);
        ctx.closePath(); ctx.fill();
      }
    },
    shine: [8, -9, 10, 2.4, -0.05, 0.4],
    front: () => {
      // big fan pectoral "wings"
      ctx.save();
      ctx.translate(12, 4);
      ctx.rotate(w * 0.12);
      const a0 = 1.55, a1 = 2.95, R = 30;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const n = 7;
      for (let i = 0; i <= n; i++) {
        const a = a0 + (a1 - a0) * (i / n);
        const r = R - Math.abs(i - 3) * 1.2;
        if (i > 0) {
          const am = a - (a1 - a0) / n / 2;
          ctx.quadraticCurveTo(Math.cos(am) * r * 0.75, Math.sin(am) * r * 0.75, Math.cos(a) * r, Math.sin(a) * r);
        } else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = stripeFill(0, 0, R);
      ctx.fill();
      stroke(ctx, LW * 0.9);
      if (!SIL) {
        ctx.beginPath();
        for (let i = 0; i <= n; i++) {
          const a = a0 + (a1 - a0) * (i / n), r = R - Math.abs(i - 3) * 1.2;
          ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        stroke(ctx, 1.2, 'rgba(27,42,58,0.45)');
      }
      ctx.restore();
    },
    eye: [26, -4, 6, { iris: '#c8331f' }],
    mouth: [33, 3, 3.5],
    over: () => {
      // brow tentacles
      ctx.beginPath();
      ctx.moveTo(26, -10); ctx.quadraticCurveTo(30, -18, 34 + w, -20);
      stroke(ctx, 4);
      if (!SIL) {
        ctx.beginPath();
        ctx.moveTo(26, -10); ctx.quadraticCurveTo(30, -18, 34 + w, -20);
        stroke(ctx, 1.8, '#fff3e8');
      }
    },
  });
};

S.discus = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t);
  tailFin(ctx, -28, w, { type: 'fan', len: 14, spread: 11, ph: 4, fill: ['#d85a2a', 'rgba(255,160,110,0.8)'], rays: 4 });
  // fin rim (dorsal + anal hugging the disc)
  const rim = () => {
    ctx.beginPath();
    ctx.moveTo(18, -24);
    ctx.bezierCurveTo(4, -40, -30, -36, -34, -6);
    ctx.lineTo(-34, 6);
    ctx.bezierCurveTo(-30, 36, 4, 40, 18, 24);
    ctx.closePath();
  };
  rim();
  ctx.fillStyle = lin(ctx, 0, -38, 0, 38, '#2fa7c9', '#e05a2a', '#2fa7c9');
  ctx.fill();
  clipTo(ctx, rim, () => {
    ctx.beginPath();
    for (let i = -6; i <= 6; i++) { ctx.moveTo(0, 0); ctx.lineTo(-60, i * 8); }
    stroke(ctx, 1.2, 'rgba(27,42,58,0.25)');
  });
  rim();
  stroke(ctx);
  const disc = () => ell(ctx, 2, 0, 30, 28);
  disc();
  ctx.fillStyle = rad(ctx, 8, -6, 36, '#ffb070', '#f07a3a', '#c8452a');
  ctx.fill();
  clipTo(ctx, disc, () => {
    ctx.beginPath();
    for (let y = -26; y <= 26; y += 5.5) {
      ctx.moveTo(-30, y);
      for (let x = -30; x <= 34; x += 4) ctx.lineTo(x, y + Math.sin(x * 0.28 + y * 0.5) * 1.8);
    }
    stroke(ctx, 2.1, '#35c6e0');
    ctx.fillStyle = 'rgba(80,30,20,0.25)';
    for (let i = 0; i < 5; i++) ctx.fillRect(18 - i * 11, -30, 3, 60);
    shine(ctx, 0, -18, 14, 4, -0.15, 0.4);
  });
  disc();
  stroke(ctx);
  gill(ctx, 18, 0, 13);
  pec(ctx, 14, 6, 11, 'rgba(255,190,140,0.85)', 2.5, w);
  eye(ctx, 21, -6, 6.5, { iris: '#e0281f' });
  smile(ctx, 31, 3, 3.5);
};

S.piranha = (ctx, p) => std(ctx, p, {
  body: { nose: 38, tail: -24, top: 20, bot: 20, hx: 4, ph: 5, blunt: 0.75, ny: 3 },
  col: ['#55606e', '#aab4bf', [0.6, '#c9cfd6'], '#e8382a'],
  tail: { type: 'fork', len: 16, spread: 16, ph: 5, fill: ['#6b7480', [0.7, '#59626e'], '#2a2f38'], rays: 4 },
  back: () => {
    fin(ctx, [8, -19, 2, -31, -10, -28, -10, -20, -14, -14], '#6b7480');
    fin(ctx, [-16, -10, -18, -16, -22, -15, -21, -11, -22, -7], '#6b7480', 0);
    fin(ctx, [-2, 18, -8, 28, -18, 22, -19, 15, -20, 8], '#c43a2a');
  },
  pattern: () => {
    spots(ctx, 17, 30, -22, 30, -18, 4, 0.5, 1, 'rgba(255,255,255,0.7)');
    spots(ctx, 18, 14, -18, 20, -16, -2, 0.8, 1.4, 'rgba(40,45,55,0.45)');
  },
  gill: [18, 3, 14],
  pec: [14, 9, 11, '#d0503a'],
  front: () => {
    // underbite jaw with teeth
    ctx.beginPath();
    ctx.moveTo(28, 8);
    ctx.quadraticCurveTo(38, 14, 42, 6);
    ctx.lineTo(41, 3);
    ctx.lineTo(30, 6);
    ctx.closePath();
    paint(ctx, '#d9473a', LW * 0.9);
    teethRow(ctx, 31, 41, 4, 4, -3.4, 1);
    teethRow(ctx, 31, 40, 5.5, 4, -3.4, -1);
    ctx.beginPath();
    ctx.moveTo(30, 5); ctx.lineTo(41, 3);
    stroke(ctx, LW * 0.8);
  },
  eye: [27, -6, 6, { iris: '#e0281f', angry: 0.7 }],
});

S.arowana = (ctx, p) => std(ctx, p, {
  body: { nose: 42, tail: -22, top: 12, bot: 13, hx: 4, ph: 6, blunt: 0.35, ny: -5, ft: 0.4, rt: 0.6 },
  col: ['#6f8296', '#d4dee8', '#f6f8fb'],
  tail: { type: 'round', len: 20, spread: 15, ph: 6, fill: ['#e8615a', '#ff9a6a'], rays: 5 },
  back: () => {
    fin(ctx, [-6, -10, -14, -22, -26, -14, -24, -10, -22, -6], '#e8615a');
    fin(ctx, [8, 12, -4, 28, -26, 16, -24, 10, -22, 6], '#e8615a');
  },
  pattern: () => {
    const s = 7.2;
    ctx.beginPath();
    let row = 0;
    for (let y = -12; y <= 14; y += s * 0.75, row++) {
      for (let x = 30 - (row % 2) * s * 0.5; x >= -26; x -= s) {
        ctx.moveTo(x, y - s * 0.55);
        ctx.arc(x, y, s * 0.55, -Math.PI / 2, Math.PI / 2, true);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();
    stroke(ctx, 1.6, 'rgba(220,90,110,0.6)');
  },
  gill: [22, -1, 10],
  pec: [20, 6, 13, '#ef7a6a'],
  front: () => {
    // upturned mouth
    ctx.beginPath();
    ctx.moveTo(42, -5); ctx.quadraticCurveTo(34, -2, 26, 3);
    stroke(ctx, LW * 0.9);
    // chin barbels
    ctx.beginPath();
    ctx.moveTo(41, -3); ctx.quadraticCurveTo(46, -5, 49, -9);
    ctx.moveTo(40, -2); ctx.quadraticCurveTo(46, -2, 49, -4);
    stroke(ctx, 3.6);
    if (!SIL) {
      ctx.beginPath();
      ctx.moveTo(41, -3); ctx.quadraticCurveTo(46, -5, 49, -9);
      ctx.moveTo(40, -2); ctx.quadraticCurveTo(46, -2, 49, -4);
      stroke(ctx, 1.4, '#e9d2a0');
    }
  },
  eye: [32, -6, 5.5, { iris: '#c9461f' }],
});

S.seahorse = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), bob = Math.sin(t) * 1;
  ctx.save();
  ctx.translate(0, 3 + bob);
  const P = [[-2, -18], [-7, -10], [-7, 0], [-3, 9], [1, 17], [0, 24], [-5, 29], [-11, 29], [-14, 24], [-12, 20], [-8, 21]];
  P.forEach((q, i) => { if (i >= 6) q[0] += w * 0.8 * (i - 5) * 0.3; });
  const W = [9, 12, 13, 11.5, 8.5, 6, 4.5, 3.6, 2.8, 2.2, 1.8];
  const N = normals(P);
  // dorsal fin flutter (behind)
  ctx.save();
  ctx.translate(-16, 0);
  ctx.beginPath();
  ctx.moveTo(3, -10);
  ctx.quadraticCurveTo(-10 + w * 2, -8, -9 + w * 2.5, 2);
  ctx.quadraticCurveTo(-6, 6, 4, 8);
  ctx.closePath();
  paint(ctx, 'rgba(255,230,160,0.9)');
  if (!SIL) {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) { ctx.moveTo(3, -7 + i * 4.5); ctx.lineTo(-8 + w * 2, -6 + i * 3.5); }
    stroke(ctx, 1, 'rgba(27,42,58,0.3)');
  }
  ctx.restore();
  const body = () => band(ctx, P, W, -1, 1, 0, P.length - 1, N);
  const head = () => ell(ctx, 6, -24, 11, 9, -0.25);
  const snout = () => {
    ctx.beginPath();
    ctx.moveTo(10, -29); ctx.quadraticCurveTo(22, -30, 30, -29);
    ctx.quadraticCurveTo(33, -26, 30, -23);
    ctx.quadraticCurveTo(22, -22, 10, -19);
    ctx.closePath();
  };
  const crown = () => {
    ctx.beginPath();
    ctx.moveTo(-2, -30); ctx.lineTo(0, -38); ctx.lineTo(3, -33); ctx.lineTo(6, -39); ctx.lineTo(8, -31);
    ctx.closePath();
  };
  const belly = () => ell(ctx, 1, 2, 9, 11, -0.2);
  const g = lin(ctx, -10, -40, 10, 30, '#ffe07a', '#ffb83a', '#ff8a2a');
  union(ctx, [body, belly, head, snout, crown], g);
  clipTo(ctx, () => { body(); }, () => {
    ctx.beginPath();
    for (let i = 1; i < P.length - 1; i++) {
      ctx.moveTo(P[i][0] - N[i][0] * W[i], P[i][1] - N[i][1] * W[i]);
      ctx.lineTo(P[i][0] + N[i][0] * W[i], P[i][1] + N[i][1] * W[i]);
    }
    stroke(ctx, 1.3, 'rgba(180,90,20,0.45)');
  });
  if (!SIL) {
    // belly highlight + spine bumps
    shine(ctx, 3, -2, 3, 7, -0.2, 0.4);
    ell(ctx, 4, -28, 5, 2, -0.3); ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fill();
  }
  pec(ctx, 4, -16, 6, 'rgba(255,230,160,0.95)', 3.4, w * 2);
  eye(ctx, 8, -25, 6, { look: 0.3 });
  if (!SIL) { ell(ctx, 14, -19, 2.8, 1.6); ctx.fillStyle = 'rgba(255,120,90,0.45)'; ctx.fill(); }
  ctx.restore();
};

S.jellyfish = (ctx, p) => {
  const t = p * TAU, s = Math.sin(t);
  const sx = 1 + 0.07 * s, sy = 1 - 0.06 * s;
  ctx.save();
  ctx.translate(0, 1);
  ctx.scale(0.88, 0.88);
  aura(ctx, 0, -14, 40, '#ff8fd8', 0.3, 30);
  // tentacles
  const tent = (x0, len, off, lw, col) => {
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      pts.push([x0 * (1 + 0.1 * s) + Math.sin(t * 1 - k * 5 + off) * 4 * k, -2 + k * len * (1 - 0.04 * s)]);
    }
    smoothOpen(ctx, pts);
    stroke(ctx, lw + 2.4);
    if (!SIL) { smoothOpen(ctx, pts); stroke(ctx, lw, col); }
  };
  for (let i = 0; i < 6; i++) tent(-20 + i * 8, 36 + (i % 2) * 4, i * 1.3, 1.6, '#ffb3e6');
  // frilly oral arms
  const arm = (x0, off) => {
    const P = [], W = [];
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      P.push([x0 + Math.sin(t - k * 4 + off) * 3.5 * k, 0 + k * 30]);
      W.push(4.5 * (1 - k * 0.7) * (1 + 0.25 * Math.sin(k * 14)));
    }
    band(ctx, P, W, -1, 1);
    paint(ctx, lin(ctx, 0, 0, 0, 30, 'rgba(240,120,220,0.95)', 'rgba(170,100,255,0.85)'), LW * 0.85);
  };
  arm(-6, 0.5); arm(6, 2.1); arm(0, 1.2);
  // bell
  ctx.save();
  ctx.translate(0, -2);
  ctx.scale(sx, sy);
  const bell = () => {
    ctx.beginPath();
    ctx.moveTo(-29, 0);
    ctx.bezierCurveTo(-31, -24, -16, -38, 0, -38);
    ctx.bezierCurveTo(16, -38, 31, -24, 29, 0);
    for (let i = 0; i < 6; i++) {
      const x0 = 29 - i * (58 / 6), x1 = x0 - 58 / 6;
      ctx.quadraticCurveTo((x0 + x1) / 2, 6, x1, 0);
    }
    ctx.closePath();
  };
  bell();
  ctx.fillStyle = lin(ctx, 0, -38, 0, 4, 'rgba(255,190,240,0.95)', 'rgba(230,120,230,0.88)', 'rgba(170,110,255,0.85)');
  ctx.fill();
  clipTo(ctx, bell, () => {
    ctx.fillStyle = rad(ctx, 0, -8, 20, 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0)');
    ctx.fillRect(-30, -40, 60, 50);
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) { ctx.moveTo(i * 4, -30); ctx.quadraticCurveTo(i * 10, -14, i * 12, 2); }
    stroke(ctx, 1.4, 'rgba(255,255,255,0.4)');
    shine(ctx, -12, -26, 9, 4, -0.6, 0.55);
  });
  bell();
  stroke(ctx);
  ctx.restore();
  eye(ctx, -9, -16, 5.5, { look: 0.1, lookY: 0.15 });
  eye(ctx, 9, -16, 5.5, { look: 0.25, lookY: 0.15 });
  if (!SIL) {
    ctx.beginPath(); ctx.moveTo(-3, -8); ctx.quadraticCurveTo(0, -5, 3, -8); stroke(ctx, LW * 0.8);
    ell(ctx, -16, -9, 3, 1.8); ctx.fillStyle = 'rgba(255,90,170,0.5)'; ctx.fill();
    ell(ctx, 16, -9, 3, 1.8); ctx.fill();
  }
  ctx.restore();
};

// Undulating eel spine from tail (x0) to head (x1).
function eelSpine(t, x0, x1, n, amp, k, env = (s) => 1 - s) {
  const P = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const x = x0 + (x1 - x0) * s;
    P.push([x, amp * env(s) * Math.sin(k * x - t)]);
  }
  return P;
}

S.electric_eel = (ctx, p) => {
  const t = p * TAU;
  const n = 22;
  const P = eelSpine(t, -46, 26, n, 7, TAU / 55, (s) => Math.pow(1 - s, 1.2) + 0.05);
  const W = P.map((_, i) => { const s = i / n; return 1.2 + 10.5 * Math.pow(s, 0.5); });
  const N = normals(P);
  // long anal fin ribbon along the belly
  band(ctx, P, W, 0.6, 1.75, 2, n - 3, N);
  paint(ctx, lin(ctx, -40, 0, 30, 0, 'rgba(255,170,80,0.7)', 'rgba(255,140,60,0.9)'), LW * 0.85);
  clipTo(ctx, () => band(ctx, P, W, 0.6, 1.75, 2, n - 3, N), () => {
    ctx.beginPath();
    for (let i = 3; i < n - 3; i++) {
      ctx.moveTo(P[i][0] + N[i][0] * W[i], P[i][1] + N[i][1] * W[i]);
      ctx.lineTo(P[i][0] + N[i][0] * W[i] * 1.75 - 2, P[i][1] + N[i][1] * W[i] * 1.75);
    }
    stroke(ctx, 1.1, 'rgba(27,42,58,0.3)');
  });
  const hx = P[n][0], hy = P[n][1];
  const body = () => band(ctx, P, W, -1, 1, 0, n, N);
  const head = () => {
    ctx.beginPath();
    ctx.moveTo(hx - 6, hy - 11);
    ctx.bezierCurveTo(hx + 10, hy - 12, hx + 20, hy - 6, hx + 20, hy + 1);
    ctx.bezierCurveTo(hx + 20, hy + 7, hx + 10, hy + 11, hx - 6, hy + 11);
    ctx.closePath();
  };
  union(ctx, [body, head], lin(ctx, 0, -12, 0, 12, '#3a4636', '#56664a', '#6a7656'));
  clipTo(ctx, () => multi(ctx, body, head), () => {
    band(ctx, P, W, 0.25, 1.05, 0, n, N);
    ctx.fillStyle = '#f08a2e';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx - 4, hy + 3);
    ctx.quadraticCurveTo(hx + 12, hy + 4, hx + 22, hy + 1);
    ctx.lineTo(hx + 22, hy + 14);
    ctx.lineTo(hx - 4, hy + 14);
    ctx.fill();
    // pale lateral dots
    ctx.fillStyle = 'rgba(220,240,200,0.4)';
    for (let i = 3; i < n; i += 2) dot(ctx, P[i][0], P[i][1] - W[i] * 0.3, Math.max(0.6, W[i] * 0.13), 'rgba(220,240,200,0.45)');
    shine(ctx, hx + 6, hy - 6, 7, 2.4, 0, 0.4);
  });
  pec(ctx, hx - 2, hy + 3, 7, '#8a9a6a', 2.4, Math.sin(t) * 2);
  eye(ctx, hx + 8, hy - 3, 4.8);
  smile(ctx, hx + 19, hy + 3, 4);
  // sparks
  if (!SIL) {
    const fr = Math.floor(p * 6) % 6;
    const R = rng(100 + fr);
    withGlow(ctx, '#fff35a', 5, () => {
      for (let k = 0; k < 4; k++) {
        const i = 5 + Math.floor(R() * (n - 7));
        const side = R() < 0.5 ? -1 : 1;
        let x = P[i][0] + N[i][0] * side * (W[i] + 3), y = P[i][1] + N[i][1] * side * (W[i] + 3);
        y = Math.max(-34, Math.min(34, y));
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let j = 0; j < 3; j++) {
          x = Math.max(-46, Math.min(46, x + (R() - 0.5) * 7));
          y += side * (3 + R() * 3) * (j % 2 ? 0.4 : 1);
          y = Math.max(-38, Math.min(38, y));
          ctx.lineTo(x, y);
        }
        stroke(ctx, 2.2, '#fff35a');
      }
    });
  }
};

S.moray_eel = (ctx, p) => {
  const t = p * TAU;
  const n = 20;
  const P = eelSpine(t, -46, 20, n, 8, TAU / 60, (s) => Math.pow(1 - s, 1.1) + 0.03);
  const W = P.map((_, i) => { const s = i / n; return 1.5 + 11 * Math.pow(s, 0.45); });
  const N = normals(P);
  const hx = P[n][0], hy = P[n][1];
  // dorsal fin ridge
  band(ctx, P, W, -1.45, -0.6, 1, n - 1, N);
  paint(ctx, '#8a8f3a', LW * 0.85);
  const body = () => band(ctx, P, W, -1, 1, 0, n, N);
  const head = () => {
    ctx.beginPath();
    ctx.moveTo(hx - 6, hy - 12);
    ctx.bezierCurveTo(hx + 8, hy - 15, hx + 22, hy - 10, hx + 26, hy - 3);
    ctx.lineTo(hx + 12, hy + 1);
    ctx.lineTo(hx + 24, hy + 7);
    ctx.bezierCurveTo(hx + 18, hy + 12, hx + 6, hy + 12, hx - 6, hy + 12);
    ctx.closePath();
  };
  const g = lin(ctx, 0, -14, 0, 14, '#6f8a2a', '#a8b840', '#dcd88a');
  union(ctx, [body, head], g);
  clipTo(ctx, () => multi(ctx, body, head), () => {
    const R = rng(22);
    ctx.fillStyle = '#3d3a1a';
    ctx.beginPath();
    for (let i = 1; i <= n; i++) {
      for (let k = 0; k < 2; k++) {
        const off = (R() * 2 - 1) * 0.8;
        const x = P[i][0] + N[i][0] * off * W[i] + (R() - 0.5) * 3, y = P[i][1] + N[i][1] * off * W[i];
        const r = 0.8 + W[i] * 0.16 * R();
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU);
      }
    }
    for (let k = 0; k < 10; k++) {
      const x = hx - 4 + R() * 24, y = hy - 10 + R() * 7, r = 0.8 + R() * 1.3;
      ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU);
    }
    ctx.fill();
    shine(ctx, hx + 6, hy - 9, 8, 2.2, 0.15, 0.4);
  });
  // mouth interior + teeth
  ctx.beginPath();
  ctx.moveTo(hx + 25, hy - 3);
  ctx.lineTo(hx + 10, hy + 1);
  ctx.lineTo(hx + 23, hy + 7);
  ctx.closePath();
  paint(ctx, '#7a1f2a', LW * 0.8);
  if (!SIL) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const x = hx + 14 + i * 3.5;
      ctx.moveTo(x, hy - 0.2 - i * 0.6); ctx.lineTo(x + 1, hy + 2.6 - i * 0.6); ctx.lineTo(x + 2, hy - 0.5 - i * 0.6);
      ctx.moveTo(x, hy + 2.7 + i * 1.3); ctx.lineTo(x + 1, hy + 0.4 + i * 1.3); ctx.lineTo(x + 2, hy + 3.1 + i * 1.3);
    }
    ctx.fill();
  }
  eye(ctx, hx + 10, hy - 6, 4.6, { iris: '#e0c040', angry: 0.5 });
  gill(ctx, hx - 1, hy + 2, 6, 0.4);
};

S.mahi_mahi = (ctx, p) => std(ctx, p, {
  body: { nose: 40, tail: -28, top: 21, bot: 15, hx: 28, hb: 14, ph: 4, blunt: 1.05, bluntB: 0.6, ft: 0.85, rt: 0.55, ny: 4 },
  col: ['#1f8f7a', '#9fd04a', [0.7, '#f6d84a'], '#fff1a0'],
  tail: { type: 'fork', len: 20, spread: 19, ph: 4, fill: ['#8cc64a', '#e6d24a'], rays: 4 },
  back: () => {
    // long dorsal running the full back
    ctx.beginPath();
    ctx.moveTo(34, -19);
    ctx.quadraticCurveTo(28, -31, 18, -30);
    ctx.lineTo(-10, -22);
    ctx.quadraticCurveTo(-22, -16, -26, -9);
    ctx.lineTo(-24, -3);
    ctx.lineTo(28, -16);
    ctx.closePath();
    paint(ctx, lin(ctx, 0, -30, 0, -14, '#1a6fbf', '#22a0a0'));
    if (!SIL) {
      ctx.beginPath();
      for (let x = 28; x > -20; x -= 5) { ctx.moveTo(x, -18 + (28 - x) * 0.12); ctx.lineTo(x - 3, -29 + (28 - x) * 0.27); }
      stroke(ctx, 1.1, 'rgba(27,42,58,0.3)');
    }
    fin(ctx, [8, 13, 0, 22, -24, 10, -24, 6, -24, 3], '#c9d24a', 5);
  },
  pattern: () => {
    spots(ctx, 23, 22, -20, 36, -14, 6, 0.9, 1.6, 'rgba(40,110,220,0.7)');
  },
  shine: [14, -12, 13, 2.8, -0.15, 0.4],
  gill: [26, 3, 11],
  pec: [22, 7, 12, '#d6dc5a'],
  eye: [34, -4, 5.5],
  mouth: [39, 7, 3.5],
});

S.barracuda = (ctx, p) => std(ctx, p, {
  body: { nose: 46, tail: -30, top: 9, bot: 9, hx: 4, ph: 3.5, blunt: 0.2, ft: 0.35, rt: 0.5, ny: 1 },
  col: ['#4e6378', '#c9d4de', '#f6f9fb'],
  tail: { type: 'fork', len: 16, spread: 14, ph: 3.5, fill: ['#62778b', '#8fa2b3'], rays: 3 },
  back: () => {
    fin(ctx, [6, -8, 2, -18, -4, -17, -4, -11, -8, -8], '#62778b', 2);
    fin(ctx, [-16, -6, -18, -14, -24, -13, -22, -8, -24, -4], '#62778b', 0);
    fin(ctx, [-16, 7, -18, 14, -24, 12, -22, 8, -24, 4], '#8fa2b3', 0);
  },
  pattern: () => {
    ctx.fillStyle = 'rgba(30,45,65,0.55)';
    for (let i = 0; i < 10; i++) {
      const x = 24 - i * 5.6;
      ctx.beginPath();
      ctx.moveTo(x, -12); ctx.lineTo(x + 2.4, -12); ctx.lineTo(x - 1, -1); ctx.lineTo(x - 3, -1);
      ctx.closePath(); ctx.fill();
    }
    spots(ctx, 24, 6, -26, -10, 0, 7, 0.9, 1.5, 'rgba(30,45,65,0.45)');
  },
  shine: [10, -5.5, 14, 1.8, -0.02, 0.45],
  gill: [24, 1, 7],
  pec: [20, 4, 9, '#9fb0c0', 2.7],
  front: () => {
    // jutting lower jaw + fangs
    ctx.beginPath();
    ctx.moveTo(28, 4); ctx.quadraticCurveTo(42, 6, 49, 2); ctx.lineTo(46, 1); ctx.lineTo(30, 2.5);
    ctx.closePath();
    paint(ctx, '#d7e0e8', LW * 0.8);
    if (!SIL) {
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const x = 34 + i * 3.4;
        ctx.moveTo(x, 1.6); ctx.lineTo(x + 1, -1.8 + (i === 0 ? -1.5 : 0)); ctx.lineTo(x + 2, 1.4);
      }
      ctx.closePath();
      ctx.fillStyle = '#fff';
      ctx.fill();
      stroke(ctx, 0.9);
      ctx.beginPath(); ctx.moveTo(30, 2.5); ctx.lineTo(46, 0.8); stroke(ctx, LW * 0.8);
    }
  },
  eye: [33, -3, 4.8, { angry: 0.6 }],
});

S.stingray = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), w2 = Math.sin(t - 1.2);
  // tail with barb
  const tail = [[-18, 0], [-28, w2 * 2], [-38, -w * 2.5], [-48, w2 * 3.5]];
  smoothOpen(ctx, tail);
  stroke(ctx, 6);
  if (!SIL) { smoothOpen(ctx, tail); stroke(ctx, 3, '#8a6a3a'); }
  ctx.beginPath();
  ctx.moveTo(-30, -w * 0.5 - 1); ctx.lineTo(-40, -w * 2 - 5); ctx.lineTo(-34, -w * 0.5 + 1); ctx.closePath();
  paint(ctx, '#e8dcc0', LW * 0.7);
  // pelvic fins
  ell(ctx, -16, -6, 6, 4, 0.3); paint(ctx, '#a8834a', LW * 0.8);
  ell(ctx, -16, 6, 6, 4, -0.3); paint(ctx, '#a8834a', LW * 0.8);
  // disc with rippling wings
  const tipY = 34 + w * 2.5, tipX = -2 - w * 1.5;
  const disc = () => {
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.bezierCurveTo(32, -12, 18 - w * 2, -24, tipX, -tipY);
    ctx.bezierCurveTo(-12, -26 + w2 * 2, -20, -10, -20, 0);
    ctx.bezierCurveTo(-20, 10, -12, 26 + w2 * 2, tipX, tipY);
    ctx.bezierCurveTo(18 - w * 2, 24, 32, 12, 34, 0);
    ctx.closePath();
  };
  disc();
  ctx.fillStyle = rad(ctx, 8, 0, 36, '#d8b07a', '#b38a52', '#8a6438');
  ctx.fill();
  clipTo(ctx, disc, () => {
    spots(ctx, 25, 22, -16, 28, -28, 28, 1.3, 2.4, '#3ab0ff');
    spots(ctx, 26, 22, -16, 28, -28, 28, 0.5, 0.9, 'rgba(255,255,255,0.6)');
    // central body ridge
    ell(ctx, 6, 0, 22, 9);
    ctx.fillStyle = 'rgba(255,240,210,0.18)';
    ctx.fill();
    shine(ctx, 10, -12, 10, 3, -0.4, 0.4);
  });
  disc();
  stroke(ctx);
  // top-view eyes + spiracles
  eye(ctx, 18, -6.5, 4.6, { look: 0.3 });
  eye(ctx, 18, 6.5, 4.6, { look: 0.3 });
  if (!SIL) {
    dot(ctx, 11, -7, 1.4, 'rgba(27,42,58,0.6)');
    dot(ctx, 11, 7, 1.4, 'rgba(27,42,58,0.6)');
  }
};

function octoArms(ctx, t, arms, fill, suckColor) {
  for (const a of arms) {
    const P = armPts(a[0], a[1], a[2], a[3], a[4], a[5], t + a[6]);
    const W = taper(P.length - 1, a[7], 1.1, 0.9);
    const N = normals(P);
    band(ctx, P, W, -1, 1, 0, P.length - 1, N);
    a.P = P; a.W = W; a.N = N;
  }
  const builders = arms.map((a) => () => band(ctx, a.P, a.W, -1, 1, 0, a.P.length - 1, a.N));
  union(ctx, builders, fill);
  for (const a of arms) suckers(ctx, a.P, a.W, a[8] || 1, suckColor);
}

S.octopus = (ctx, p) => {
  const t = p * TAU;
  // [x0, y0, angle, len, curl, wave, phaseOff, width, suckerSide]
  const back = [
    [-10, 2, 2.6, 34, 2.2, 0.35, 0.0, 5.5, 1],
    [-4, 6, 2.1, 32, 2.6, 0.4, 1.4, 5.5, 1],
    [6, 6, 1.1, 30, -2.4, 0.4, 2.7, 5.5, -1],
    [12, 2, 0.5, 30, -2.0, 0.35, 4.0, 5.5, -1],
  ];
  const front = [
    [-8, 4, 2.0, 34, 2.4, 0.45, 0.8, 6.5, 1],
    [-2, 6, 1.75, 36, 2.8, 0.45, 2.0, 6.5, 1],
    [4, 6, 1.4, 36, -2.8, 0.45, 3.3, 6.5, -1],
    [10, 4, 1.0, 34, -2.4, 0.45, 4.6, 6.5, -1],
  ];
  octoArms(ctx, t, back, lin(ctx, 0, 0, 0, 40, '#d84a34', '#b8362a'), '#ffc2a8');
  octoArms(ctx, t, front, lin(ctx, 0, 0, 0, 40, '#ff7a55', '#e8503a'), '#ffd7c4');
  const sq = 1 + 0.03 * Math.sin(t);
  const head = () => {
    ctx.beginPath();
    ctx.ellipse(-2, -14, 20 * sq, 21 / sq, -0.25, 0, TAU);
  };
  const neck = () => ell(ctx, 1, 0, 16, 9);
  union(ctx, [head, neck], rad(ctx, -6, -22, 30, '#ffa07a', '#ff7652', '#e04a34'));
  clipTo(ctx, head, () => {
    spots(ctx, 26, 10, -20, 14, -34, -10, 1, 2.2, 'rgba(200,50,40,0.45)');
    shine(ctx, -10, -26, 8, 4.5, -0.6, 0.5);
  });
  eye(ctx, 2, -6, 6.2, { look: 0.25 });
  eye(ctx, 14, -7, 6.2, { look: 0.3 });
  if (!SIL) {
    ctx.beginPath(); ctx.moveTo(5, 2); ctx.quadraticCurveTo(9, 5, 13, 2); stroke(ctx, LW * 0.8);
    ell(ctx, -4, 1, 3, 1.8); ctx.fillStyle = 'rgba(255,60,80,0.4)'; ctx.fill();
    ell(ctx, 20, 0, 3, 1.8); ctx.fill();
  }
};

S.swordfish = (ctx, p) => std(ctx, p, {
  body: { nose: 24, tail: -30, top: 15, bot: 13, hx: -2, ph: 3, blunt: 0.5, ft: 0.45, ny: -1 },
  col: ['#2e2f6e', '#7b88b8', '#eef1f8'],
  tail: { type: 'lunate', len: 17, spread: 22, ph: 3, fill: ['#3d3f80', '#5a5ea0'], rays: 0, ang: 0.15 },
  back: (c, w) => {
    // rigid sickle dorsal
    fin(ctx, [12, -12, 6, -24, -4, -35, -2, -20, -8, -14], lin(ctx, 0, -12, 0, -34, '#3d3f80', '#5e64a8'), 0);
    fin(ctx, [-24, -3, -25, -7, -27, -8, -26, -5, -27, -2], '#3d3f80', 0);
    fin(ctx, [-6, 11, -10, 18, -16, 20, -14, 14, -14, 9], '#5a5ea0', 0);
    // flat sword
    ctx.beginPath();
    ctx.moveTo(18, -6);
    ctx.quadraticCurveTo(34, -5, 50, -2);
    ctx.quadraticCurveTo(34, 1, 20, 3);
    ctx.closePath();
    paint(ctx, lin(ctx, 0, -6, 0, 3, '#5d628f', '#b4bad6'));
  },
  pattern: () => {
    ctx.fillStyle = lin(ctx, 0, -2, 0, 4, 'rgba(120,140,255,0)', 'rgba(140,160,255,0.35)', 'rgba(120,140,255,0)');
    ctx.fillRect(-30, -2, 60, 6);
  },
  shine: [4, -9, 13, 2.6, -0.05, 0.4],
  gill: [10, 1, 9],
  pec: [8, 7, 18, '#4a4e90', 2.75, 0.6, 0.32],
  eye: [16, -4, 5.8],
});

S.sailfish = (ctx, p) => {
  const t = p * TAU, w2 = Math.sin(t + 0.5);
  std(ctx, p, {
    body: { nose: 22, tail: -30, top: 11, bot: 10, hx: 0, ph: 3, blunt: 0.5, ft: 0.45, ny: -1 },
    col: ['#1d3f8f', '#5a8fd0', '#f0f5fb'],
    tail: { type: 'lunate', len: 17, spread: 21, ph: 3, fill: ['#1f4a9f', '#2f62c0'], rays: 0, ang: 0.15 },
    back: () => {
      // huge sail
      const sail = () => {
        ctx.beginPath();
        ctx.moveTo(16, -8);
        ctx.quadraticCurveTo(13, -30, 8, -36 + w2);
        ctx.bezierCurveTo(-4, -37, -16, -31 + w2, -27, -18 + w2);
        ctx.quadraticCurveTo(-27, -10, -24, -5);
        ctx.closePath();
      };
      sail();
      ctx.fillStyle = lin(ctx, 0, -38, 0, -6, '#2a5fd8', '#3f8af0', '#1d4fae');
      ctx.fill();
      clipTo(ctx, sail, () => {
        ctx.beginPath();
        for (let i = 0; i < 9; i++) { const x = 14 - i * 4.3; ctx.moveTo(x, -6); ctx.lineTo(x - 2 - i * 0.6, -40); }
        stroke(ctx, 1.3, 'rgba(15,30,80,0.45)');
        spots(ctx, 28, 26, -20, 14, -36, -10, 0.9, 1.6, 'rgba(15,25,70,0.7)');
      });
      sail();
      stroke(ctx);
      fin(ctx, [-4, 9, -8, 18, -14, 18, -12, 13, -12, 8], '#2f62c0', 0);
      ctx.beginPath();
      ctx.moveTo(16, -4);
      ctx.quadraticCurveTo(34, -3, 50, -1.5);
      ctx.quadraticCurveTo(34, 0.5, 18, 2);
      ctx.closePath();
      paint(ctx, lin(ctx, 0, -4, 0, 2, '#1d3f8f', '#7ea0d8'), LW * 0.9);
    },
    pattern: () => {
      ctx.fillStyle = 'rgba(110,190,255,0.7)';
      for (let i = 0; i < 8; i++) {
        const x = 8 - i * 4.5;
        for (let j = 0; j < 3; j++) dot(ctx, x, -3 + j * 3, 0.9, 'rgba(140,210,255,0.85)');
      }
    },
    shine: [2, -6, 13, 2.2, -0.05, 0.4],
    gill: [9, 0, 7],
    pec: [7, 5, 12, '#2f62c0', 2.8, 0.6, 0.35],
    eye: [14, -3, 5],
  });
};

S.manta_ray = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t);
  const tipY = 33 + w * 2, tipX = -16 - w * 2;
  // thin tail
  ctx.beginPath();
  ctx.moveTo(-20, 0); ctx.quadraticCurveTo(-34, w * 1.5, -46, -w * 2);
  stroke(ctx, 4.6);
  if (!SIL) { ctx.beginPath(); ctx.moveTo(-20, 0); ctx.quadraticCurveTo(-34, w * 1.5, -46, -w * 2); stroke(ctx, 2, '#2a3554'); }
  // pelvic lobes
  ell(ctx, -20, -5, 5, 3, 0.4); paint(ctx, '#2a3554', LW * 0.8);
  ell(ctx, -20, 5, 5, 3, -0.4); paint(ctx, '#2a3554', LW * 0.8);
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(26, -9);
    ctx.bezierCurveTo(14, -20, 2 - w * 2, -30, tipX, -tipY);
    ctx.bezierCurveTo(-10, -26, -14, -14, -22, -6);
    ctx.quadraticCurveTo(-24, 0, -22, 6);
    ctx.bezierCurveTo(-14, 14, -10, 26, tipX, tipY);
    ctx.bezierCurveTo(2 - w * 2, 30, 14, 20, 26, 9);
    ctx.quadraticCurveTo(28, 0, 26, -9);
    ctx.closePath();
  };
  // cephalic fins
  const horn = (s) => {
    ctx.beginPath();
    ctx.moveTo(22, s * 7);
    ctx.quadraticCurveTo(34, s * 14, 40, s * (8 + w));
    ctx.quadraticCurveTo(38, s * 4, 26, s * 2);
    ctx.closePath();
  };
  union(ctx, [body, () => horn(-1), () => horn(1)], lin(ctx, -10, -36, -10, 36, '#3a4c7a', '#1f2a48', '#3a4c7a'));
  clipTo(ctx, body, () => {
    // white shoulder chevrons
    ctx.fillStyle = 'rgba(240,245,255,0.92)';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(14, s * 6);
      ctx.quadraticCurveTo(4, s * 14, -6, s * 22);
      ctx.quadraticCurveTo(0, s * 10, 4, s * 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = rad(ctx, 6, 0, 18, 'rgba(120,150,210,0.4)', 'rgba(120,150,210,0)');
    ctx.fillRect(-20, -20, 40, 40);
    shine(ctx, 4, -16, 8, 2.5, -0.9, 0.35);
  });
  // wide mouth
  ctx.beginPath(); ctx.moveTo(27, -5); ctx.quadraticCurveTo(29, 0, 27, 5); stroke(ctx, LW * 0.9);
  eye(ctx, 21, -9, 4.4, { look: 0.3 });
  eye(ctx, 21, 9, 4.4, { look: 0.3 });
};

S.bluefin_tuna = (ctx, p) => std(ctx, p, {
  body: { nose: 42, tail: -30, top: 17, bot: 15, hx: 6, ph: 2.6, blunt: 0.62, rt: 0.55 },
  col: ['#152c5c', '#6f8fb4', [0.62, '#c9d6e2'], '#eef3f7'],
  tail: { type: 'lunate', len: 17, spread: 22, ph: 2.6, fill: ['#1d356a', '#2c4a85'], rays: 0, ang: 0.15 },
  back: () => {
    fin(ctx, [16, -15, 12, -25, 4, -24, 4, -18, 0, -16], '#2c4a85', 2);
    fin(ctx, [-2, -14, -4, -26, -12, -26, -10, -16, -12, -12], '#c9a634', 0);
    fin(ctx, [-2, 13, -4, 24, -12, 24, -10, 15, -12, 11], '#c9a634', 0);
    // yellow finlets
    for (let i = 0; i < 6; i++) {
      const x = -13 - i * 3, yt = -10 + i * 1.3, yb = 9 - i * 1.15;
      fin(ctx, [x + 1.5, yt + 2, x, yt - 3, x - 2, yt - 3.5, x - 1, yt, x - 1.5, yt + 2], '#ffd23a', 0);
      fin(ctx, [x + 1.5, yb - 2, x, yb + 3, x - 2, yb + 3.5, x - 1, yb, x - 1.5, yb - 2], '#ffd23a', 0);
    }
  },
  pattern: () => {
    ctx.fillStyle = lin(ctx, 0, -6, 0, 4, 'rgba(90,200,255,0)', 'rgba(90,200,255,0.35)', 'rgba(90,200,255,0)');
    ctx.fillRect(-30, -6, 70, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 7; i++) ctx.fillRect(8 - i * 5, 4, 1.4, 6);
  },
  gill: [22, 1, 12],
  pec: [18, 2, 14, '#2c4a85', 2.85, 0.6, 0.35],
  eye: [29, -3, 5.6],
  mouth: [41, 3, 4],
  over: () => {
    // tail keel
    ell(ctx, -28, 0, 4, 1.5); paint(ctx, '#ffd23a', LW * 0.6);
  },
});

S.hammerhead = (ctx, p) => {
  std(ctx, p, {
    body: { nose: 32, tail: -28, top: 13, bot: 11, hx: 2, ph: 3.2, blunt: 0.6, rt: 0.55 },
    col: ['#6f7f8f', '#9fadbb', [0.6, '#dfe5ea'], '#f7f9fa'],
    tail: { type: 'shark', len: 18, spread: 22, ph: 3.2, fill: ['#748595', '#8999a8'], rays: 0, ang: 0.14 },
    back: () => {
      fin(ctx, [10, -11, 4, -32, -6, -32, -4, -18, -10, -12], lin(ctx, 0, -12, 0, -32, '#748595', '#8999a8'), 0);
      fin(ctx, [-18, -6, -20, -12, -23, -12, -22, -8, -23, -4], '#748595', 0);
      fin(ctx, [-16, 6, -18, 11, -22, 11, -20, 7, -21, 4], '#8999a8', 0);
      fin(ctx, [-4, 10, -8, 17, -12, 16, -10, 12, -11, 9], '#8999a8', 0);
    },
    gill: null,
    pec: [12, 8, 17, '#7f8f9e', 2.4, 0.5, 0.35],
    shine: [2, -8, 13, 2.4, -0.05, 0.4],
    over: () => {
      slits(ctx, 20, 2, 4.5, 4, 3);
      // the hammer
      const ham = () => {
        ctx.beginPath();
        ctx.moveTo(26, -6);
        ctx.quadraticCurveTo(30, -18, 33, -24);
        ctx.quadraticCurveTo(38, -28, 42, -23);
        ctx.quadraticCurveTo(46, -6, 44, 10);
        ctx.quadraticCurveTo(41, 18, 37, 16);
        ctx.quadraticCurveTo(32, 12, 28, 8);
        ctx.closePath();
      };
      ham();
      ctx.fillStyle = lin(ctx, 26, -26, 44, 16, '#8a9aa9', '#b5c1cc', '#dfe5ea');
      ctx.fill();
      clipTo(ctx, ham, () => shine(ctx, 37, -16, 2.5, 6, 0.1, 0.45));
      ham();
      stroke(ctx);
      eye(ctx, 37.5, -20, 4.6, { look: 0.3 });
      eye(ctx, 41, 11, 3.6, { look: 0.35 });
      ctx.beginPath(); ctx.moveTo(43, 2); ctx.quadraticCurveTo(40, 5, 36, 4); stroke(ctx, LW * 0.8);
    },
  });
};

S.great_white = (ctx, p) => std(ctx, p, {
  body: { nose: 44, tail: -28, top: 17, bot: 15, hx: 6, ph: 3.5, blunt: 0.5, ft: 0.5, ny: -2, rt: 0.55 },
  col: ['#5a6b7c', '#7f90a1', '#9aa8b5'],
  tail: { type: 'shark', len: 19, spread: 24, ph: 3.5, fill: ['#5f7081', '#71839a'], rays: 0, ang: 0.13 },
  back: () => {
    fin(ctx, [14, -15, 6, -38, -6, -38, -4, -22, -10, -14], lin(ctx, 0, -14, 0, -38, '#5f7081', '#7a8b9c'), 0);
    fin(ctx, [-18, -7, -20, -13, -23, -13, -22, -9, -23, -4], '#5f7081', 0);
    fin(ctx, [-16, 7, -18, 12, -22, 12, -20, 8, -21, 4], '#7a8b9c', 0);
    fin(ctx, [-2, 13, -6, 20, -11, 19, -9, 14, -10, 11], '#7a8b9c', 0);
  },
  pattern: () => {
    // jagged white belly line
    ctx.beginPath();
    ctx.moveTo(50, 1);
    const R = rng(32);
    for (let x = 44; x >= -32; x -= 4) ctx.lineTo(x, 2 + R() * 3.5 + (x < 0 ? -x * 0.02 : 0));
    ctx.lineTo(-32, 30); ctx.lineTo(50, 30);
    ctx.closePath();
    ctx.fillStyle = '#f4f7f9';
    ctx.fill();
  },
  shine: [12, -10, 14, 2.8, -0.05, 0.4],
  pec: [14, 9, 20, '#6a7b8c', 2.35, 0.5, 0.35],
  over: () => {
    slits(ctx, 22, -1, 6, 4, 3.2);
    // toothy grin
    ctx.beginPath();
    ctx.moveTo(42, 4);
    ctx.quadraticCurveTo(34, 12, 22, 7);
    ctx.quadraticCurveTo(32, 7, 42, 4);
    ctx.closePath();
    paint(ctx, '#8a2f3a', LW * 0.9);
    if (!SIL) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const x = 24 + i * 3;
        const yTop = 7 - (i / 6) * 2.4 + 0.2;
        ctx.moveTo(x, yTop - 0.3); ctx.lineTo(x + 1.3, yTop + 2.4); ctx.lineTo(x + 2.6, yTop - 0.5);
      }
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(42, 4); ctx.quadraticCurveTo(34, 12, 22, 7);
      stroke(ctx, LW * 0.9);
    }
  },
  eye: [31, -6, 5, { look: 0.3, angry: 0.3 }],
});

function lobeFin(ctx, x, y, ang, len, fill, w = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang + w);
  ctx.beginPath();
  // fan
  ctx.moveTo(len * 0.45, -2);
  ctx.quadraticCurveTo(len * 0.9, -len * 0.42, len * 1.1, -len * 0.2);
  ctx.quadraticCurveTo(len * 1.22, 0, len * 1.1, len * 0.2);
  ctx.quadraticCurveTo(len * 0.9, len * 0.42, len * 0.45, 2);
  ctx.closePath();
  paint(ctx, fill, LW * 0.8);
  // fleshy stalk
  ell(ctx, len * 0.3, 0, len * 0.38, len * 0.17);
  paint(ctx, '#2f5c96', LW * 0.8);
  if (!SIL) dot(ctx, len * 0.25, -len * 0.05, len * 0.06, 'rgba(255,255,255,0.8)');
  ctx.restore();
}

S.coelacanth = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t);
  std(ctx, p, {
    body: { nose: 40, tail: -22, top: 17, bot: 16, hx: 8, ph: 7, blunt: 0.75, rt: 0.5 },
    col: ['#1f3f78', '#3f6bb0', '#7f9fd0'],
    tail: { type: 'tri', len: 22, spread: 17, ph: 7, fill: ['#2a538f', '#3f6bb0'], rays: 5, ang: 0.12 },
    back: () => {
      lobeFin(ctx, -10, -13, -2.2, 14, '#3a64a8', w * 0.15);
      lobeFin(ctx, -10, 13, 2.2, 14, '#3a64a8', -w * 0.15);
      lobeFin(ctx, 0, 14, 1.9, 13, '#3a64a8', w * 0.2);
      fin(ctx, [12, -15, 8, -28, 0, -27, 0, -20, -2, -16], '#2f5c96', 4);
    },
    pattern: () => {
      const R = rng(33);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 18; i++) {
        const x = -20 + R() * 54, y = -14 + R() * 26, r = 0.9 + R() * 1.1;
        ell(ctx, x, y, r * 1.3, r, R() * 3);
        ctx.fill();
      }
      scales(ctx, -22, 30, -16, 14, 5.5, 'rgba(10,30,70,0.25)', 1);
    },
    gill: [22, 2, 13],
    front: () => lobeFin(ctx, 16, 8, 2.6, 14, '#3a64a8', w * 0.25),
    eye: [30, -5, 6.5, { iris: '#e8e05a' }],
    mouth: [39, 4, 4.5],
  });
};

S.oarfish = (ctx, p) => {
  const t = p * TAU;
  const n = 26;
  const P = eelSpine(t, -49, 34, n, 9, TAU / 50, (s) => Math.pow(1 - s, 0.9) * 0.9 + 0.08);
  const W = P.map((_, i) => { const s = i / n; return 0.8 + 6.4 * Math.pow(s, 0.35); });
  const N = normals(P);
  const hx = P[n][0], hy = P[n][1];
  // red dorsal fin along the whole back
  band(ctx, P, W, -2.1, -0.7, 1, n, N);
  paint(ctx, lin(ctx, -40, 0, 30, 0, '#ff5a6a', '#e8203a'), LW * 0.8);
  if (!SIL) {
    ctx.beginPath();
    for (let i = 2; i < n; i++) {
      ctx.moveTo(P[i][0] - N[i][0] * W[i] * 0.8, P[i][1] - N[i][1] * W[i] * 0.8);
      ctx.lineTo(P[i][0] - N[i][0] * W[i] * 2, P[i][1] - N[i][1] * W[i] * 2);
    }
    stroke(ctx, 1, 'rgba(120,10,20,0.45)');
  }
  // crest rays streaming back
  const crest = (dx, len, k) => {
    ctx.beginPath();
    ctx.moveTo(hx + dx, hy - 5);
    ctx.quadraticCurveTo(hx + dx - 2, hy - 18, hx + dx - len + Math.sin(t + k) * 2, hy - 22 - k * 2);
    stroke(ctx, 4.2);
    if (!SIL) {
      ctx.beginPath();
      ctx.moveTo(hx + dx, hy - 5);
      ctx.quadraticCurveTo(hx + dx - 2, hy - 18, hx + dx - len + Math.sin(t + k) * 2, hy - 22 - k * 2);
      stroke(ctx, 2, '#ff3b4e');
    }
  };
  crest(4, 18, 0); crest(1, 22, 1); crest(-2, 26, 2);
  const body = () => band(ctx, P, W, -1, 1, 0, n, N);
  const head = () => ell(ctx, hx + 4, hy, 11, 7.5, 0);
  union(ctx, [body, head], lin(ctx, 0, -8, 0, 8, '#9fb2c4', '#e6eef5', '#c2cfdc'));
  clipTo(ctx, () => multi(ctx, body, head), () => {
    const R = rng(34);
    ctx.fillStyle = 'rgba(40,60,90,0.45)';
    for (let i = 2; i < n; i += 1) {
      const off = (R() * 1.4 - 0.7);
      ell(ctx, P[i][0] + N[i][0] * off * W[i], P[i][1] + N[i][1] * off * W[i], 1.6, 0.7, Math.atan2(-N[i][0], N[i][1]));
      ctx.fill();
    }
    band(ctx, P, W, -0.75, -0.35, 0, n, N);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fill();
  });
  // pelvic oar filament
  const oar = [[hx - 2, hy + 6], [hx - 6, hy + 16], [hx - 4 + Math.sin(t) * 2, hy + 26]];
  smoothOpen(ctx, oar); stroke(ctx, 3.6);
  if (!SIL) { smoothOpen(ctx, oar); stroke(ctx, 1.6, '#ff3b4e'); }
  ell(ctx, oar[2][0], oar[2][1] + 2, 2, 3.2); paint(ctx, '#ff3b4e', LW * 0.7);
  eye(ctx, hx + 6, hy - 2, 4.6);
  smile(ctx, hx + 14, hy + 2, 3);
};

S.whale_shark = (ctx, p) => std(ctx, p, {
  body: { nose: 44, tail: -28, top: 18, bot: 14, hx: 10, ph: 3.5, blunt: 0.9, bluntB: 0.7, ft: 0.62, ny: 2, rt: 0.55 },
  col: ['#24496a', '#4a7aa0', [0.62, '#7da3c0'], '#e8f0f5'],
  tail: { type: 'shark', len: 18, spread: 23, ph: 3.5, fill: ['#2c557a', '#3c6890'], rays: 0, ang: 0.12,
    deco: (c, L, s) => spots(c, 35, 10, L, 0, -s, s * 0.6, 0.8, 1.3, 'rgba(255,255,255,0.8)') },
  back: () => {
    fin(ctx, [4, -16, -2, -32, -12, -32, -10, -20, -16, -12], lin(ctx, 0, -16, 0, -32, '#2c557a', '#3f6d96'), 0);
    fin(ctx, [-20, -6, -22, -12, -25, -12, -24, -8, -25, -3], '#2c557a', 0);
    fin(ctx, [-18, 6, -20, 11, -24, 11, -22, 7, -23, 3], '#3c6890', 0);
  },
  pattern: () => {
    // pale checkerboard lines + spots
    ctx.beginPath();
    for (let x = 30; x > -32; x -= 7) { ctx.moveTo(x, -20); ctx.quadraticCurveTo(x + 2, -6, x, 6); }
    for (let y = -14; y <= 2; y += 6) { ctx.moveTo(-32, y + 2); ctx.quadraticCurveTo(0, y - 2, 42, y); }
    stroke(ctx, 1.4, 'rgba(230,245,255,0.55)');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let x = 33; x > -32; x -= 7) {
      for (let y = -11; y <= 3; y += 6) {
        const r = 1.5 - Math.max(0, -x) * 0.012;
        ctx.moveTo(x - 3.5 + r, y); ctx.arc(x - 3.5, y, r, 0, TAU);
      }
    }
    ctx.fill();
    // body ridges
    ctx.beginPath();
    ctx.moveTo(26, -12); ctx.quadraticCurveTo(0, -15, -26, -4);
    stroke(ctx, 1.6, 'rgba(255,255,255,0.35)');
  },
  shine: [18, -12, 14, 2.6, -0.05, 0.35],
  pec: [16, 9, 20, '#2f5c84', 2.35, 0.5, 0.35],
  over: () => {
    slits(ctx, 24, 2, 7, 4, 3);
    // broad flat mouth at the front
    ctx.beginPath();
    ctx.moveTo(44.5, 1);
    ctx.quadraticCurveTo(40, 6, 30, 6);
    ctx.quadraticCurveTo(40, 4, 44.5, 1);
    ctx.closePath();
    paint(ctx, '#3a2f4a', LW * 0.9);
  },
  eye: [33, -4, 4.2, { look: 0.3 }],
});

S.giant_squid = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t);
  // arms reaching forward (+x)
  const arms = [
    [9, -5, -0.75, 30, 0.9, 0.3, 0.0, 3.6, 1],
    [10, -2, -0.28, 33, 0.5, 0.3, 1.0, 3.6, 1],
    [10, 2, 0.28, 33, -0.5, 0.3, 2.0, 3.6, -1],
    [9, 5, 0.75, 30, -0.9, 0.3, 3.0, 3.6, -1],
  ];
  // long feeding tentacles with clubs
  const tent = (s, off) => {
    const P = armPts(10, s * 3, s * 0.6, 40, -s * 1.0, 0.35, t + off, 14);
    const W = taper(P.length - 1, 2.4, 1.3);
    return { P, W, N: normals(P) };
  };
  const T1 = tent(-1, 0.4), T2 = tent(1, 2.2);
  union(ctx, [
    () => band(ctx, T1.P, T1.W, -1, 1, 0, T1.P.length - 1, T1.N),
    () => band(ctx, T2.P, T2.W, -1, 1, 0, T2.P.length - 1, T2.N),
    () => { const e = T1.P[T1.P.length - 2], f = T1.P[T1.P.length - 4]; ell(ctx, e[0], e[1], 5, 3, Math.atan2(e[1] - f[1], e[0] - f[0])); },
    () => { const e = T2.P[T2.P.length - 2], f = T2.P[T2.P.length - 4]; ell(ctx, e[0], e[1], 5, 3, Math.atan2(e[1] - f[1], e[0] - f[0])); },
  ], '#d8474a');
  octoArms(ctx, t, arms, lin(ctx, 0, -20, 0, 20, '#ff8a7a', '#e05a52'), '#ffd2c8');
  // mantle + fins
  const fins = () => {
    ctx.beginPath();
    ctx.moveTo(-30, 0);
    ctx.lineTo(-40, -14 - w);
    ctx.lineTo(-49, 0);
    ctx.lineTo(-40, 14 + w);
    ctx.closePath();
  };
  const mantle = () => {
    ctx.beginPath();
    ctx.moveTo(-46, 0);
    ctx.bezierCurveTo(-36, -9, -12, -14, 6, -10);
    ctx.quadraticCurveTo(10, 0, 6, 10);
    ctx.bezierCurveTo(-12, 14, -36, 9, -46, 0);
    ctx.closePath();
  };
  const head = () => ell(ctx, 8, 0, 9, 8.5);
  union(ctx, [fins, mantle, head], lin(ctx, 0, -14, 0, 14, '#ff8a7a', '#e8564e', '#c83a3a'));
  clipTo(ctx, () => multi(ctx, mantle, head, fins), () => {
    spots(ctx, 36, 26, -44, 14, -12, 12, 0.6, 1.3, 'rgba(150,20,30,0.45)');
    shine(ctx, -18, -7, 14, 2.2, -0.05, 0.45);
  });
  eye(ctx, 8, -1, 7.2, { iris: '#3a7bd5', look: 0.2 });
};

S.dragonfish = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), pulse = 0.75 + 0.25 * Math.sin(t * 2);
  std(ctx, p, {
    body: { nose: 35, tail: -30, top: 13, bot: 12, hx: 14, ph: 3.5, blunt: 0.7, rt: 0.55 },
    col: ['#3a4766', '#1a2234', '#0e1320'],
    tail: { type: 'fork', len: 14, spread: 11, ph: 3.5, fill: ['#1a2234', '#2e3a58'], rays: 3 },
    back: () => {
      fin(ctx, [-18, -6, -20, -13, -26, -12, -24, -7, -27, -3], '#2a3550', 0);
      fin(ctx, [-18, 6, -20, 13, -26, 12, -24, 7, -27, 3], '#2a3550', 0);
      // chin barbel with glowing tip
      const bx = 22 + w * 2, by = 34;
      ctx.beginPath(); ctx.moveTo(26, 8); ctx.bezierCurveTo(28, 20, 16, 22, bx, by - 3); stroke(ctx, 3.2);
      if (!SIL) { ctx.beginPath(); ctx.moveTo(26, 8); ctx.bezierCurveTo(28, 20, 16, 22, bx, by - 3); stroke(ctx, 1.2, '#5a6a8a'); }
      aura(ctx, bx, by, 8 * pulse, '#5af0ff', 0.7);
      circ(ctx, bx, by, 2.8); paint(ctx, '#c8ffff', LW * 0.7);
    },
    pattern: () => {
      shine(ctx, 10, -7, 14, 1.6, -0.03, 0.25);
    },
    shine: false,
    pec: [18, 4, 9, '#2a3550', 2.7],
    front: () => {
      // gaping jaw
      ctx.beginPath();
      ctx.moveTo(34, -1);
      ctx.lineTo(18, 2);
      ctx.lineTo(36, 9);
      ctx.quadraticCurveTo(38, 4, 34, -1);
      ctx.closePath();
      paint(ctx, '#3a0a1a', LW * 0.8);
      // fangs
      if (!SIL) {
        ctx.fillStyle = '#f4f8ff';
        ctx.beginPath();
        const fang = (x, y, len, dir) => { ctx.moveTo(x - 1, y); ctx.lineTo(x, y + len * dir); ctx.lineTo(x + 1, y); };
        fang(33, -0.4, 6, 1); fang(27, 0.8, 4.5, 1); fang(22, 1.6, 3, 1);
        fang(34, 8.4, 6, -1); fang(28, 6.4, 4, -1);
        ctx.fill();
        stroke(ctx, 0.7);
      }
      // photophores
      if (!SIL) {
        for (let i = 0; i < 8; i++) {
          const x = 12 - i * 5, y = 6.5 - i * 0.35;
          aura(ctx, x, y, 3.4 * pulse, '#6ad7ff', 0.65);
          dot(ctx, x, y, 0.95, '#d8f6ff');
        }
        for (let i = 0; i < 6; i++) {
          const x = 8 - i * 6, y = 0;
          dot(ctx, x, y, 0.75, 'rgba(160,140,255,0.9)');
        }
      }
    },
    eye: [28, -4, 4.8, { iris: '#9ad8ff', angry: 0.5 }],
    over: () => {
      // red post-orbital light
      aura(ctx, 21, -2, 6 * pulse, '#ff3050', 0.75);
      ell(ctx, 21, -2, 2.2, 1.4); paint(ctx, '#ff7088', LW * 0.6);
    },
  });
};

S.anglerfish = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), pulse = 0.85 + 0.15 * Math.sin(t * 2);
  tailFin(ctx, -26, w, { type: 'round', len: 14, spread: 13, ph: 5, fill: ['#3a2f4a', '#5a4a6e'], rays: 4 });
  fin(ctx, [-10, -18, -14, -28, -22, -24, -20, -18, -22, -12], '#4a3c5c', 3);
  fin(ctx, [-12, 20, -16, 28, -22, 24, -20, 18, -22, 12], '#4a3c5c', 3);
  // lure rod
  const bx = 34 + w * 2, by = -28 + Math.sin(t + 1) * 1.5;
  aura(ctx, bx, by, 13 * pulse, '#d8ff5a', 0.6);
  ctx.beginPath(); ctx.moveTo(10, -20); ctx.bezierCurveTo(14, -38, 30, -38, bx - 1, by - 2);
  stroke(ctx, 4.4);
  if (!SIL) { ctx.beginPath(); ctx.moveTo(10, -20); ctx.bezierCurveTo(14, -38, 30, -38, bx - 1, by - 2); stroke(ctx, 2, '#6a5a80'); }
  // body
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(30, -10);
    ctx.bezierCurveTo(24, -26, -4, -28, -18, -18);
    ctx.bezierCurveTo(-28, -10, -28, 10, -18, 18);
    ctx.bezierCurveTo(-4, 28, 26, 26, 38, 10);
    ctx.lineTo(30, -10);
    ctx.closePath();
  };
  body();
  ctx.fillStyle = rad(ctx, 0, -10, 34, '#6a5a82', '#4a3c60', '#2c2240');
  ctx.fill();
  clipTo(ctx, body, () => {
    spots(ctx, 38, 14, -24, 20, -22, 18, 0.8, 1.6, 'rgba(160,150,200,0.35)');
    shine(ctx, -2, -18, 10, 3, -0.3, 0.3);
  });
  body();
  stroke(ctx);
  // gaping mouth
  const mouth = () => {
    ctx.beginPath();
    ctx.moveTo(31, -9);
    ctx.quadraticCurveTo(14, -4, 12, 4);
    ctx.quadraticCurveTo(18, 14, 38, 10);
    ctx.closePath();
  };
  mouth();
  paint(ctx, '#1a0e1e', LW * 0.9);
  if (!SIL) {
    ctx.fillStyle = '#f2f0e6';
    ctx.beginPath();
    const top = [[29, -8.5], [25, -7.3], [21, -5.8], [17, -3.6]];
    for (const [x, y] of top) { ctx.moveTo(x - 1.4, y); ctx.lineTo(x - 0.5, y + 5); ctx.lineTo(x + 0.8, y - 0.2); }
    const bot = [[35, 10.3], [30, 10.8], [25, 10.5], [20, 9.3], [16, 7]];
    for (const [x, y] of bot) { ctx.moveTo(x - 1.4, y); ctx.lineTo(x - 0.3, y - 5.5); ctx.lineTo(x + 0.9, y); }
    ctx.fill();
    stroke(ctx, 0.7);
  }
  pec(ctx, -4, 6, 10, '#5a4a6e', 2.6, w * 1.5);
  eye(ctx, 12, -14, 5, { iris: '#c8e05a', angry: 0.5 });
  // bulb
  circ(ctx, bx, by, 4.2 * (0.95 + 0.05 * pulse));
  paint(ctx, rad(ctx, bx - 1, by - 1, 5, '#ffffff', '#f2ff9a', '#b8e83a'), LW * 0.8);
};

S.ghost_shark = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t);
  // whip tail
  const tailPts = [[-18, 2], [-28, 3 + w * 1.5], [-38, 2 - w * 2], [-49, 1 + w * 3]];
  smoothOpen(ctx, tailPts); stroke(ctx, 5.2);
  if (!SIL) { smoothOpen(ctx, tailPts); stroke(ctx, 2.4, '#d8d4ee'); }
  // tall dorsal spine + low second dorsal
  fin(ctx, [14, -12, 12, -30, 4, -32, 4, -20, -2, -11], 'rgba(214,210,240,0.85)', 3);
  fin(ctx, [-2, -10, -8, -16, -26, -6, -20, -4, -24, -1], 'rgba(214,210,240,0.8)', 4);
  fin(ctx, [-6, 8, -10, 14, -24, 7, -18, 5, -22, 3], 'rgba(214,210,240,0.8)', 3);
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(42, 2);
    ctx.bezierCurveTo(42, -8, 34, -14, 20, -14);
    ctx.bezierCurveTo(4, -14, -10, -6, -22, 0);
    ctx.lineTo(-22, 4);
    ctx.bezierCurveTo(-10, 10, 6, 14, 22, 13);
    ctx.bezierCurveTo(34, 12, 42, 10, 42, 2);
    ctx.closePath();
  };
  body();
  ctx.fillStyle = lin(ctx, 0, -14, 0, 14, 'rgba(196,190,232,0.92)', 'rgba(232,230,248,0.9)', 'rgba(250,250,255,0.92)');
  ctx.fill();
  clipTo(ctx, body, () => {
    ctx.beginPath();
    ctx.moveTo(34, -4); ctx.quadraticCurveTo(20, -8, 10, -2); ctx.quadraticCurveTo(0, 2, -20, 1);
    ctx.moveTo(34, 2); ctx.quadraticCurveTo(28, 6, 20, 4);
    stroke(ctx, 1.4, 'rgba(110,90,170,0.5)');
    shine(ctx, 14, -9, 13, 2.4, -0.05, 0.5);
  });
  body();
  stroke(ctx);
  // big wing pectoral
  ctx.save();
  ctx.translate(14, 6);
  ctx.rotate(w * 0.2);
  ctx.beginPath();
  ctx.moveTo(4, -2);
  ctx.bezierCurveTo(0, 14, -14, 26, -26, 22);
  ctx.bezierCurveTo(-16, 16, -12, 6, -8, 0);
  ctx.closePath();
  paint(ctx, 'rgba(200,192,238,0.9)', LW * 0.9);
  ctx.restore();
  // rabbit snout mouth
  smile(ctx, 41, 6, 3.2);
  if (!SIL) { dot(ctx, 39, 0, 0.9, 'rgba(27,42,58,0.6)'); }
  eye(ctx, 27, -4, 8.2, { iris: '#28d0a0', look: 0.2 });
};

S.kraken = (ctx, p) => {
  const t = p * TAU;
  ctx.save();
  ctx.translate(0, 4);
  ctx.scale(0.95, 0.95);
  aura(ctx, 0, -6, 46, '#ff2a6a', 0.22, 36);
  const back = [
    [-14, 0, 2.9, 36, 2.6, 0.5, 0.0, 6.5, 1],
    [-10, 6, 2.3, 36, 2.8, 0.5, 1.1, 7, 1],
    [10, 6, 0.8, 36, -2.8, 0.5, 2.3, 7, -1],
    [14, 0, 0.2, 36, -2.6, 0.5, 3.4, 6.5, -1],
  ];
  const front = [
    [-12, 4, 2.55, 38, 2.2, 0.6, 0.6, 8.5, 1],
    [-6, 8, 2.0, 36, 2.6, 0.6, 1.6, 8.5, 1],
    [0, 9, 1.6, 32, 2.6, 0.6, 2.6, 8.5, 1],
    [6, 8, 1.1, 36, -2.6, 0.6, 3.6, 8.5, -1],
    [12, 4, 0.55, 38, -2.2, 0.6, 4.6, 8.5, -1],
  ];
  octoArms(ctx, t, back, lin(ctx, 0, 0, 0, 40, '#4a1a5e', '#7a1a48'), '#e0a0c8');
  octoArms(ctx, t, front, lin(ctx, 0, 0, 0, 40, '#7a2a8e', '#c02a5a'), '#ffc2dc');
  const sq = 1 + 0.025 * Math.sin(t);
  const head = () => {
    ctx.beginPath();
    ctx.moveTo(-22, 4);
    ctx.bezierCurveTo(-26 * sq, -18, -12, -36 / sq, 2, -36 / sq);
    ctx.bezierCurveTo(16, -36 / sq, 26 * sq, -18, 22, 4);
    ctx.quadraticCurveTo(0, 12, -22, 4);
    ctx.closePath();
  };
  // spikes on the crown
  const spikes = () => {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = -2.55 + i * 0.42;
      const cx = 1, cy = -14, r = 21 / sq;
      ctx.moveTo(cx + Math.cos(a - 0.12) * r, cy + Math.sin(a - 0.12) * r);
      ctx.lineTo(cx + Math.cos(a) * (r + 7), cy + Math.sin(a) * (r + 7));
      ctx.lineTo(cx + Math.cos(a + 0.12) * r, cy + Math.sin(a + 0.12) * r);
      ctx.closePath();
    }
  };
  union(ctx, [head, spikes], rad(ctx, -4, -24, 40, '#a64ac0', '#7a2a8e', '#4a1a5e'));
  clipTo(ctx, head, () => {
    ctx.beginPath();
    for (let i = -2; i <= 2; i++) { ctx.moveTo(i * 7, -34); ctx.quadraticCurveTo(i * 10, -18, i * 9, 0); }
    stroke(ctx, 2, 'rgba(40,10,50,0.35)');
    spots(ctx, 40, 10, -20, 20, -30, -2, 1, 2.2, 'rgba(255,120,200,0.35)');
    shine(ctx, -9, -26, 7, 3.5, -0.6, 0.4);
  });
  // glowing angry eyes
  eye(ctx, -8, -10, 6.8, { white: '#fff27a', iris: '#ff9a1a', slit: true, look: 0.15, angry: 0.8, glow: '#ffd23a' });
  eye(ctx, 10, -10, 6.8, { white: '#fff27a', iris: '#ff9a1a', slit: true, look: 0.25, angry: 0, glow: '#ffd23a' });
  if (!SIL) {
    ctx.beginPath(); ctx.moveTo(19, -19); ctx.lineTo(3, -15.5); stroke(ctx, LW * 1.1);
    ctx.beginPath(); ctx.moveTo(-3, 0); ctx.quadraticCurveTo(1, -3, 5, 0); stroke(ctx, LW * 0.9);
  }
  ctx.restore();
};

S.sea_serpent = (ctx, p) => {
  const t = p * TAU;
  const n = 26;
  const P = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const x = -43 + s * 65;
    const env = Math.pow(1 - s, 0.6);
    P.push([x, env * 15 * Math.sin(TAU * 1.15 * s - t) + 4 - s * s * 10]);
  }
  const W = P.map((_, i) => { const s = i / n; return 1 + 8.5 * Math.pow(s, 0.5); });
  const N = normals(P);
  const hx = P[n][0], hy = P[n][1];
  // dorsal spikes
  ctx.beginPath();
  for (let i = 2; i < n; i += 2) {
    const a = P[i], nn = N[i], wd = W[i];
    const bx = a[0] - nn[0] * wd * 0.8, by = a[1] - nn[1] * wd * 0.8;
    const tx = a[0] - nn[0] * (wd + 3 + wd * 0.6) - 2.5, ty = a[1] - nn[1] * (wd + 3 + wd * 0.6);
    ctx.moveTo(bx + 2.2, by);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx - 2.2, by);
    ctx.closePath();
  }
  ctx.fillStyle = '#ff8a3a';
  ctx.fill();
  stroke(ctx, LW * 0.8);
  // tail fluke
  ctx.save();
  ctx.translate(P[0][0] + 2, P[0][1]);
  ctx.rotate(Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]));
  ctx.beginPath();
  ctx.moveTo(2, 0); ctx.quadraticCurveTo(-2, -6, -3, -10); ctx.quadraticCurveTo(-1, 0, -3, 10); ctx.quadraticCurveTo(-2, 6, 2, 0);
  paint(ctx, '#ff8a3a', LW * 0.8);
  ctx.restore();
  const body = () => band(ctx, P, W, -1, 1, 0, n, N);
  const head = () => {
    ctx.beginPath();
    ctx.moveTo(hx - 8, hy - 8);
    ctx.bezierCurveTo(hx + 2, hy - 14, hx + 14, hy - 12, hx + 26, hy - 6);
    ctx.quadraticCurveTo(hx + 28, hy - 2, hx + 25, hy + 1);
    ctx.lineTo(hx + 14, hy + 3);
    ctx.quadraticCurveTo(hx + 22, hy + 6, hx + 22, hy + 9);
    ctx.bezierCurveTo(hx + 10, hy + 12, hx, hy + 12, hx - 8, hy + 9);
    ctx.closePath();
  };
  // horns + frill (behind head)
  ctx.beginPath();
  ctx.moveTo(hx + 4, hy - 10); ctx.quadraticCurveTo(hx - 4, hy - 22, hx - 14, hy - 26);
  ctx.quadraticCurveTo(hx - 4, hy - 16, hx - 1, hy - 8);
  ctx.closePath();
  paint(ctx, '#f6e2a8', LW * 0.85);
  ctx.beginPath();
  ctx.moveTo(hx - 4, hy - 4);
  ctx.lineTo(hx - 16, hy - 14); ctx.lineTo(hx - 12, hy - 4);
  ctx.lineTo(hx - 20, hy - 2); ctx.lineTo(hx - 10, hy + 4);
  ctx.closePath();
  paint(ctx, '#ff8a3a', LW * 0.85);
  union(ctx, [body, head], lin(ctx, 0, -30, 0, 20, '#38c9a0', '#1f8a7a', '#14615a'));
  clipTo(ctx, () => multi(ctx, body, head), () => {
    band(ctx, P, W, 0.35, 1.05, 0, n, N);
    ctx.fillStyle = '#f6e2a8';
    ctx.fill();
    ctx.beginPath();
    for (let i = 1; i < n; i++) {
      ctx.moveTo(P[i][0] + N[i][0] * W[i] * 0.35, P[i][1] + N[i][1] * W[i] * 0.35);
      ctx.lineTo(P[i][0] + N[i][0] * W[i], P[i][1] + N[i][1] * W[i]);
    }
    stroke(ctx, 1, 'rgba(160,110,40,0.5)');
    // scales
    ctx.beginPath();
    for (let i = 2; i < n; i += 1) {
      const x = P[i][0] - N[i][0] * W[i] * 0.3, y = P[i][1] - N[i][1] * W[i] * 0.3, r = W[i] * 0.3;
      ctx.moveTo(x, y - r); ctx.arc(x, y, r, -Math.PI / 2, Math.PI / 2, true);
    }
    stroke(ctx, 1, 'rgba(10,60,50,0.4)');
    ctx.beginPath();
    ctx.moveTo(hx + 14, hy + 3); ctx.lineTo(hx + 30, hy + 3); ctx.lineTo(hx + 30, hy + 14); ctx.lineTo(hx - 4, hy + 14);
    ctx.fillStyle = '#f6e2a8';
    shine(ctx, hx + 8, hy - 9, 8, 2, 0.15, 0.45);
  });
  // nostril, mouth, teeth
  if (!SIL) {
    dot(ctx, hx + 23, hy - 6, 0.9, OUT);
    ctx.beginPath();
    ctx.moveTo(hx + 24, hy + 1); ctx.lineTo(hx + 25, hy + 4); ctx.lineTo(hx + 22, hy + 1.3);
    ctx.moveTo(hx + 19, hy + 1.8); ctx.lineTo(hx + 20, hy + 4.6); ctx.lineTo(hx + 17, hy + 2.2);
    ctx.fillStyle = '#fff'; ctx.fill(); stroke(ctx, 0.7);
  }
  // whisker
  ctx.beginPath();
  ctx.moveTo(hx + 22, hy - 2); ctx.quadraticCurveTo(hx + 26, hy + 10, hx + 18 + Math.sin(t) * 2, hy + 18);
  stroke(ctx, 3.4);
  if (!SIL) { ctx.beginPath(); ctx.moveTo(hx + 22, hy - 2); ctx.quadraticCurveTo(hx + 26, hy + 10, hx + 18 + Math.sin(t) * 2, hy + 18); stroke(ctx, 1.4, '#f6e2a8'); }
  eye(ctx, hx + 9, hy - 5, 4.8, { iris: '#ffcc22', slit: true, angry: 0.6 });
};

function flame(ctx, x, y, ang, len, wid, t, off, cols) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  const f = Math.sin(t * 2 + off) * wid * 0.35;
  const g = Math.sin(t + off * 1.7) * wid * 0.3;
  const build = (k) => {
    const L = len * k, Wd = wid * k;
    ctx.beginPath();
    ctx.moveTo(0, -Wd * 0.5);
    ctx.bezierCurveTo(L * 0.4, -Wd * 1.1, L * 0.6, -Wd * 0.2 + g, L * 0.75, -Wd * 0.45 + g);
    ctx.quadraticCurveTo(L * 0.8, f, L, f * 1.4 + g);
    ctx.quadraticCurveTo(L * 0.7, Wd * 0.3 + f, L * 0.55, Wd * 0.55 + g * 0.5);
    ctx.bezierCurveTo(L * 0.4, Wd * 1.0, L * 0.2, Wd * 0.7, 0, Wd * 0.5);
    ctx.closePath();
  };
  build(1);
  ctx.fillStyle = lin(ctx, 0, 0, len, 0, cols[0], cols[1], cols[2]);
  ctx.fill();
  stroke(ctx, LW * 0.85);
  if (!SIL) {
    build(0.62);
    ctx.fillStyle = 'rgba(255,240,150,0.85)';
    ctx.fill();
  }
  ctx.restore();
}

S.phoenix_fish = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t);
  const C1 = ['#ffe36a', '#ff8a1a', '#e8261a'];
  const C2 = ['#ffd23a', '#ff6a1a', '#c81a3a'];
  std(ctx, p, {
    body: { nose: 36, tail: -12, top: 14, bot: 12, hx: 10, ph: 5, blunt: 0.6 },
    col: ['#ff5a1a', '#ff9a2a', '#ffe48a'],
    under: () => {
      aura(ctx, 0, 0, 50, '#ff7a1a', 0.45, 40);
      if (!SIL) {
        for (let i = 0; i < 7; i++) {
          const fr = (p + i / 7) % 1;
          const x = -30 + ((i * 37) % 60) + Math.sin(fr * TAU + i) * 3;
          const y = 30 - fr * 66;
          sparkle(ctx, x, y, 2.2, '#ffe36a', Math.sin(fr * Math.PI));
        }
      }
    },
    tail: null,
    back: () => {
      // flaming tail
      ctx.save();
      ctx.translate(-10, 0);
      ctx.rotate(w * 0.15);
      flame(ctx, 0, 0, Math.PI - 0.55, 36, 11, t, 0.0, C2);
      flame(ctx, 0, 0, Math.PI + 0.55, 36, 11, t, 2.0, C2);
      flame(ctx, 0, 0, Math.PI, 40, 13, t, 1.0, C1);
      ctx.restore();
      // flaming dorsal + anal
      flame(ctx, 16, -10, -Math.PI * 0.78, 30, 10, t, 3.0, C1);
      flame(ctx, 6, -10, -Math.PI * 0.85, 28, 9, t, 4.0, C2);
      flame(ctx, 6, 10, Math.PI * 0.78, 24, 8, t, 5.0, C2);
    },
    pattern: () => {
      scales(ctx, -14, 28, -12, 10, 5, 'rgba(255,240,180,0.45)', 1.1);
    },
    gill: [22, 1, 9],
    front: () => flame(ctx, 18, 5, 2.5 + w * 0.15, 18, 7, t, 6.0, C1),
    eye: [27, -3, 6.5, { iris: '#ff3a1a' }],
    mouth: [35, 3, 3.5],
    over: () => {
      if (SIL) return;
      for (let i = 0; i < 4; i++) {
        const tw = Math.sin(t + i * 1.6);
        sparkle(ctx, [-36, 36, -20, 40][i], [-26, -24, 30, 18][i], 2.8 * (0.6 + 0.4 * tw), '#ffffff', 0.5 + 0.5 * tw);
      }
    },
  });
};

S.cosmic_manta = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t);
  aura(ctx, 0, 0, 50, '#5a3aff', 0.4, 42);
  const tipY = 33 + w * 1.6, tipX = -20 - w * 2.5;
  // long glowing tail
  const tailPts = [[-20, 0], [-30, w * 2], [-40, -w * 2.5], [-49, w * 3]];
  withGlow(ctx, '#7af0ff', 6, () => { smoothOpen(ctx, tailPts); stroke(ctx, 4.2); });
  if (!SIL) { smoothOpen(ctx, tailPts); stroke(ctx, 2, '#7af0ff'); }
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(26, -9);
    ctx.bezierCurveTo(18, -26, 0 - w * 3, -34, tipX, -tipY);
    ctx.bezierCurveTo(-4, -26, -10, -12, -22, -5);
    ctx.quadraticCurveTo(-25, 0, -22, 5);
    ctx.bezierCurveTo(-10, 12, -4, 26, tipX, tipY);
    ctx.bezierCurveTo(0 - w * 3, 34, 18, 26, 26, 9);
    ctx.quadraticCurveTo(28, 0, 26, -9);
    ctx.closePath();
  };
  const horn = (s) => {
    ctx.beginPath();
    ctx.moveTo(22, s * 7);
    ctx.quadraticCurveTo(36, s * 16, 42, s * (7 + w));
    ctx.quadraticCurveTo(38, s * 3, 26, s * 2);
    ctx.closePath();
  };
  withGlow(ctx, '#8a6aff', 10, () => {
    union(ctx, [body, () => horn(-1), () => horn(1)], rad(ctx, 6, 0, 44, '#5a3ad8', '#2a1a8a', '#120a48'));
  });
  clipTo(ctx, body, () => {
    // nebula
    ctx.fillStyle = rad(ctx, -2, -16, 16, 'rgba(255,90,220,0.55)', 'rgba(255,90,220,0)');
    ctx.fillRect(-30, -40, 60, 50);
    ctx.fillStyle = rad(ctx, 0, 18, 18, 'rgba(60,220,255,0.45)', 'rgba(60,220,255,0)');
    ctx.fillRect(-30, -10, 60, 50);
    // stars
    const R = rng(43);
    for (let i = 0; i < 26; i++) {
      const x = -22 + R() * 46, y = -36 + R() * 72, r = 0.4 + R() * 0.8;
      dot(ctx, x, y, r, `rgba(255,255,255,${0.5 + R() * 0.5})`);
    }
    for (let i = 0; i < 5; i++) {
      const x = -16 + R() * 34, y = -28 + R() * 56;
      const tw = 0.5 + 0.5 * Math.sin(t + i * 1.3);
      sparkle(ctx, x, y, 2.6 * (0.5 + tw * 0.5), '#ffffff', 0.4 + 0.6 * tw);
    }
    // constellation line
    ctx.beginPath();
    ctx.moveTo(-8, -24); ctx.lineTo(0, -18); ctx.lineTo(-4, -10); ctx.lineTo(6, -6);
    stroke(ctx, 0.8, 'rgba(200,220,255,0.5)');
    // glowing rim
    ctx.lineWidth = 3;
    body();
    ctx.strokeStyle = 'rgba(140,220,255,0.6)';
    ctx.stroke();
  });
  ctx.beginPath(); ctx.moveTo(27, -5); ctx.quadraticCurveTo(29, 0, 27, 5); stroke(ctx, LW * 0.9);
  eye(ctx, 21, -9, 4.4, { iris: '#7af0ff', glow: '#7af0ff' });
  eye(ctx, 21, 9, 4.4, { iris: '#7af0ff', glow: '#7af0ff' });
};

S.leviathan = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t);
  aura(ctx, 4, 0, 48, '#2ad8c8', 0.25, 38);
  const n = 18;
  const P = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const x = -33 + s * 51;
    P.push([x, Math.pow(1 - s, 0.9) * 7 * Math.sin(TAU * 0.9 * s - t) + 4]);
  }
  const W = P.map((_, i) => { const s = i / n; return 3 + 14 * Math.pow(s, 0.6); });
  const N = normals(P);
  const hx = P[n][0], hy = P[n][1];
  // tail fluke
  ctx.save();
  ctx.translate(P[0][0] + 2, P[0][1]);
  ctx.rotate(Math.atan2(P[1][1] - P[0][1], P[1][0] - P[0][0]) + w * 0.1);
  ctx.beginPath();
  ctx.moveTo(2, -2);
  ctx.quadraticCurveTo(-4, -10, -8, -18);
  ctx.quadraticCurveTo(-5, -4, -10, 0);
  ctx.quadraticCurveTo(-5, 4, -8, 18);
  ctx.quadraticCurveTo(-4, 10, 2, 2);
  ctx.closePath();
  paint(ctx, lin(ctx, 0, -18, 0, 18, '#1a6a72', '#0f4c5c'), LW);
  ctx.restore();
  // dorsal spikes
  ctx.beginPath();
  for (let i = 2; i < n; i += 2) {
    const a = P[i], nn = N[i], wd = W[i];
    const bx = a[0] - nn[0] * wd * 0.85, by = a[1] - nn[1] * wd * 0.85;
    const L = 4 + wd * 0.45;
    const tx = bx - nn[0] * L - 3, ty = by - nn[1] * L;
    ctx.moveTo(bx + 3, by); ctx.lineTo(tx, ty); ctx.lineTo(bx - 3, by); ctx.closePath();
  }
  ctx.fillStyle = '#d8e6c0';
  ctx.fill();
  stroke(ctx, LW * 0.85);
  // horns
  const horn = (ox, oy, s) => {
    ctx.beginPath();
    ctx.moveTo(hx + ox, hy + oy);
    ctx.bezierCurveTo(hx + ox - 6, hy + oy - 12 * s, hx + ox - 18, hy + oy - 14 * s, hx + ox - 26, hy + oy - 8 * s);
    ctx.bezierCurveTo(hx + ox - 16, hy + oy - 8 * s, hx + ox - 8, hy + oy - 4 * s, hx + ox + 5, hy + oy + 1 * s);
    ctx.closePath();
    paint(ctx, lin(ctx, hx + ox, 0, hx + ox - 26, 0, '#f2ecd0', '#b8a880'), LW * 0.9);
  };
  horn(4, -12, 1.4);
  const body = () => band(ctx, P, W, -1, 1, 0, n, N);
  const head = () => {
    ctx.beginPath();
    ctx.moveTo(hx - 6, hy - 17);
    ctx.bezierCurveTo(hx + 10, hy - 20, hx + 24, hy - 12, hx + 30, hy - 4);
    ctx.lineTo(hx + 31, hy + 1);
    ctx.lineTo(hx + 14, hy + 3);
    ctx.lineTo(hx + 28, hy + 6);
    ctx.bezierCurveTo(hx + 26, hy + 14, hx + 10, hy + 18, hx - 6, hy + 17);
    ctx.closePath();
  };
  union(ctx, [body, head], lin(ctx, 0, -24, 0, 24, '#2a8c8c', '#156070', '#0b3a48'));
  clipTo(ctx, () => multi(ctx, body, head), () => {
    // belly plates
    band(ctx, P, W, 0.45, 1.05, 0, n, N);
    ctx.fillStyle = '#b8c9a0';
    ctx.fill();
    ctx.beginPath();
    for (let i = 1; i < n; i++) {
      ctx.moveTo(P[i][0] + N[i][0] * W[i] * 0.45, P[i][1] + N[i][1] * W[i] * 0.45);
      ctx.lineTo(P[i][0] + N[i][0] * W[i] * 1.05, P[i][1] + N[i][1] * W[i] * 1.05);
    }
    stroke(ctx, 1.2, 'rgba(60,70,40,0.5)');
    // armour plates
    for (let i = 1; i < n; i += 2) {
      const a = P[i], nn = N[i], wd = W[i];
      ctx.beginPath();
      ctx.moveTo(a[0] - nn[0] * wd * 1.1 + 2, a[1] - nn[1] * wd * 1.1);
      ctx.quadraticCurveTo(a[0] - 5, a[1] - wd * 0.2, a[0] + nn[0] * wd * 0.45 + 2, a[1] + nn[1] * wd * 0.45);
      stroke(ctx, 1.8, 'rgba(5,30,40,0.55)');
      ctx.beginPath();
      ctx.moveTo(a[0] - nn[0] * wd * 0.9 - 1, a[1] - nn[1] * wd * 0.9);
      ctx.quadraticCurveTo(a[0] - 8, a[1] - wd * 0.3, a[0] - 2, a[1] + wd * 0.2);
      stroke(ctx, 1.2, 'rgba(140,255,240,0.3)');
    }
    // head plates
    ctx.beginPath();
    ctx.moveTo(hx + 2, hy - 18); ctx.quadraticCurveTo(hx + 4, hy - 4, hx - 2, hy + 10);
    ctx.moveTo(hx + 20, hy - 12); ctx.quadraticCurveTo(hx + 12, hy - 6, hx + 8, hy - 14);
    stroke(ctx, 1.6, 'rgba(5,30,40,0.5)');
    shine(ctx, hx + 10, hy - 13, 9, 2.4, 0.2, 0.4);
    // jaw underside
    ctx.beginPath();
    ctx.moveTo(hx + 14, hy + 3); ctx.lineTo(hx + 32, hy + 6); ctx.lineTo(hx + 30, hy + 20); ctx.lineTo(hx - 4, hy + 20);
    ctx.fillStyle = 'rgba(184,201,160,0.85)';
    ctx.fill();
  });
  // mouth + teeth
  ctx.beginPath();
  ctx.moveTo(hx + 31, hy + 1); ctx.lineTo(hx + 14, hy + 3); ctx.lineTo(hx + 28, hy + 6);
  stroke(ctx, LW * 0.9);
  if (!SIL) {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const x = hx + 17 + i * 3.4, y = hy + 2.8 - i * 0.45;
      ctx.moveTo(x, y); ctx.lineTo(x + 1.2, y + 3.4); ctx.lineTo(x + 2.4, y - 0.2);
    }
    ctx.fillStyle = '#fff'; ctx.fill(); stroke(ctx, 0.7);
  }
  horn(-2, -8, 1.1);
  eye(ctx, hx + 13, hy - 7, 5, { white: '#d8fff8', iris: '#2af0d8', slit: true, angry: 0.8, glow: '#2af0d8' });
  // fin
  pec(ctx, hx - 4, hy + 10, 14, lin(ctx, 0, 0, 14, 0, '#1a6a72', '#2a9a9a'), 2.3, w);
};

S.golden_koi = (ctx, p) => {
  const t = p * TAU, w = Math.sin(t), w2 = Math.sin(t + 0.9);
  const gold = (x0, y0, x1, y1) => lin(ctx, x0, y0, x1, y1, 'rgba(255,232,140,0.95)', 'rgba(255,190,60,0.85)', 'rgba(255,245,200,0.75)');
  std(ctx, p, {
    body: { nose: 40, tail: -20, top: 15, bot: 13, hx: 8, ph: 5, blunt: 0.62 },
    col: ['#e8a412', '#ffd23a', '#fff2a8'],
    under: () => {
      aura(ctx, 0, 0, 50, '#ffcc33', 0.5, 40);
    },
    tail: { type: 'veil', len: 26, spread: 22, ph: 5, ang: 0.14, flex: 0.25, fill: ['rgba(255,214,90,0.95)', 'rgba(255,180,40,0.85)', 'rgba(255,240,190,0.7)'], rays: 6 },
    back: () => {
      // flowing butterfly dorsal
      ctx.beginPath();
      ctx.moveTo(16, -13);
      ctx.bezierCurveTo(10, -30, -14, -34 + w2 * 2, -30, -28 + w2 * 3);
      ctx.quadraticCurveTo(-22, -20, -14, -10);
      ctx.closePath();
      paint(ctx, gold(0, -12, -30, -30));
      fin(ctx, [-4, 11, -12, 26, -26 + w2 * 2, 26, -16, 16, -16, 7], gold(0, 10, -20, 26), 4);
    },
    pattern: () => {
      scales(ctx, -22, 32, -14, 12, 5.5, 'rgba(200,120,0,0.45)', 1.2);
      // shimmer sweeping across
      const sx = -70 + 140 * p;
      ctx.fillStyle = lin(ctx, sx - 12, 0, sx + 12, 0, 'rgba(255,255,255,0)', 'rgba(255,255,255,0.7)', 'rgba(255,255,255,0)');
      ctx.save(); ctx.transform(1, 0, -0.5, 1, 0, 0); ctx.fillRect(sx - 12, -20, 24, 40); ctx.restore();
      ctx.fillStyle = 'rgba(255,90,40,0.55)';
      ell(ctx, 22, -11, 6, 3.5, 0.3); ctx.fill();
    },
    gill: [22, 1, 9],
    pec: [17, 7, 16, gold(0, 0, 16, 0), 2.35, 1, 0.55],
    eye: [30, -4, 6.5, { iris: '#a0400a' }],
    mouth: [39, 3, 3.5],
    over: () => {
      ctx.beginPath();
      ctx.moveTo(38, 4); ctx.quadraticCurveTo(44, 8, 46 + w, 14);
      ctx.moveTo(36, 5); ctx.quadraticCurveTo(39, 10, 37 + w, 16);
      stroke(ctx, LW * 1.4);
      if (!SIL) {
        ctx.beginPath();
        ctx.moveTo(38, 4); ctx.quadraticCurveTo(44, 8, 46 + w, 14);
        ctx.moveTo(36, 5); ctx.quadraticCurveTo(39, 10, 37 + w, 16);
        stroke(ctx, 1.4, '#ffe48a');
        // tiny crown of sparkles
        for (let i = 0; i < 6; i++) {
          const tw = 0.5 + 0.5 * Math.sin(t + i * 1.05);
          const pos = [[-38, -30], [36, -26], [-44, 20], [6, -30], [30, 26], [-8, 30]][i];
          sparkle(ctx, pos[0], pos[1], 3.2 * (0.45 + 0.55 * tw), '#fffbe0', 0.35 + 0.65 * tw);
        }
      }
    },
  });
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// Species are authored slightly loose; this keeps wagging tails/outlines inside the box.
const FIT = 0.94;
const DRAW = FISH.map((f) => S[f.id] || S.minnow);

function drawSpecies(ctx, level, phase) {
  const i = Math.max(1, Math.min(DRAW.length, Math.round(level) || 1)) - 1;
  let ph = phase % 1;
  if (ph < 0) ph += 1;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.scale(FIT, FIT);
  DRAW[i](ctx, ph);
  ctx.restore();
}

let silCanvas = null;

function deviceScale(ctx) {
  if (typeof ctx.getTransform !== 'function') return 1;
  const m = ctx.getTransform();
  return Math.max(0.05, Math.hypot(m.a, m.b));
}

/**
 * Draw species `level` centred at the origin, facing right, in a 100x80 box.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} level 1..45
 * @param {number} phase looping animation phase in [0,1)
 * @param {{silhouette?: boolean, silhouetteColor?: string}} opts
 */
export function drawFish(ctx, level, phase = 0, opts = {}) {
  const scale = deviceScale(ctx);
  if (!opts.silhouette) {
    const prevPX = PX;
    PX = scale;
    try { drawSpecies(ctx, level, phase); } finally { PX = prevPX; }
    return;
  }
  // Silhouette: render into a scratch canvas, flatten to one colour, then blit.
  const W = Math.max(2, Math.ceil(110 * scale)), H = Math.max(2, Math.ceil(100 * scale));
  if (!silCanvas) silCanvas = document.createElement('canvas');
  const c = silCanvas;
  if (c.width < W || c.height < H) { c.width = Math.max(c.width, W); c.height = Math.max(c.height, H); }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.clearRect(0, 0, c.width, c.height);
  g.setTransform(scale, 0, 0, scale, W / 2, H / 2);
  const prevSIL = SIL, prevPX = PX;
  SIL = true; PX = scale;
  try { drawSpecies(g, level, phase); } finally { SIL = prevSIL; PX = prevPX; }
  g.setTransform(1, 0, 0, 1, 0, 0);
  // make translucent parts opaque
  g.drawImage(c, 0, 0, W, H, 0, 0, W, H);
  g.drawImage(c, 0, 0, W, H, 0, 0, W, H);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = opts.silhouetteColor || '#203040';
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.drawImage(c, 0, 0, W, H, -55, -50, 110, 100);
  ctx.restore();
}

const spriteCache = new Map();
const SPRITE_CACHE_MAX = 1500;

/**
 * Cached offscreen canvas (size x round(size*0.8)) with the fish fitted inside.
 */
export function getFishSprite(level, size, frame = 0, frames = 1, silhouette = false) {
  size = Math.max(4, Math.round(size));
  frames = Math.max(1, frames | 0);
  frame = ((frame | 0) % frames + frames) % frames;
  const key = `${level}|${size}|${frame}|${frames}|${silhouette ? 1 : 0}`;
  let c = spriteCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = size;
  c.height = Math.round(size * 0.8);
  const g = c.getContext('2d');
  const s = size / 100;
  g.setTransform(s, 0, 0, s, size / 2, c.height / 2);
  drawFish(g, level, frame / frames, { silhouette });
  if (spriteCache.size >= SPRITE_CACHE_MAX) spriteCache.delete(spriteCache.keys().next().value);
  spriteCache.set(key, c);
  return c;
}

const urlCache = new Map();

/** Cached PNG data URL of the fish (phase 0), for <img> usage. */
export function fishIconURL(level, size = 96, silhouette = false) {
  const key = `${level}|${Math.round(size)}|${silhouette ? 1 : 0}`;
  let u = urlCache.get(key);
  if (!u) {
    u = getFishSprite(level, size, 0, 1, silhouette).toDataURL('image/png');
    urlCache.set(key, u);
  }
  return u;
}
