// Procedural fish artwork for Fish Merge — naturalistic style.
//
// Every species is drawn with Canvas 2D paths in a 100 x 80 design box centred
// on the origin, facing RIGHT (head toward +x). Everything stays inside
// x ∈ [-50, 50], y ∈ [-40, 40]. The caller scales / translates the context.
//
//   drawFish(ctx, level, phase, opts)   – draw directly into any context
//   getFishSprite(level, size, frame, frames, silhouette) – cached canvas
//   fishIconURL(level, size, silhouette) – cached PNG data URL
//
// `phase` ∈ [0, 1) drives a seamless swim loop: every animated term is a
// periodic function of 2π·phase (integer multiples only), so phase 0 == 1.
//
// Most species are built from one deformable "body": a centreline that carries
// a travelling wave (amplitude growing toward the tail) plus a half-height
// profile. Body-space coordinates (u along the body: 0 = snout, 1 = tail base;
// v across: -1 = back edge, +1 = belly edge) map onto the bending body, so
// shading strips, scales, spots, eyes and fins all ride the undulation.

import { FISH } from '../data/fish.js';

const TAU = Math.PI * 2;
const PI = Math.PI;

let SIL = false;   // silhouette pass: shapes only, no decoration / glow
let PX = 1;        // device pixels per design unit (for shadowBlur)
let FS = 1, FCX = 0, FCY = 0; // current auto-fit scale + centre (species units)

// ---------------------------------------------------------------------------
// Colour + math helpers
// ---------------------------------------------------------------------------

const RGB = new Map();
function rgb(hex) {
  let c = RGB.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    RGB.set(hex, c);
  }
  return c;
}
function rgba(hex, a) {
  const c = rgb(hex);
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
const h2 = (v) => (v < 16 ? '0' : '') + v.toString(16);
function mix(a, b, t) {
  const p = rgb(a), q = rgb(b);
  return '#' + h2(Math.round(p[0] + (q[0] - p[0]) * t)) + h2(Math.round(p[1] + (q[1] - p[1]) * t)) + h2(Math.round(p[2] + (q[2] - p[2]) * t));
}
const dk = (c, t = 0.3) => mix(c, '#000000', t);
const lt = (c, t = 0.3) => mix(c, '#ffffff', t);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sin = Math.sin, cos = Math.cos;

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

// Sample a [[v, hex], ...] colour ramp.
function ramp(cols, v) {
  if (v <= cols[0][0]) return cols[0][1];
  for (let i = 1; i < cols.length; i++) {
    if (v <= cols[i][0]) {
      const a = cols[i - 1], b = cols[i];
      return mix(a[1], b[1], (v - a[0]) / (b[0] - a[0] || 1));
    }
  }
  return cols[cols.length - 1][1];
}

// Countershaded flank ramp: dark back → sheen → flank → pale belly.
function cs(back, flank, belly, o = {}) {
  const sheen = o.sheen || lt(flank, 0.28);
  return [
    [-1, dk(back, 0.32)], [-0.78, back], [-0.48, mix(back, flank, 0.55)],
    [-0.3, sheen], [-0.08, flank], [o.mid ?? 0.4, mix(flank, belly, 0.6)],
    [0.72, belly], [1, dk(belly, o.belDk ?? 0.22)],
  ];
}

// Cubic Hermite through [[u, a, b, ...]] control rows → fn(u) → [a, b, ...]
function curve(pts) {
  const n = pts.length, m = pts[0].length - 1;
  const tan = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const du = b[0] - a[0] || 1;
    const r = [];
    for (let j = 1; j <= m; j++) r.push((b[j] - a[j]) / du);
    return r;
  });
  return (u) => {
    if (u <= pts[0][0]) return pts[0].slice(1);
    if (u >= pts[n - 1][0]) return pts[n - 1].slice(1);
    let i = 0;
    while (u > pts[i + 1][0]) i++;
    const p = pts[i], q = pts[i + 1], h = q[0] - p[0], s = (u - p[0]) / h;
    const s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    const r = [];
    for (let j = 1; j <= m; j++) r.push(h00 * p[j] + h10 * h * tan[i][j - 1] + h01 * q[j] + h11 * h * tan[i + 1][j - 1]);
    return r;
  };
}

// Catmull-Rom through 2D points → fn(t∈[0,1]) → [x, y]
function spline(P) {
  const n = P.length - 1;
  return (t) => {
    const f = clamp(t, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(f)), s = f - i;
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(n, i + 2)];
    const s2 = s * s, s3 = s2 * s;
    const c = (a, b, c_, d) => 0.5 * (2 * b + (-a + c_) * s + (2 * a - 5 * b + 4 * c_ - d) * s2 + (-a + 3 * b - 3 * c_ + d) * s3);
    return [c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])];
  };
}

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

function smoothClosed(ctx, p) {
  const n = p.length;
  ctx.beginPath();
  ctx.moveTo((p[n - 1][0] + p[0][0]) / 2, (p[n - 1][1] + p[0][1]) / 2);
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  ctx.closePath();
}

function smoothOpen(ctx, p, move = true) {
  if (move) { ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]); } else ctx.lineTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1];
    ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  const l = p[p.length - 1];
  ctx.lineTo(l[0], l[1]);
}

function ell(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, TAU);
}
function dot(ctx, x, y, r, col) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.01, r), 0, TAU);
  ctx.fillStyle = col;
  ctx.fill();
}
function lin(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
function radg(ctx, x, y, r0, r1, stops, fx = x, fy = y) {
  const g = ctx.createRadialGradient(fx, fy, r0, x, y, r1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
function line(ctx, pts, col, w) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.strokeStyle = col;
  ctx.lineWidth = w;
  ctx.stroke();
}

// Soft radial glow (skipped in silhouettes).
function aura(ctx, x, y, r, col, a = 0.5, ry = r) {
  if (SIL) return;
  // keep soft glows inside the sprite box after auto-fit scaling
  r = Math.max(1, Math.min(r, 49 / FS - Math.abs(x - FCX)));
  ry = Math.max(1, Math.min(ry, 39 / FS - Math.abs(y - FCY)));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / r);
  ctx.fillStyle = radg(ctx, 0, 0, 0, r, [[0, rgba(col, a)], [0.4, rgba(col, a * 0.45)], [1, rgba(col, 0)]]);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// Is (x, y) (species units) inside the visible sprite box, with margin m?
function inBox(x, y, m = 0) {
  return Math.abs(x - FCX) < 50 / FS - m && Math.abs(y - FCY) < 40 / FS - m;
}

function glowOn(ctx, col, blur) {
  if (SIL) return;
  ctx.shadowColor = col;
  ctx.shadowBlur = blur * PX;
}
function glowOff(ctx) {
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';
}

// Tapered ribbon along a polyline. w(t) = half-width.
function ribbon(ctx, pts, w, capFront = true) {
  const n = pts.length - 1, L = [], R = [];
  for (let i = 0; i <= n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    const hw = w(i / n);
    L.push([pts[i][0] - ty * hw, pts[i][1] + tx * hw]);
    R.push([pts[i][0] + ty * hw, pts[i][1] - tx * hw]);
  }
  const ring = L.concat(R.reverse());
  smoothClosed(ctx, ring);
  return { L, R: R.reverse() };
}

// Integrate a curling chain: angle(t) along length.
function chain(x, y, len, n, angle) {
  const P = [[x, y]];
  const ds = len / n;
  for (let i = 1; i <= n; i++) {
    const a = angle((i - 0.5) / n);
    x += cos(a) * ds;
    y += sin(a) * ds;
    P.push([x, y]);
  }
  return P;
}

// ---------------------------------------------------------------------------
// The deformable body
// ---------------------------------------------------------------------------

function makeBody(sp, ph) {
  const { x0 = -30, x1 = 40, y = 0, amp = 1.8, k = 0.85, head = 0.06, pow = 2, nose = 0.05, arch = null, lag = 0, n = 34, cl = null } = sp;
  const pf = curve(sp.prof);
  const L = sp.L ?? (x1 - x0);
  const w = TAU * ph + lag;
  const wave = (u) => amp * (head + (1 - head) * Math.pow(Math.max(0, u), pow)) * sin(w - TAU * k * u);
  const C = cl
    ? (u) => cl(u, ph)
    : (u) => [x1 - (x1 - x0) * u, y + wave(u) + (arch ? arch(u, ph) : 0)];
  const fr = (u) => {
    const e = 0.003;
    const a = C(u - e), b = C(u + e), c = C(u);
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    if (cl) { // custom centreline: add wave along the normal
      const d = wave(u);
      c[0] += ty * d; c[1] += -tx * d;
    }
    return { x: c[0], y: c[1], tx, ty, nx: ty, ny: -tx };
  };
  const sc = sp.scaleH ? sp.scaleH(ph) : 1;
  const hh = (u) => {
    const r = pf(u);
    let t = Math.max(0, r[0]) * sc, b = Math.max(0, r[1]) * sc;
    if (u < nose) {
      const q = Math.sqrt(Math.max(0, 1 - (1 - u / nose) ** 2));
      t *= q; b *= q;
    }
    return [t, b];
  };
  const P = (u, v) => {
    const f = fr(u), h = hh(u);
    const o = v < 0 ? v * h[0] : v * h[1];
    return [f.x + f.nx * o, f.y + f.ny * o];
  };
  const us = [];
  for (let i = 0; i <= n; i++) us.push(Math.pow(i / n, 1.25));
  const F = us.map(fr), H = us.map(hh);
  const Pi = (i, v) => {
    const f = F[i], h = H[i];
    const o = v < 0 ? v * h[0] : v * h[1];
    return [f.x + f.nx * o, f.y + f.ny * o];
  };
  const B = { sp, ph, L, fr, hh, P, us, F, H, Pi, n, k };
  B.outline = (ctx) => {
    const pts = [];
    for (let i = n; i >= 0; i--) pts.push(Pi(i, -1));
    for (let i = 1; i <= n; i++) pts.push(Pi(i, 1));
    smoothClosed(ctx, pts);
  };
  // polygon of the body region between v0(u) and v1(u) for u∈[u0,u1]
  B.region = (ctx, u0, u1, v0, v1, m = 18) => {
    const V0 = typeof v0 === 'function' ? v0 : () => v0;
    const V1 = typeof v1 === 'function' ? v1 : () => v1;
    const pts = [];
    for (let i = 0; i <= m; i++) { const u = lerp(u0, u1, i / m); pts.push(P(u, V0(u))); }
    for (let i = m; i >= 0; i--) { const u = lerp(u0, u1, i / m); pts.push(P(u, V1(u))); }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  };
  B.ang = (u) => { const f = fr(u); return Math.atan2(f.ty, f.tx); }; // pointing tailward
  return B;
}

// Countershading strips that follow the local body height.
function shadeStrips(ctx, B, cols) {
  const span = 2.4, n = B.n;
  let mh = 0;
  for (const h of B.H) mh = Math.max(mh, h[0] + h[1]);
  // ~2.5 device px per strip: smooth at popup sizes, cheap for small sprites
  const ns = clamp(Math.round(mh * PX * FS / 2.5), 10, 44);
  for (let s = 0; s < ns; s++) {
    const va = -1.2 + span * s / ns, vb = va + span / ns + 0.025;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) { const p = B.Pi(i, va); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
    for (let i = n; i >= 0; i--) { const p = B.Pi(i, vb); ctx.lineTo(p[0], p[1]); }
    ctx.closePath();
    ctx.fillStyle = ramp(cols, clamp(va + span / ns / 2, -1, 1));
    ctx.fill();
  }
}

// Overlapping scale arcs (free edge toward the tail), clipped by caller.
function scaleTex(ctx, B, o) {
  const { s = 2.5, u0 = 0.17, u1 = 0.98, col = '#000000', a = 0.16, w = 0.35, hi = null, hiA = 0.14, v0 = -1.05, v1 = 1.05 } = o;
  const du = s / B.L * 0.85;
  const arcs = (dx, dy) => {
    ctx.beginPath();
    let c = 0;
    for (let u = u0; u <= u1; u += du, c++) {
      const f = B.fr(u), h = B.hh(u), Ht = h[0] + h[1];
      if (Ht < 0.8) continue;
      const rows = Math.max(1, Math.round(Ht / (s * 0.8)));
      const ang = Math.atan2(f.ty, f.tx);
      for (let r = -1; r <= rows; r++) {
        const vv = -1 + 2 * (r + (c & 1) * 0.5) / rows;
        if (vv < v0 || vv > v1) continue;
        const off = vv < 0 ? vv * h[0] : vv * h[1];
        const x = f.x + f.nx * off + dx, y = f.y + f.ny * off + dy, rr = s * 0.62;
        ctx.moveTo(x + cos(ang - 1.2) * rr, y + sin(ang - 1.2) * rr);
        ctx.arc(x, y, rr, ang - 1.2, ang + 1.2);
      }
    }
  };
  ctx.lineWidth = w;
  if (hi) { arcs(0.35 * w * 2, -0.25 * w * 2); ctx.strokeStyle = rgba(hi, hiA); ctx.stroke(); }
  arcs(0, 0);
  ctx.strokeStyle = rgba(col, a);
  ctx.stroke();
}

// Polyline along the body at v(u).
function bodyLine(ctx, B, u0, u1, v, col, a, w, m = 20) {
  const V = typeof v === 'function' ? v : () => v;
  const pts = [];
  for (let i = 0; i <= m; i++) { const u = lerp(u0, u1, i / m); pts.push(B.P(u, V(u))); }
  smoothOpen(ctx, pts);
  ctx.strokeStyle = rgba(col, a);
  ctx.lineWidth = w;
  ctx.stroke();
}

// Irregular blob in body space.
function blob(ctx, B, u, v, ru, rv, seed = 1, rough = 0.28, m = 12) {
  const r = rng(seed);
  const pts = [];
  for (let j = 0; j < m; j++) {
    const th = TAU * j / m, k = 1 + rough * (r() * 2 - 1);
    pts.push(B.P(u + ru * cos(th) * k, v + rv * sin(th) * k));
  }
  smoothClosed(ctx, pts);
}

// Random spots in body space (one path, one fill).
function spots(ctx, B, seed, n, u0, u1, v0, v1, r0, r1, col, a = 1) {
  const r = rng(seed);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const p = B.P(lerp(u0, u1, r()), lerp(v0, v1, r()));
    const rr = lerp(r0, r1, r());
    ctx.moveTo(p[0] + rr, p[1]);
    ctx.arc(p[0], p[1], rr, 0, TAU);
  }
  ctx.fillStyle = rgba(col, a);
  ctx.fill();
}

// Vertical band across the body at uc (width wu in u), curved.
function bar(ctx, B, uc, wu, col, a = 1, o = {}) {
  const { curve: cv = 0, v0 = -1.3, v1 = 1.3, wob = 0, seed = 0, m = 14 } = o;
  const pts = [];
  for (let i = 0; i <= m; i++) {
    const v = lerp(v0, v1, i / m);
    pts.push(B.P(uc - wu / 2 + cv * v * v + wob * sin(v * 5 + seed), v));
  }
  for (let i = m; i >= 0; i--) {
    const v = lerp(v0, v1, i / m);
    pts.push(B.P(uc + wu / 2 + cv * v * v + wob * sin(v * 5 + seed + 2), v));
  }
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) ctx.lineTo(p[0], p[1]);
  ctx.closePath();
  ctx.fillStyle = rgba(col, a);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Fins
// ---------------------------------------------------------------------------

// Draw a membrane fin from rays [{bx,by, cx,cy, ex,ey}] (base → control → tip).
function drawFin(ctx, R, o) {
  const { col = '#9aa0a0', a = 0.6, tip = null, ray = null, rayA = 0.4, rayW = 0.32, edgeA = 0.22, sharp = false, notch = 0, deco = null, glow = null, tipA } = o;
  const n = R.length - 1;
  const membrane = () => {
    ctx.beginPath();
    ctx.moveTo(R[0].bx, R[0].by);
    for (let i = 1; i <= n; i++) ctx.lineTo(R[i].bx, R[i].by);
    const T = [];
    for (let i = n; i >= 0; i--) {
      T.push([R[i].ex, R[i].ey]);
      if (notch && i > 0) {
        const p = R[i], q = R[i - 1];
        const mx = (p.ex + q.ex) / 2, my = (p.ey + q.ey) / 2, bx = (p.bx + q.bx) / 2, by = (p.by + q.by) / 2;
        T.push([lerp(mx, bx, notch), lerp(my, by, notch)]);
      }
    }
    if (sharp || notch) for (const p of T) ctx.lineTo(p[0], p[1]);
    else smoothOpen(ctx, T, false);
    ctx.closePath();
  };
  membrane();
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return; }
  let bx = 0, by = 0, ex = 0, ey = 0;
  for (const r of R) { bx += r.bx; by += r.by; ex += r.ex; ey += r.ey; }
  bx /= R.length; by /= R.length; ex /= R.length; ey /= R.length;
  if (glow) glowOn(ctx, glow[0], glow[1]);
  ctx.fillStyle = lin(ctx, bx, by, ex, ey, [[0, rgba(col, a)], [1, rgba(tip || col, tipA ?? a * 0.75)]]);
  ctx.fill();
  if (glow) glowOff(ctx);
  if (deco) { ctx.save(); ctx.clip(); deco(ctx, R); ctx.restore(); }
  if (ray) {
    ctx.beginPath();
    for (const r of R) {
      ctx.moveTo(r.bx, r.by);
      ctx.quadraticCurveTo(r.cx, r.cy, lerp(r.bx, r.ex, 0.97), lerp(r.by, r.ey, 0.97));
    }
    ctx.strokeStyle = rgba(ray, rayA);
    ctx.lineWidth = rayW;
    ctx.stroke();
  }
  if (edgeA) {
    membrane();
    ctx.strokeStyle = rgba(dk(tip || col, 0.45), edgeA);
    ctx.lineWidth = 0.35;
    ctx.stroke();
  }
}

const fnOf = (x, d) => (typeof x === 'function' ? x : Array.isArray(x) ? (t) => lerp(x[0], x[1], t) : () => (x ?? d));
const LEN = {
  tri: (h, pk = 0.25, e = 0.15, s = 0.45) => (t) => h * (t < pk ? s + (1 - s) * t / pk : 1 - (1 - e) * (t - pk) / (1 - pk)),
  round: (h, s = 0.35) => (t) => h * (s + (1 - s) * sin(PI * t)),
  sail: (h, s = 0.5) => (t) => h * (s + (1 - s) * sin(PI * Math.pow(t, 0.8))) * (1 - 0.35 * t),
};

// Fin along a body edge (dorsal / anal / continuous fins).
function finAlong(ctx, B, ph, o) {
  const { u0, u1, side = -1, n = 10, v = 0.86, rip = 0.08, wk = 0.7, off = 0, w = 1 } = o;
  const lenF = fnOf(o.len, 6), angF = fnOf(o.ang, 1.0);
  const R = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = lerp(u0, u1, t), f = B.fr(u), h = B.hh(u);
    const d = side < 0 ? -h[0] * v : h[1] * v;
    const bx = f.x + f.nx * d, by = f.y + f.ny * d;
    const ox = side < 0 ? -f.nx : f.nx, oy = side < 0 ? -f.ny : f.ny;
    const a0 = angF(t), a1 = a0 + rip * sin(TAU * ph * w - TAU * wk * t + off);
    const L = lenF(t);
    R.push({
      bx, by,
      cx: bx + (f.tx * cos(a0) + ox * sin(a0)) * L * 0.5, cy: by + (f.ty * cos(a0) + oy * sin(a0)) * L * 0.5,
      ex: bx + (f.tx * cos(a1) + ox * sin(a1)) * L, ey: by + (f.ty * cos(a1) + oy * sin(a1)) * L,
    });
  }
  drawFin(ctx, R, o);
  return R;
}

// Fan fin from a short base at body point (pectoral / pelvic).
function fanFin(ctx, B, ph, o) {
  const { u = 0.25, v = 0.4, len = 10, ang = 0.6, spread = 0.6, n = 7, flut = 0.2, w = 2, off = 0, base = 1.6, fore = 0.22, side = 1 } = o;
  const lenF = o.lenF || ((t) => 0.6 + 0.4 * cos((t - 0.2) * 2.4));
  const f = B.fr(u), p = B.P(u, v);
  const ta = Math.atan2(f.ty, f.tx);
  const wv = sin(TAU * ph * w + off);
  const ca = ta - ang * side + flut * wv;
  const sc = 1 - fore * (0.5 + 0.5 * sin(TAU * ph * w + off + 1.3));
  const R = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const bx = p[0] + f.nx * base * (t - 0.5), by = p[1] + f.ny * base * (t - 0.5);
    const a = ca + side * spread * (0.5 - t);
    const a0 = a - flut * wv * 0.5;
    const Ln = len * lenF(t) * sc;
    R.push({ bx, by, cx: bx + cos(a0) * Ln * 0.5, cy: by + sin(a0) * Ln * 0.5, ex: bx + cos(a) * Ln, ey: by + sin(a) * Ln });
  }
  drawFin(ctx, R, o);
  return R;
}

function caudLen(type, s) {
  const a = Math.abs(s);
  switch (type) {
    case 'fork': return 0.5 + 0.5 * Math.pow(a, 1.2);
    case 'deep': return 0.3 + 0.7 * Math.pow(a, 1.0);
    case 'lunate': return 0.14 + 0.86 * Math.pow(a, 1.6);
    case 'round': return Math.sqrt(Math.max(0, 1 - 0.6 * s * s));
    case 'trunc': return 0.92 + 0.12 * s * s;
    case 'emarg': return 0.8 + 0.22 * Math.pow(a, 1.5);
    case 'fan': return 1 - 0.1 * s * s;
    case 'shark': return s < 0 ? 0.28 + 0.72 * Math.pow(a, 1.05) : 0.28 + 0.34 * Math.pow(a, 0.85);
    case 'hypo': return s > 0 ? 0.3 + 0.7 * Math.pow(a, 1.0) : 0.3 + 0.42 * Math.pow(a, 0.9);
    case 'point': return 1 - 0.8 * Math.pow(a, 0.8);
    default: return 1;
  }
}

// Caudal fin attached to the tail base; sweeps, flexes and foreshortens.
function caudal(ctx, B, ph, o) {
  const { type = 'fork', len = 16, up = 0.72, dn, n = 14, ub = 0.94, h = 0.85, sweep = 0.16, fore = 0.2, flex = 0.22, lagC = 0.8, flow = 0 } = o;
  const spD = dn ?? up;
  const sp = B.sp;
  const wph = TAU * ph - TAU * (sp.k ?? 0.85) + (sp.lag || 0) - lagC;
  const f = B.fr(ub);
  const ta = Math.atan2(f.ty, f.tx) + sweep * sin(wph);
  const fs = 1 - fore * (0.5 - 0.5 * cos(2 * wph));
  const pT = B.P(ub, -h), pB = B.P(ub, h);
  const ax = cos(ta), ay = sin(ta);
  const R = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = 2 * t - 1;
    const a = -s * (s < 0 ? up : spD);
    const L = len * caudLen(type, s);
    const fl = flex * sin(wph - 1.3 - t * flow * 3) * (0.6 + 0.4 * Math.abs(s)) + flow * 0.25 * sin(TAU * ph * 2 - t * 5);
    const bx = lerp(pT[0], pB[0], t), by = lerp(pT[1], pB[1], t);
    const pt = (ang, l) => {
      const dx = cos(ang) * l, dy = sin(ang) * l;
      return [bx + dx * fs * ax - dy * ay, by + dx * fs * ay + dy * ax];
    };
    const c = pt(a, L * 0.5), e = pt(a + fl, L);
    R.push({ bx, by, cx: c[0], cy: c[1], ex: e[0], ey: e[1] });
  }
  const sharp = o.sharp ?? !['round', 'fan', 'trunc'].includes(type);
  drawFin(ctx, R, { ...o, sharp });
  return R;
}

// Fleshy lobed fin (coelacanth): a muscular stalk with a ray fan at its end.
function lobeFin(ctx, x, y, ang, len, col, ph, off, o = {}) {
  const sw = 0.35 * sin(TAU * ph + off);
  const a = ang + sw;
  const ex = x + cos(a) * len * 0.45, ey = y + sin(a) * len * 0.45;
  ctx.save();
  // ray fan
  const R = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, aa = a + (t - 0.5) * 1.2 + 0.15 * sin(TAU * ph + off - 1);
    const L = len * 0.62 * (0.75 + 0.25 * sin(PI * t));
    const bx = ex + cos(a + PI / 2) * (t - 0.5) * len * 0.22, by = ey + sin(a + PI / 2) * (t - 0.5) * len * 0.22;
    R.push({ bx, by, cx: bx + cos(aa) * L * 0.5, cy: by + sin(aa) * L * 0.5, ex: bx + cos(aa) * L, ey: by + sin(aa) * L });
  }
  drawFin(ctx, R, { col: o.fin || col, a: 0.75, ray: dk(col, 0.4), rayA: 0.5 });
  // stalk
  const wdt = len * 0.15;
  ctx.beginPath();
  ctx.moveTo(x + cos(a + PI / 2) * wdt, y + sin(a + PI / 2) * wdt);
  ctx.quadraticCurveTo(ex + cos(a + PI / 2) * wdt * 1.1, ey + sin(a + PI / 2) * wdt * 1.1, ex + cos(a) * len * 0.12, ey + sin(a) * len * 0.12);
  ctx.quadraticCurveTo(ex - cos(a + PI / 2) * wdt * 1.1, ey - sin(a + PI / 2) * wdt * 1.1, x - cos(a + PI / 2) * wdt, y - sin(a + PI / 2) * wdt);
  ctx.closePath();
  ctx.fillStyle = SIL ? '#000' : lin(ctx, x, y, ex, ey, [[0, col], [1, lt(col, 0.15)]]);
  ctx.fill();
  if (!SIL) { ctx.strokeStyle = rgba(dk(col, 0.5), 0.35); ctx.lineWidth = 0.4; ctx.stroke(); }
  ctx.restore();
}

// Reptile paddle flipper: tapering hydrofoil with bone hints.
function paddle(ctx, x, y, ang, len, wid, col, o = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(0, -wid * 0.5);
  ctx.bezierCurveTo(len * 0.3, -wid * 0.95, len * 0.75, -wid * 0.55, len, 0);
  ctx.bezierCurveTo(len * 0.75, wid * 0.35, len * 0.3, wid * 0.75, 0, wid * 0.5);
  ctx.closePath();
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); ctx.restore(); return; }
  ctx.fillStyle = lin(ctx, 0, -wid, 0, wid, [[0, lt(col, o.lit ?? 0.12)], [0.55, col], [1, dk(col, 0.3)]]);
  ctx.fill();
  ctx.strokeStyle = rgba(dk(col, 0.5), 0.4);
  ctx.lineWidth = 0.4;
  ctx.stroke();
  if (o.bones !== false) {
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) {
      ctx.moveTo(len * 0.12, i * wid * 0.22);
      ctx.quadraticCurveTo(len * 0.5, i * wid * 0.3 - wid * 0.08, len * 0.85, i * wid * 0.08);
    }
    ctx.strokeStyle = rgba(lt(col, 0.4), 0.18);
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Head details
// ---------------------------------------------------------------------------

function eye(ctx, x, y, r, iris = '#b39a58', o = {}) {
  if (SIL) return;
  const { ring = 0.45, pupil = 0.56, glow = null, slit = false, hslit = false, sclera = null, glintA = 0.9 } = o;
  if (glow) aura(ctx, x, y, r * 3.2, glow, 0.55);
  dot(ctx, x, y, r * 1.32, `rgba(10,14,18,${ring * 0.55})`);
  if (sclera) dot(ctx, x, y, r * 1.1, sclera);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = radg(ctx, x, y, r * 0.05, r, [[0, lt(iris, 0.45)], [0.55, iris], [1, dk(iris, 0.6)]], x - r * 0.25, y - r * 0.3);
  if (glow) glowOn(ctx, glow, r * 2);
  ctx.fill();
  glowOff(ctx);
  if (slit) ell(ctx, x + r * 0.05, y, r * 0.17, r * 0.82);
  else if (hslit) ell(ctx, x, y, r * 0.75, r * 0.2);
  else { ctx.beginPath(); ctx.arc(x + r * 0.07, y + r * 0.03, r * pupil, 0, TAU); }
  ctx.fillStyle = '#05070a';
  ctx.fill();
  dot(ctx, x + r * 0.32, y - r * 0.34, Math.max(0.25, r * 0.24), `rgba(255,255,255,${glintA})`);
  dot(ctx, x - r * 0.3, y + r * 0.36, Math.max(0.15, r * 0.1), `rgba(255,255,255,${glintA * 0.45})`);
}

// Operculum (gill cover) edge.
function gillLine(ctx, B, u, o = {}) {
  if (SIL) return;
  const { v0 = -0.72, v1 = 0.82, bulge = 0.045, col = '#000000', a = 0.3, w = 0.55, hi = '#ffffff', hiA = 0.16 } = o;
  const p0 = B.P(u, v0), m = B.P(u + bulge * 2, (v0 + v1) * 0.3), p1 = B.P(u - bulge * 0.3, v1);
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.quadraticCurveTo(m[0], m[1], p1[0], p1[1]);
  ctx.strokeStyle = rgba(col, a);
  ctx.lineWidth = w;
  ctx.stroke();
  ctx.save();
  ctx.translate(-0.45, 0);
  ctx.strokeStyle = rgba(hi, hiA);
  ctx.lineWidth = w * 0.8;
  ctx.stroke();
  ctx.restore();
}

function mouthLine(ctx, B, o = {}) {
  if (SIL) return;
  const { u0 = 0.004, v0 = 0.15, u1 = 0.07, v1 = 0.3, bend = 0.1, col = '#1a1410', a = 0.5, w = 0.55 } = o;
  const p0 = B.P(u0, v0), m = B.P((u0 + u1) / 2, (v0 + v1) / 2 + bend), p1 = B.P(u1, v1);
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.quadraticCurveTo(m[0], m[1], p1[0], p1[1]);
  ctx.strokeStyle = rgba(col, a);
  ctx.lineWidth = w;
  ctx.stroke();
}

// Row of teeth along a polyline: dir=1 points down (upper jaw), -1 up.
function teeth(ctx, pts, n, hgt, dir = 1, col = '#f2ede0', o = {}) {
  if (SIL) return;
  const f = spline(pts);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, p = f(t), q = f(Math.min(1, t + 0.5 / n)), q0 = f(Math.max(0, t - 0.5 / n));
    const hh = hgt * (o.taper ? (0.5 + 0.5 * sin(PI * t)) : 1) * (o.vary ? (0.7 + 0.3 * ((i * 7) % 3) / 2) : 1);
    const bw = Math.hypot(q[0] - q0[0], q[1] - q0[1]) * 0.42;
    ctx.moveTo(p[0] - bw, p[1]);
    ctx.lineTo(p[0] + (o.rake || 0), p[1] + hh * dir);
    ctx.lineTo(p[0] + bw, p[1]);
  }
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,30,0.35)';
  ctx.lineWidth = 0.2;
  ctx.stroke();
}

// Rim shading (inner edge darkening) + very soft same-hue edge.
function rimShade(ctx, B, col, k = 1) {
  B.outline(ctx);
  ctx.lineWidth = 6 * k;
  ctx.strokeStyle = rgba(col, 0.13);
  ctx.stroke();
  ctx.lineWidth = 2.2 * k;
  ctx.strokeStyle = rgba(col, 0.2);
  ctx.stroke();
}

// Fill + shade a body (clipped decorations via callbacks).
function bodyFill(ctx, B, ph, sp) {
  ctx.save();
  B.outline(ctx);
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); ctx.restore(); return; }
  if (sp.glow) glowOn(ctx, sp.glow[0], sp.glow[1]);
  ctx.fillStyle = ramp(sp.cols, 0);
  ctx.fill();
  glowOff(ctx);
  ctx.clip();
  shadeStrips(ctx, B, sp.cols);
  if (sp.pattern) sp.pattern(ctx, B, ph);
  if (sp.scales) scaleTex(ctx, B, sp.scales);
  if (sp.lateral) {
    const l = sp.lateral;
    bodyLine(ctx, B, l.u0 ?? 0.2, l.u1 ?? 0.97, l.v ?? -0.15, l.col ?? '#203038', l.a ?? 0.3, l.w ?? 0.45);
  }
  if (sp.post) sp.post(ctx, B, ph);
  rimShade(ctx, B, sp.rim || dk(sp.cols[1][1], 0.45), sp.rimK ?? 1);
  ctx.restore();
  B.outline(ctx);
  ctx.strokeStyle = rgba(sp.edge || dk(sp.cols[1][1], 0.35), 0.45);
  ctx.lineWidth = 0.45;
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Generic fish
// ---------------------------------------------------------------------------

function fish(sp) {
  return (ctx, ph) => drawFishSpec(ctx, ph, sp);
}

function drawFishSpec(ctx, ph, sp) {
  const B = makeBody(sp.body, ph);
  const fc = sp.fin || {};
  if (sp.under) sp.under(ctx, B, ph);
  for (const f of sp.far || []) fanFin(ctx, B, ph, { ...fc, ...f, col: dk(f.col || fc.col || '#888888', 0.25), off: (f.off || 0) + 0.8 });
  if (sp.caudal) caudal(ctx, B, ph, { ...fc, ...sp.caudal });
  for (const f of sp.fins || []) finAlong(ctx, B, ph, { ...fc, ...f });
  if (sp.mid) sp.mid(ctx, B, ph);
  bodyFill(ctx, B, ph, sp);
  if (!SIL) {
    if (sp.gill) gillLine(ctx, B, sp.gill.u ?? sp.gill, typeof sp.gill === 'object' ? sp.gill : {});
    if (sp.mouth) mouthLine(ctx, B, sp.mouth);
  }
  if (sp.head) sp.head(ctx, B, ph);
  if (sp.eye) {
    const e = sp.eye, p = B.P(e.u, e.v);
    eye(ctx, p[0], p[1], e.r, e.iris, e);
  }
  for (const f of sp.front || []) fanFin(ctx, B, ph, { ...fc, ...f });
  if (sp.over) sp.over(ctx, B, ph);
  return B;
}

// ---------------------------------------------------------------------------
// Species table
// ---------------------------------------------------------------------------

const S = {};

// 1 · Minnow ---------------------------------------------------------------
S.minnow = fish({
  body: { x1: 34, x0: -22, prof: [[0, 4, 3.4], [0.1, 6.6, 5.8], [0.3, 8.6, 7.8], [0.55, 7.2, 6.3], [0.85, 3.7, 3.2], [1, 3.1, 2.7]], amp: 2.2, k: 0.9, nose: 0.07 },
  cols: cs('#56623e', '#b5bda8', '#eef0e4', { sheen: '#dfe6d6' }),
  fin: { col: '#b4ae8e', a: 0.5, ray: '#6f6a50', tip: '#d8d2b8' },
  caudal: { type: 'fork', len: 14, up: 0.62 },
  fins: [
    { u0: 0.44, u1: 0.6, len: LEN.tri(7.5, 0.15), ang: [1.25, 0.55], n: 8 },
    { u0: 0.66, u1: 0.8, side: 1, len: LEN.tri(5, 0.15), ang: [1.1, 0.5], n: 7 },
  ],
  far: [{ u: 0.24, v: 0.45, len: 7 }],
  front: [{ u: 0.24, v: 0.5, len: 7.5, ang: 0.55 }, { u: 0.5, v: 0.85, len: 5.5, ang: 0.45, n: 5, w: 1, off: 1 }],
  scales: { s: 2.1, a: 0.14, col: '#2b3324' },
  pattern: (ctx, B) => {
    bodyLine(ctx, B, 0.12, 0.98, -0.08, '#3b4636', 0.55, 1.4);
    spots(ctx, B, 5, 26, 0.15, 0.95, -0.9, -0.4, 0.3, 0.6, '#2f3826', 0.35);
  },
  gill: { u: 0.2 },
  mouth: { v0: 0.05, u1: 0.06, v1: 0.18 },
  eye: { u: 0.1, v: -0.18, r: 2.3, iris: '#c8b06e' },
});

// 2 · Guppy ----------------------------------------------------------------
S.guppy = fish({
  body: { x1: 34, x0: -4, prof: [[0, 3, 2.8], [0.12, 5.2, 4.8], [0.4, 6.4, 6.2], [0.75, 4.8, 4.2], [1, 4, 3.4]], amp: 1.6, k: 0.8, nose: 0.08 },
  cols: cs('#6e735e', '#c4c4b0', '#ece6d4', { sheen: '#e4e8da' }),
  fin: { col: '#ff7a2c', a: 0.72, ray: '#a04010', rayA: 0.3 },
  caudal: {
    type: 'fan', len: 30, up: 0.72, n: 18, ub: 0.9, flow: 0.6, fore: 0.25, col: '#ff8a2a', tip: '#3a7cff', tipA: 0.7, a: 0.85,
    deco: (ctx, R) => {
      const r = rng(7);
      ctx.beginPath();
      for (let i = 0; i < 26; i++) {
        const k = r(), j = Math.floor(r() * (R.length - 1)), q = R[j];
        const x = lerp(q.bx, q.ex, 0.25 + 0.7 * k), y = lerp(q.by, q.ey, 0.25 + 0.7 * k), rr = 0.6 + r() * 1.1;
        ctx.moveTo(x + rr, y); ctx.arc(x, y, rr, 0, TAU);
      }
      ctx.fillStyle = 'rgba(20,20,40,0.55)';
      ctx.fill();
    },
  },
  fins: [
    { u0: 0.5, u1: 0.78, len: LEN.round(11, 0.5), ang: [1.0, 0.35], n: 9, col: '#ff9a3a', tip: '#4a8cff', rip: 0.18 },
    { u0: 0.6, u1: 0.78, side: 1, len: LEN.tri(5, 0.2), ang: [0.9, 0.4], n: 6, col: '#c9c0a0', a: 0.4 },
  ],
  front: [{ u: 0.22, v: 0.45, len: 6, col: '#d8d0b8', a: 0.35 }],
  scales: { s: 1.7, a: 0.12 },
  pattern: (ctx, B) => {
    ctx.fillStyle = 'rgba(255,120,40,0.75)';
    blob(ctx, B, 0.62, 0.1, 0.1, 0.45, 3); ctx.fill();
    ctx.fillStyle = 'rgba(70,140,255,0.55)';
    blob(ctx, B, 0.42, -0.2, 0.09, 0.35, 9); ctx.fill();
    ctx.fillStyle = 'rgba(20,20,30,0.8)';
    blob(ctx, B, 0.8, 0.0, 0.05, 0.3, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255,180,60,0.6)';
    blob(ctx, B, 0.88, 0.3, 0.07, 0.4, 12); ctx.fill();
  },
  gill: { u: 0.2 },
  eye: { u: 0.1, v: -0.2, r: 2.1, iris: '#d4c27a' },
});

// 3 · Goldfish -------------------------------------------------------------
S.goldfish = fish({
  body: { x1: 36, x0: -12, prof: [[0, 6, 5], [0.12, 10.5, 9.5], [0.36, 14.5, 13.5], [0.62, 11.5, 10.5], [0.86, 6, 5.5], [1, 5, 4.4]], amp: 1.8, k: 0.8, nose: 0.1 },
  cols: cs('#b8460c', '#ee8420', '#f9c86a', { sheen: '#ffb354' }),
  fin: { col: '#f08a2c', a: 0.62, tip: '#ffd9a0', ray: '#b04a10', rayA: 0.38 },
  caudal: { type: 'fork', len: 27, up: 0.85, n: 16, flow: 0.4, ub: 0.92, tipA: 0.35 },
  fins: [
    { u0: 0.3, u1: 0.72, len: LEN.round(11, 0.45), ang: [1.25, 0.55], n: 12, rip: 0.12 },
    { u0: 0.7, u1: 0.86, side: 1, len: LEN.tri(8, 0.2), ang: [0.9, 0.5], n: 7 },
  ],
  far: [{ u: 0.26, v: 0.5, len: 9 }],
  front: [{ u: 0.26, v: 0.55, len: 10, ang: 0.6 }, { u: 0.52, v: 0.9, len: 8, ang: 0.5, n: 6, w: 1, off: 2 }],
  scales: { s: 3.3, a: 0.2, col: '#7a2a04', hi: '#ffe0a0', hiA: 0.18, w: 0.4 },
  gill: { u: 0.22, col: '#6a2004' },
  mouth: { v0: 0.12, u1: 0.05, v1: 0.22, col: '#5a1a04' },
  eye: { u: 0.1, v: -0.25, r: 2.9, iris: '#c9a050' },
});

// 4 · Bluegill -------------------------------------------------------------
S.bluegill = fish({
  body: { x1: 36, x0: -20, prof: [[0, 5, 4.5], [0.1, 10, 9], [0.32, 16, 14.5], [0.58, 14, 12.5], [0.86, 6, 5], [1, 4.5, 4]], amp: 1.6, k: 0.8, nose: 0.08 },
  cols: [[-1, '#22382c'], [-0.75, '#3a5a46'], [-0.45, '#5a7a62'], [-0.28, '#8aa4a0'], [-0.05, '#7a947a'], [0.35, '#9aa078'], [0.6, '#e8a03a'], [0.85, '#f0b04a'], [1, '#b87a28']],
  fin: { col: '#6a7a6a', a: 0.55, ray: '#2a3a30', tip: '#9aa69a' },
  caudal: { type: 'emarg', len: 15, up: 0.7 },
  fins: [
    { u0: 0.3, u1: 0.6, len: LEN.tri(9, 0.3, 0.7), ang: [1.2, 0.8], n: 10, notch: 0.25, sharp: true },
    { u0: 0.6, u1: 0.84, len: LEN.round(10, 0.6), ang: [0.9, 0.4], n: 8 },
    { u0: 0.58, u1: 0.84, side: 1, len: LEN.round(8, 0.5), ang: [0.9, 0.4], n: 8 },
  ],
  far: [{ u: 0.27, v: 0.4, len: 12 }],
  front: [{ u: 0.27, v: 0.42, len: 13, ang: 0.45, spread: 0.45, lenF: (t) => 1 - 0.55 * t }, { u: 0.36, v: 0.92, len: 8, ang: 0.6, n: 5, w: 1, off: 1.5, col: '#4a5040' }],
  scales: { s: 2.4, a: 0.16 },
  pattern: (ctx, B) => {
    for (let i = 0; i < 7; i++) bar(ctx, B, 0.28 + i * 0.1, 0.045, '#1e3326', 0.22, { v0: -1.2, v1: 0.6, wob: 0.01, seed: i });
    // blue cheek streaks
    bodyLine(ctx, B, 0.03, 0.2, 0.25, '#4aa0d8', 0.6, 0.8);
    bodyLine(ctx, B, 0.05, 0.22, 0.45, '#4aa0d8', 0.45, 0.7);
  },
  head: (ctx, B) => {
    if (SIL) return;
    ctx.fillStyle = '#111820';
    blob(ctx, B, 0.235, -0.05, 0.035, 0.2, 21, 0.1);
    ctx.fill();
  },
  gill: { u: 0.2 },
  mouth: { v0: 0.0, u1: 0.06, v1: 0.15 },
  eye: { u: 0.1, v: -0.28, r: 2.6, iris: '#3a4a30' },
});

// 5 · Clownfish ------------------------------------------------------------
const clownBlack = '#141414';
S.clownfish = fish({
  body: { x1: 34, x0: -18, prof: [[0, 5, 4.5], [0.12, 9, 8.2], [0.38, 12, 11], [0.66, 10, 9], [0.9, 6, 5.2], [1, 5, 4.4]], amp: 1.6, k: 0.8, nose: 0.1 },
  cols: cs('#c4440a', '#f06a14', '#ff9a40', { sheen: '#ff8a34' }),
  fin: { col: '#f07020', a: 0.82, tip: '#f58a3a', ray: '#a03a08', rayA: 0.35, edgeA: 0.9 },
  caudal: { type: 'round', len: 13, up: 0.6, ub: 0.92, deco: (ctx, R) => edgeBand(ctx, R, clownBlack, 0.82) },
  fins: [
    { u0: 0.25, u1: 0.5, len: LEN.tri(7, 0.3, 0.6), ang: [1.2, 0.8], n: 8, notch: 0.3, sharp: true, deco: (ctx, R) => edgeBand(ctx, R, clownBlack, 0.8) },
    { u0: 0.5, u1: 0.82, len: LEN.round(8.5, 0.5), ang: [0.9, 0.4], n: 8, deco: (ctx, R) => edgeBand(ctx, R, clownBlack, 0.8) },
    { u0: 0.6, u1: 0.84, side: 1, len: LEN.round(7, 0.5), ang: [0.9, 0.4], n: 7, deco: (ctx, R) => edgeBand(ctx, R, clownBlack, 0.8) },
  ],
  front: [{ u: 0.27, v: 0.45, len: 9, ang: 0.5, col: '#f78030', deco: (ctx, R) => edgeBand(ctx, R, clownBlack, 0.8) },
    { u: 0.4, v: 0.92, len: 7, ang: 0.6, n: 5, w: 1, off: 1.5, deco: (ctx, R) => edgeBand(ctx, R, clownBlack, 0.7) }],
  scales: { s: 1.8, a: 0.1 },
  pattern: (ctx, B) => {
    const bands = [[0.2, 0.09, -0.02], [0.5, 0.11, 0.02], [0.86, 0.06, 0]];
    for (const [u, w, c] of bands) {
      bar(ctx, B, u, w + 0.035, clownBlack, 0.85, { curve: c });
      bar(ctx, B, u, w, '#fbfbf6', 1, { curve: c });
      bar(ctx, B, u + w * 0.15, w * 0.5, '#e8ebee', 0.6, { curve: c });
    }
  },
  mouth: { v0: 0.1, u1: 0.05, v1: 0.22 },
  eye: { u: 0.1, v: -0.25, r: 2.6, iris: '#d06a1a' },
});

function edgeBand(ctx, R, col, from) {
  ctx.beginPath();
  for (let i = 0; i < R.length; i++) {
    const r = R[i];
    const x = lerp(r.bx, r.ex, from), y = lerp(r.by, r.ey, from);
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  for (let i = R.length - 1; i >= 0; i--) {
    const r = R[i];
    ctx.lineTo(lerp(r.bx, r.ex, 1.4), lerp(r.by, r.ey, 1.4));
  }
  ctx.closePath();
  ctx.fillStyle = col;
  ctx.fill();
}

// 6 · Neon tetra -----------------------------------------------------------
S.neon_tetra = fish({
  body: { x1: 32, x0: -20, prof: [[0, 4, 3.6], [0.12, 7, 6.2], [0.36, 8.6, 8.2], [0.66, 6.6, 6], [0.9, 3.4, 3], [1, 3, 2.7]], amp: 2, k: 0.9, nose: 0.08 },
  cols: cs('#5a5a48', '#9ea6a6', '#e8e4dc', { sheen: '#c0c8c8' }),
  fin: { col: '#d8dcd8', a: 0.28, ray: '#8a9090', rayA: 0.3 },
  caudal: { type: 'fork', len: 13, up: 0.65 },
  fins: [
    { u0: 0.46, u1: 0.58, len: LEN.tri(7, 0.15), ang: [1.2, 0.6], n: 6 },
    { u0: 0.82, u1: 0.87, len: 2.5, ang: 0.6, n: 2, a: 0.4 },
    { u0: 0.58, u1: 0.84, side: 1, len: LEN.tri(5, 0.15), ang: [1.0, 0.5], n: 7 },
  ],
  front: [{ u: 0.24, v: 0.5, len: 6 }],
  scales: { s: 1.8, a: 0.1 },
  pattern: (ctx, B, ph) => {
    // red lower rear
    B.region(ctx, 0.45, 1.02, (u) => 0.1 - 0.15 * (u - 0.45), 1.2);
    ctx.fillStyle = lin(ctx, B.P(0.45, 0)[0], 0, B.P(1, 0)[0], 0, [[0, 'rgba(220,30,40,0)'], [0.25, 'rgba(225,32,42,0.9)'], [1, 'rgba(200,20,30,0.95)']]);
    ctx.fill();
    // electric stripe
    const sh = 0.5 + 0.5 * sin(TAU * ph);
    glowOn(ctx, '#30d8ff', 3);
    B.region(ctx, 0.12, 0.88, -0.48, (u) => -0.08 + 0.05 * u);
    const a = B.P(0.12, 0), b = B.P(0.88, 0);
    ctx.fillStyle = lin(ctx, a[0], 0, b[0], 0, [[0, 'rgba(50,220,255,0.95)'], [0.5 + 0.2 * sh, 'rgba(80,240,255,1)'], [1, 'rgba(40,110,255,0.8)']]);
    ctx.fill();
    glowOff(ctx);
  },
  gill: { u: 0.2, a: 0.2 },
  eye: { u: 0.1, v: -0.15, r: 2.6, iris: '#5ab0c8' },
});

// 7 · Betta ----------------------------------------------------------------
const bettaFin = { col: '#a8122c', tip: '#2846d8', a: 0.85, tipA: 0.7, ray: '#ff8aa0', rayA: 0.25, rayW: 0.25 };
S.betta = fish({
  body: { x1: 30, x0: -6, prof: [[0, 3.6, 3.4], [0.15, 6.6, 6.2], [0.45, 7.6, 7.6], [0.8, 6.6, 6.6], [1, 5.6, 5.6]], amp: 1.5, k: 0.7, nose: 0.08 },
  cols: cs('#5a0818', '#a51a32', '#c2405a', { sheen: '#d4485a' }),
  fin: bettaFin,
  caudal: { type: 'fan', len: 30, up: 1.15, n: 20, ub: 0.9, flow: 0.9, fore: 0.15, flex: 0.3 },
  fins: [
    { u0: 0.42, u1: 0.98, len: LEN.round(19, 0.5), ang: [1.1, 0.4], n: 14, rip: 0.3, wk: 1.2 },
    { u0: 0.32, u1: 0.98, side: 1, len: LEN.round(24, 0.4), ang: [0.85, 0.3], n: 16, rip: 0.3, wk: 1.2, off: 1 },
  ],
  front: [{ u: 0.25, v: 0.45, len: 7, col: '#e0a0b0', a: 0.35 }, { u: 0.3, v: 0.95, len: 13, ang: 0.9, spread: 0.2, n: 4, w: 1, ...bettaFin }],
  scales: { s: 2.2, a: 0.35, col: '#30a0ff', hi: '#8ad0ff', hiA: 0.25, w: 0.35 },
  post: (ctx, B, ph) => {
    ctx.globalCompositeOperation = 'lighter';
    B.region(ctx, 0.2, 0.95, -0.6, 0.2);
    ctx.fillStyle = `rgba(40,80,200,${0.18 + 0.08 * sin(TAU * ph)})`;
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  },
  gill: { u: 0.22, col: '#200008', a: 0.4 },
  mouth: { v0: -0.1, u1: 0.04, v1: 0.0 },
  eye: { u: 0.1, v: -0.18, r: 2.4, iris: '#4a2010' },
});

// 8 · Angelfish ------------------------------------------------------------
const angelBars = (ctx, R) => {
  // continue the body bars onto the fins
  ctx.fillStyle = 'rgba(25,25,28,0.65)';
  for (const t of [0.32, 0.72]) {
    const i = Math.round(t * (R.length - 1)), r = R[i];
    ctx.beginPath();
    ctx.moveTo(r.bx - 1.6, r.by); ctx.lineTo(r.ex - 1.6, r.ey); ctx.lineTo(r.ex + 1.6, r.ey); ctx.lineTo(r.bx + 1.6, r.by);
    ctx.fill();
  }
};
S.angelfish = fish({
  body: { x1: 26, x0: -10, prof: [[0, 4, 3.6], [0.14, 10, 9], [0.36, 14, 13], [0.66, 10, 9], [0.9, 4.2, 3.6], [1, 3.6, 3.2]], amp: 1.3, k: 0.7, nose: 0.08 },
  cols: cs('#6a6c66', '#c8cac2', '#ecebe2', { sheen: '#e2e6e0' }),
  fin: { col: '#b8bab2', a: 0.5, tip: '#e0e2da', ray: '#505250', rayA: 0.4 },
  caudal: { type: 'trunc', len: 14, up: 0.62, ub: 0.92, deco: (ctx, R) => {
    const t = R[0], b = R[R.length - 1];
    line(ctx, [[t.ex, t.ey], [t.ex - 6, t.ey - 3]], 'rgba(200,200,190,0.6)', 0.5);
    line(ctx, [[b.ex, b.ey], [b.ex - 6, b.ey + 3]], 'rgba(200,200,190,0.6)', 0.5);
  } },
  fins: [
    { u0: 0.28, u1: 0.86, len: LEN.tri(24, 0.32, 0.15, 0.3), ang: [1.45, 0.45], n: 14, rip: 0.06, deco: angelBars },
    { u0: 0.3, u1: 0.86, side: 1, len: LEN.tri(24, 0.32, 0.15, 0.3), ang: [1.4, 0.45], n: 14, rip: 0.06, off: 1, deco: angelBars },
  ],
  front: [{ u: 0.25, v: 0.35, len: 8, a: 0.35 }, { u: 0.25, v: 0.98, len: 26, ang: 1.25, spread: 0.08, n: 2, w: 1, base: 0.6, a: 0.55, col: '#d8d8d0', fore: 0.1, flut: 0.1 }],
  scales: { s: 1.8, a: 0.1 },
  pattern: (ctx, B) => {
    bar(ctx, B, 0.15, 0.05, '#151517', 0.75, { curve: 0.02 });
    bar(ctx, B, 0.43, 0.075, '#151517', 0.75, { curve: 0.03 });
    bar(ctx, B, 0.78, 0.055, '#151517', 0.65, { curve: 0.02 });
    spots(ctx, B, 3, 18, 0.2, 0.9, -0.8, 0.5, 0.3, 0.6, '#c8b070', 0.25);
  },
  gill: { u: 0.22 },
  mouth: { v0: -0.05, u1: 0.05, v1: 0.05 },
  eye: { u: 0.12, v: -0.2, r: 2.5, iris: '#c22a1a' },
});

// 9 · Koi ------------------------------------------------------------------
function koiSpec(o) {
  return {
    body: { x1: 40, x0: -22, prof: [[0, 5, 4.5], [0.1, 8.6, 7.8], [0.32, 11.8, 10.8], [0.62, 9.6, 8.4], [0.88, 5, 4.4], [1, 4.2, 3.8]], amp: 2, k: 0.85, nose: 0.08 },
    caudal: { type: 'fork', len: 20, up: 0.72, flow: 0.25, ub: 0.93 },
    fins: [
      { u0: 0.36, u1: 0.68, len: LEN.tri(9, 0.15, 0.5), ang: [1.2, 0.5], n: 11, rip: 0.12 },
      { u0: 0.72, u1: 0.84, side: 1, len: LEN.tri(6.5, 0.2), ang: [0.9, 0.45], n: 6 },
    ],
    far: [{ u: 0.26, v: 0.55, len: 10 }],
    front: [{ u: 0.26, v: 0.6, len: 11, ang: 0.65, spread: 0.7 }, { u: 0.52, v: 0.92, len: 8, ang: 0.55, n: 6, w: 1, off: 2 }],
    gill: { u: 0.21 },
    mouth: { v0: 0.12, u1: 0.04, v1: 0.22 },
    eye: { u: 0.1, v: -0.28, r: 2.3, iris: '#2a2420' },
    head: (ctx, B, ph) => barbels(ctx, B, ph, o.barbel || '#d8c8b0'),
    ...o,
  };
}
function barbels(ctx, B, ph, col) {
  const p = B.P(0.035, 0.45), f = B.fr(0.035);
  const sw = sin(TAU * ph + 1) * 0.15;
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  ctx.quadraticCurveTo(p[0] + f.tx * 1.5 + 0.5, p[1] + 3, p[0] + f.tx * 4, p[1] + 4.2 + sw * 4);
  ctx.moveTo(p[0] - 1, p[1] - 0.4);
  ctx.quadraticCurveTo(p[0] - 2, p[1] + 2, p[0] - 3.5, p[1] + 3.6 - sw * 3);
  ctx.strokeStyle = SIL ? '#000' : rgba(col, 0.9);
  ctx.lineWidth = 0.6;
  ctx.stroke();
}
S.koi = fish(koiSpec({
  cols: cs('#d2cabd', '#f0ebe2', '#f7f3ec', { sheen: '#ffffff' }),
  fin: { col: '#efe6da', a: 0.55, tip: '#fff8f0', ray: '#c8b8a8', rayA: 0.45 },
  scales: { s: 3.4, a: 0.2, col: '#806a5a', hi: '#ffffff', hiA: 0.3, w: 0.38 },
  pattern: (ctx, B) => {
    ctx.fillStyle = 'rgba(212,52,24,0.94)';
    blob(ctx, B, 0.08, -0.35, 0.07, 0.75, 11, 0.25); ctx.fill();
    blob(ctx, B, 0.38, -0.55, 0.13, 0.75, 5, 0.3); ctx.fill();
    blob(ctx, B, 0.7, -0.35, 0.12, 0.9, 8, 0.3); ctx.fill();
    blob(ctx, B, 0.55, 0.2, 0.06, 0.25, 17, 0.3); ctx.fill();
  },
}));

// 10 · Pufferfish ----------------------------------------------------------
S.pufferfish = fish({
  body: { x1: 28, x0: -14, prof: [[0, 6, 6], [0.1, 12, 12], [0.36, 17, 18], [0.62, 15, 15.5], [0.86, 7, 7], [1, 4.4, 4.4]], amp: 1.0, k: 0.6, nose: 0.12, scaleH: (ph) => 1 + 0.035 * sin(TAU * ph) },
  cols: cs('#6a5a2e', '#b4a05a', '#f4eedc', { sheen: '#d8c884', mid: 0.3 }),
  fin: { col: '#c8b880', a: 0.5, ray: '#6a5a30', rayA: 0.35 },
  caudal: { type: 'round', len: 11, up: 0.6, ub: 0.92, sweep: 0.3 },
  fins: [
    { u0: 0.72, u1: 0.84, len: LEN.round(7, 0.5), ang: [1.0, 0.6], n: 6, rip: 0.25, w: 2 },
    { u0: 0.74, u1: 0.86, side: 1, len: LEN.round(6, 0.5), ang: [1.0, 0.6], n: 6, rip: 0.25, w: 2, off: 1 },
  ],
  front: [{ u: 0.3, v: 0.05, len: 8, ang: 0.15, spread: 0.7, w: 3, flut: 0.45, fore: 0.4 }],
  pattern: (ctx, B) => {
    spots(ctx, B, 31, 60, 0.08, 0.95, -1, 0.1, 0.4, 1.1, '#3a2c14', 0.55);
    bodyLine(ctx, B, 0.25, 0.9, 0.22, '#4a3a1a', 0.35, 1.6);
  },
  post: (ctx, B) => {
    // small spines
    const r = rng(41);
    ctx.beginPath();
    for (let i = 0; i < 70; i++) {
      const u = 0.08 + r() * 0.8, v = -1 + r() * 2;
      const p = B.P(u, v), f = B.fr(u);
      const vx = f.nx * (v < 0 ? -1 : 1) * 0.6 - f.tx * 0.8, vy = f.ny * (v < 0 ? -1 : 1) * 0.6 - f.ty * 0.8;
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(p[0] - vx * 1.4, p[1] - vy * 1.4);
    }
    ctx.strokeStyle = 'rgba(60,45,20,0.45)';
    ctx.lineWidth = 0.35;
    ctx.stroke();
  },
  over: (ctx, B) => {
    if (SIL) return;
    // spines poking past the outline
    ctx.beginPath();
    for (let i = 0; i < 26; i++) {
      const t = i / 25, u = 0.1 + 0.7 * t, v = i % 2 ? -1 : 1;
      const p = B.P(u, v * 0.97), f = B.fr(u), s = v < 0 ? -1 : 1;
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(p[0] + f.nx * s * 1.6 + f.tx * 0.8, p[1] + f.ny * s * 1.6 + f.ty * 0.8);
    }
    ctx.strokeStyle = 'rgba(90,75,40,0.75)';
    ctx.lineWidth = 0.4;
    ctx.stroke();
  },
  head: (ctx, B) => {
    if (SIL) return;
    const a = B.P(0.0, 0.05), b = B.P(0.03, 0.15);
    ctx.beginPath(); ctx.moveTo(a[0] + 0.5, a[1]); ctx.lineTo(b[0], b[1]);
    ctx.strokeStyle = 'rgba(60,40,20,0.6)'; ctx.lineWidth = 0.6; ctx.stroke();
  },
  gill: { u: 0.26, v0: -0.25, v1: 0.25, a: 0.2 },
  eye: { u: 0.13, v: -0.35, r: 3.3, iris: '#5f9a3a' },
});

// 11 · Rainbow trout -------------------------------------------------------
S.rainbow_trout = fish({
  body: { x1: 40, x0: -24, prof: [[0, 4.5, 4], [0.1, 8, 7], [0.32, 11, 10], [0.6, 9, 8], [0.88, 4.6, 4], [1, 4, 3.6]], amp: 2, k: 0.85, nose: 0.07 },
  cols: [[-1, '#2e3820'], [-0.75, '#4c5a34'], [-0.45, '#7c8a5e'], [-0.25, '#aab090'], [-0.05, '#d88690'], [0.2, '#e09aa2'], [0.45, '#e2e0dc'], [0.8, '#f4f2ee'], [1, '#c0bcb4']],
  fin: { col: '#9a9478', a: 0.55, ray: '#4a4630', tip: '#c0b89a' },
  caudal: { type: 'emarg', len: 17, up: 0.65, deco: (ctx, R) => finSpots(ctx, R, 19, 22, '#2a2a20') },
  fins: [
    { u0: 0.4, u1: 0.56, len: LEN.tri(8, 0.15), ang: [1.2, 0.55], n: 9, deco: (ctx, R) => finSpots(ctx, R, 23, 10, '#2a2a20') },
    { u0: 0.78, u1: 0.83, len: 3, ang: 0.6, n: 3, a: 0.7, col: '#6a6a50' },
    { u0: 0.68, u1: 0.8, side: 1, len: LEN.tri(6, 0.15), ang: [1.0, 0.45], n: 7 },
  ],
  far: [{ u: 0.22, v: 0.6, len: 8 }],
  front: [{ u: 0.22, v: 0.65, len: 9, ang: 0.6, col: '#c8a890' }, { u: 0.52, v: 0.92, len: 7, ang: 0.5, n: 5, w: 1, off: 2, col: '#c8a890' }],
  scales: { s: 1.5, a: 0.1 },
  pattern: (ctx, B) => spots(ctx, B, 13, 80, 0.1, 1, -1, 0.15, 0.3, 0.75, '#1f2416', 0.75),
  lateral: { v: 0.0, a: 0.25 },
  gill: { u: 0.21 },
  mouth: { v0: 0.15, u1: 0.1, v1: 0.3 },
  eye: { u: 0.08, v: -0.25, r: 2.3, iris: '#c0a060' },
});
function finSpots(ctx, R, seed, n, col) {
  const r = rng(seed);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const q = R[Math.floor(r() * R.length)], k = 0.15 + r() * 0.8;
    const x = lerp(q.bx, q.ex, k), y = lerp(q.by, q.ey, k), rr = 0.3 + r() * 0.45;
    ctx.moveTo(x + rr, y); ctx.arc(x, y, rr, 0, TAU);
  }
  ctx.fillStyle = rgba(col, 0.7);
  ctx.fill();
}

// 12 · Catfish -------------------------------------------------------------
S.catfish = fish({
  body: { x1: 40, x0: -24, prof: [[0, 3.6, 4], [0.08, 6.4, 6.6], [0.25, 9.6, 9], [0.55, 9, 7.8], [0.85, 5, 4], [1, 4, 3.4]], amp: 2.2, k: 0.85, nose: 0.1 },
  cols: cs('#36414a', '#7a8790', '#e0e2dc', { sheen: '#9aa8b0', mid: 0.3 }),
  fin: { col: '#5a6670', a: 0.6, ray: '#2a3038', tip: '#8a96a0' },
  caudal: { type: 'fork', len: 16, up: 0.68 },
  fins: [
    { u0: 0.28, u1: 0.4, len: LEN.tri(10, 0.1), ang: [1.15, 0.5], n: 7 },
    { u0: 0.74, u1: 0.84, len: 3.2, ang: 0.5, n: 3, a: 0.75 },
    { u0: 0.56, u1: 0.88, side: 1, len: LEN.round(6, 0.6), ang: [0.85, 0.45], n: 11 },
  ],
  far: [{ u: 0.2, v: 0.65, len: 8 }],
  front: [{ u: 0.2, v: 0.7, len: 10, ang: 0.6 }, { u: 0.48, v: 0.92, len: 7, ang: 0.5, n: 5, w: 1, off: 2 }],
  pattern: (ctx, B) => spots(ctx, B, 3, 28, 0.15, 0.9, -0.8, 0.2, 0.3, 0.6, '#1c2228', 0.5),
  lateral: { v: 0.05, a: 0.35, col: '#c8d0d4' },
  gill: { u: 0.2 },
  mouth: { u0: 0.0, v0: 0.3, u1: 0.06, v1: 0.45, w: 0.7 },
  head: (ctx, B, ph) => {
    const sw = (o) => sin(TAU * ph + o);
    const whisk = (u, v, len, a0, curl, o, wdt) => {
      const p = B.P(u, v);
      const P = chain(p[0], p[1], len, 10, (t) => a0 + curl * t + 0.25 * t * sw(o - t * 3));
      ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]);
      for (let i = 1; i < P.length; i++) ctx.lineTo(P[i][0], P[i][1]);
      ctx.strokeStyle = SIL ? '#000' : 'rgba(40,46,52,0.9)'; ctx.lineWidth = wdt; ctx.stroke();
    };
    whisk(0.03, -0.1, 22, -0.2, 2.9, 0, 0.7);
    whisk(0.02, 0.5, 10, 1.2, 1.4, 1, 0.5);
    whisk(0.045, 0.75, 8, 1.6, 0.8, 2, 0.45);
    whisk(0.01, 0.3, 7, 0.7, 1.6, 3, 0.4);
  },
  eye: { u: 0.075, v: -0.3, r: 1.7, iris: '#a09060' },
});

// 13 · Largemouth bass -----------------------------------------------------
S.bass = fish({
  body: { x1: 40, x0: -24, prof: [[0, 6, 5.5], [0.1, 10, 9], [0.32, 13, 11], [0.6, 11, 9], [0.88, 5, 4.5], [1, 4.4, 4]], amp: 2, k: 0.85, nose: 0.06 },
  cols: [[-1, '#24321a'], [-0.75, '#3c5226'], [-0.45, '#62783e'], [-0.25, '#8ea25e'], [0, '#9aa866'], [0.35, '#c8cc98'], [0.7, '#eceed8'], [1, '#b8b8a0']],
  fin: { col: '#6a7848', a: 0.55, ray: '#2c3820', tip: '#9aa478' },
  caudal: { type: 'emarg', len: 16, up: 0.68 },
  fins: [
    { u0: 0.28, u1: 0.52, len: LEN.tri(9, 0.3, 0.45), ang: [1.2, 0.8], n: 9, notch: 0.3 },
    { u0: 0.54, u1: 0.78, len: LEN.round(9.5, 0.6), ang: [0.95, 0.45], n: 9 },
    { u0: 0.62, u1: 0.8, side: 1, len: LEN.round(7, 0.5), ang: [0.9, 0.45], n: 7 },
  ],
  far: [{ u: 0.24, v: 0.55, len: 9 }],
  front: [{ u: 0.24, v: 0.6, len: 10, ang: 0.55 }, { u: 0.36, v: 0.92, len: 7, ang: 0.6, n: 5, w: 1, off: 2 }],
  scales: { s: 2.3, a: 0.16 },
  pattern: (ctx, B) => {
    ctx.fillStyle = 'rgba(28,40,18,0.7)';
    for (let i = 0; i < 9; i++) { blob(ctx, B, 0.2 + i * 0.09, -0.05 + 0.05 * sin(i * 2), 0.05, 0.22, 30 + i, 0.4, 10); ctx.fill(); }
  },
  head: (ctx, B) => {
    if (SIL) return;
    // large jaw extending past the eye
    const a = B.P(0.0, 0.12), m = B.P(0.08, 0.15), b = B.P(0.15, 0.38);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(m[0], m[1], b[0], b[1]);
    ctx.strokeStyle = 'rgba(30,30,20,0.6)'; ctx.lineWidth = 0.7; ctx.stroke();
    const c = B.P(0.13, 0.15), d = B.P(0.155, 0.45);
    ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]);
    ctx.strokeStyle = 'rgba(30,30,20,0.35)'; ctx.lineWidth = 0.5; ctx.stroke();
  },
  gill: { u: 0.22 },
  eye: { u: 0.1, v: -0.32, r: 2.4, iris: '#c09040' },
});

// 14 · Sockeye salmon (spawning, hooked jaw) -------------------------------
S.salmon = fish({
  body: { x1: 40, x0: -24, prof: [[0, 4, 3.4], [0.1, 8, 6.5], [0.3, 13.5, 9.5], [0.55, 11, 8.5], [0.88, 4.8, 4.2], [1, 4.2, 3.7]], amp: 2, k: 0.85, nose: 0.05 },
  cols: [[-1, '#6a1410'], [-0.75, '#a8201a'], [-0.4, '#c8321f'], [-0.25, '#e04a32'], [0.1, '#d23422'], [0.55, '#c86048'], [0.85, '#d8b8a8'], [1, '#a08070']],
  fin: { col: '#3e5a34', a: 0.7, ray: '#1c2a18', tip: '#6a8458' },
  caudal: { type: 'emarg', len: 17, up: 0.66 },
  fins: [
    { u0: 0.42, u1: 0.56, len: LEN.tri(8, 0.15), ang: [1.15, 0.55], n: 8, col: '#8a2a1a' },
    { u0: 0.78, u1: 0.83, len: 3, ang: 0.6, n: 3, col: '#8a2a1a' },
    { u0: 0.68, u1: 0.8, side: 1, len: LEN.tri(6, 0.15), ang: [1.0, 0.45], n: 7 },
  ],
  front: [{ u: 0.22, v: 0.65, len: 9, ang: 0.6, col: '#5a6a40' }, { u: 0.52, v: 0.92, len: 7, ang: 0.5, n: 5, w: 1, off: 2 }],
  scales: { s: 1.6, a: 0.12 },
  pattern: (ctx, B) => {
    // olive-green head
    B.region(ctx, -0.05, 0.26, -1.3, 1.3);
    const a = B.P(0.0, 0), b = B.P(0.27, 0);
    ctx.fillStyle = lin(ctx, a[0], 0, b[0], 0, [[0, 'rgba(62,92,52,1)'], [0.75, 'rgba(70,100,58,1)'], [1, 'rgba(70,100,58,0)']]);
    ctx.fill();
    B.region(ctx, -0.05, 0.26, 0.4, 1.3);
    ctx.fillStyle = 'rgba(200,190,170,0.35)';
    ctx.fill();
  },
  head: (ctx, B, ph) => {
    if (SIL) return;
    // kype: upper jaw hooks down over the lower
    const f = B.fr(0.0), p = B.P(0.0, 0);
    const hx = p[0], hy = p[1];
    ctx.beginPath();
    ctx.moveTo(hx - 3, hy - 2.6);
    ctx.quadraticCurveTo(hx + 3.2, hy - 2.4, hx + 2.6, hy + 2.4);
    ctx.quadraticCurveTo(hx + 1.2, hy + 0.6, hx - 2.4, hy + 0.6);
    ctx.closePath();
    ctx.fillStyle = '#3e5a34';
    ctx.fill();
    const m = B.P(0.01, 0.35), e = B.P(0.13, 0.25);
    ctx.beginPath(); ctx.moveTo(m[0], m[1]); ctx.quadraticCurveTo(B.P(0.07, 0.5)[0], B.P(0.07, 0.5)[1], e[0], e[1]);
    ctx.strokeStyle = 'rgba(20,24,16,0.6)'; ctx.lineWidth = 0.6; ctx.stroke();
    teeth(ctx, [[hx - 1, hy + 0.7], [hx + 1.6, hy + 1.2]], 3, 0.9, 1);
    void f; void ph;
  },
  gill: { u: 0.22, col: '#101810' },
  eye: { u: 0.1, v: -0.25, r: 2.1, iris: '#c8b050' },
});

// 15 · Lionfish ------------------------------------------------------------
const lionStripes = (ctx, R) => {
  ctx.beginPath();
  for (const r of R) for (let k = 0.15; k < 1; k += 0.2) {
    const x = lerp(r.bx, r.ex, k), y = lerp(r.by, r.ey, k);
    ctx.moveTo(x + 0.8, y); ctx.arc(x, y, 0.8, 0, TAU);
  }
  ctx.fillStyle = 'rgba(120,30,20,0.55)';
  ctx.fill();
};
S.lionfish = fish({
  body: { x1: 30, x0: -12, prof: [[0, 5, 4.6], [0.1, 9, 8], [0.34, 11, 10], [0.66, 8, 7], [0.9, 4.4, 4], [1, 4, 3.5]], amp: 1.2, k: 0.7, nose: 0.08 },
  cols: cs('#7a2a1a', '#c86a4a', '#f2dcc8', { sheen: '#e09a7a' }),
  fin: { col: '#f2e2d2', a: 0.35, ray: '#8a2a1a', rayA: 0.85, rayW: 0.55, tip: '#ffffff', tipA: 0.1, edgeA: 0 },
  caudal: { type: 'round', len: 13, up: 0.65, ub: 0.92, deco: lionStripes, a: 0.45 },
  fins: [
    { u0: 0.12, u1: 0.62, len: LEN.tri(22, 0.25, 0.4, 0.6), ang: [1.4, 0.75], n: 12, notch: 0.75, rip: 0.1, rayW: 0.75, deco: lionStripes },
    { u0: 0.62, u1: 0.86, len: LEN.round(9, 0.6), ang: [0.9, 0.4], n: 8, deco: lionStripes, a: 0.45 },
    { u0: 0.62, u1: 0.84, side: 1, len: LEN.round(8, 0.5), ang: [0.9, 0.4], n: 7, deco: lionStripes, a: 0.45 },
  ],
  far: [{ u: 0.28, v: 0.3, len: 22, ang: 0.4, spread: 1.4, n: 12, flut: 0.12, w: 1, lenF: (t) => 0.75 + 0.25 * sin(PI * t), col: '#e8c0a8', notch: 0.4 }],
  front: [{ u: 0.3, v: 0.4, len: 24, ang: 0.75, spread: 1.5, n: 13, flut: 0.12, w: 1, off: 0.4, lenF: (t) => 0.75 + 0.25 * sin(PI * t), notch: 0.55, a: 0.45, deco: lionStripes }],
  pattern: (ctx, B) => {
    for (let i = 0; i < 13; i++) bar(ctx, B, 0.06 + i * 0.075, 0.03, '#5a160e', 0.75, { curve: -0.02, wob: 0.008, seed: i });
    for (let i = 0; i < 12; i++) bar(ctx, B, 0.1 + i * 0.075, 0.012, '#fff4e8', 0.55, { curve: -0.02 });
  },
  head: (ctx, B, ph) => {
    if (SIL) return;
    // fleshy tentacle above the eye
    const p = B.P(0.11, -0.7), s = sin(TAU * ph) * 0.4;
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(p[0] + 1, p[1] - 3, p[0] - 0.5 + s, p[1] - 5);
    ctx.strokeStyle = 'rgba(160,60,40,0.85)'; ctx.lineWidth = 0.8; ctx.stroke();
  },
  gill: { u: 0.22 },
  mouth: { v0: 0.15, u1: 0.06, v1: 0.3 },
  eye: { u: 0.12, v: -0.35, r: 2.4, iris: '#8a2a1a' },
});

// 16 · Discus --------------------------------------------------------------
S.discus = fish({
  body: { x1: 26, x0: -14, prof: [[0, 5, 5], [0.1, 12, 12], [0.36, 19, 19], [0.64, 16.5, 16.5], [0.9, 6, 6], [1, 4.2, 4.2]], amp: 1.0, k: 0.65, nose: 0.1 },
  cols: cs('#6a2a14', '#c0582a', '#e0924a', { sheen: '#e07a40' }),
  fin: { col: '#a84a24', a: 0.65, ray: '#3a1a0a', rayA: 0.3, tip: '#30b8c0' },
  caudal: { type: 'round', len: 10, up: 0.6, ub: 0.92 },
  fins: [
    { u0: 0.2, u1: 0.95, len: LEN.round(6, 0.4), ang: [1.4, 0.3], n: 16, rip: 0.08 },
    { u0: 0.3, u1: 0.95, side: 1, len: LEN.round(6, 0.4), ang: [1.4, 0.3], n: 14, rip: 0.08, off: 1 },
  ],
  front: [{ u: 0.3, v: 0.3, len: 8, a: 0.3, col: '#e8b090' }],
  pattern: (ctx, B) => {
    for (let i = 0; i < 11; i++) {
      const v0 = -0.95 + i * 0.19;
      bodyLine(ctx, B, 0.05, 0.98, (u) => v0 + 0.06 * sin(u * 22 + i * 1.7), '#3cc8cc', 0.75, 0.95, 30);
    }
    for (let i = 0; i < 8; i++) bar(ctx, B, 0.14 + i * 0.11, 0.03, '#3a1408', 0.25);
  },
  gill: { u: 0.2, v0: -0.4, v1: 0.45 },
  mouth: { v0: 0.05, u1: 0.04, v1: 0.12 },
  eye: { u: 0.1, v: -0.12, r: 2.4, iris: '#d23a22' },
});

// 17 · Piranha -------------------------------------------------------------
S.piranha = fish({
  body: { x1: 34, x0: -20, prof: [[0, 7, 7.5], [0.1, 12, 12], [0.34, 15, 15], [0.62, 11, 10], [0.88, 5, 4.5], [1, 4.4, 4]], amp: 1.6, k: 0.8, nose: 0.1 },
  cols: [[-1, '#2c343c'], [-0.75, '#4c5862'], [-0.45, '#7a8890'], [-0.25, '#aab6bc'], [0, '#98a4aa'], [0.3, '#c87060'], [0.55, '#d8402c'], [0.85, '#c0301e'], [1, '#801c10']],
  fin: { col: '#606a70', a: 0.6, ray: '#2a3034', tip: '#8a949a' },
  caudal: { type: 'fork', len: 15, up: 0.68, deco: (ctx, R) => edgeBand(ctx, R, 'rgba(20,20,22,0.8)', 0.8) },
  fins: [
    { u0: 0.42, u1: 0.62, len: LEN.tri(8, 0.15), ang: [1.15, 0.6], n: 9 },
    { u0: 0.76, u1: 0.82, len: 3.4, ang: 0.6, n: 3, a: 0.8 },
    { u0: 0.58, u1: 0.84, side: 1, len: LEN.round(7, 0.5), ang: [0.9, 0.45], n: 9, col: '#a03020' },
  ],
  front: [{ u: 0.26, v: 0.55, len: 8, ang: 0.6, col: '#c04030' }, { u: 0.42, v: 0.95, len: 6, ang: 0.6, n: 5, w: 1, off: 2, col: '#c04030' }],
  scales: { s: 1.6, a: 0.12 },
  pattern: (ctx, B) => spots(ctx, B, 7, 60, 0.15, 0.9, -0.8, 0.3, 0.25, 0.5, '#e8f0f4', 0.45),
  head: (ctx, B) => {
    if (SIL) return;
    // jutting lower jaw with teeth
    const a = B.P(0.0, 0.35), b = B.P(0.1, 0.5);
    const p0 = [a[0] + 1.2, a[1] - 0.6];
    teeth(ctx, [p0, [lerp(p0[0], b[0], 0.5), lerp(p0[1], b[1], 0.5) - 0.2], b], 5, -1.6, -1, '#f6f2e8');
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.quadraticCurveTo(B.P(0.05, 0.3)[0], B.P(0.05, 0.3)[1], b[0], b[1]);
    ctx.strokeStyle = 'rgba(30,20,20,0.6)'; ctx.lineWidth = 0.55; ctx.stroke();
  },
  gill: { u: 0.22 },
  eye: { u: 0.11, v: -0.25, r: 2.5, iris: '#d23020' },
});

// 18 · Arowana -------------------------------------------------------------
S.arowana = fish({
  body: { x1: 44, x0: -20, prof: [[0, 3, 4.5], [0.1, 7, 8], [0.35, 10, 11], [0.66, 10, 10.5], [0.9, 7, 7], [1, 5.6, 5.6]], amp: 2.2, k: 0.85, nose: 0.05 },
  cols: [[-1, '#3a4450'], [-0.75, '#56646e'], [-0.45, '#8a9aa4'], [-0.25, '#c8d2d8'], [0, '#d8c8cc'], [0.4, '#e8d8d4'], [0.75, '#f2eeea'], [1, '#b8b0aa']],
  fin: { col: '#8a8270', a: 0.65, ray: '#3a3428', tip: '#b8aa90' },
  caudal: { type: 'round', len: 14, up: 0.75, ub: 0.9 },
  fins: [
    { u0: 0.64, u1: 0.96, len: LEN.round(8, 0.5), ang: [0.9, 0.3], n: 12, rip: 0.12 },
    { u0: 0.56, u1: 0.96, side: 1, len: LEN.round(10, 0.5), ang: [0.85, 0.3], n: 14, rip: 0.12, off: 1 },
  ],
  front: [{ u: 0.2, v: 0.8, len: 13, ang: 0.4, spread: 0.3, lenF: (t) => 1 - 0.4 * t }, { u: 0.46, v: 0.95, len: 6, ang: 0.6, n: 5, w: 1, off: 2 }],
  scales: { s: 4.4, a: 0.32, col: '#5a4a5a', hi: '#ffffff', hiA: 0.38, w: 0.45, u0: 0.2 },
  post: (ctx, B, ph) => {
    // iridescent pink glint along the scale rows
    ctx.globalCompositeOperation = 'lighter';
    B.region(ctx, 0.2, 0.95, -0.3, 0.4);
    const a = B.P(0.2, 0), b = B.P(0.95, 0), s = 0.5 + 0.5 * sin(TAU * ph);
    ctx.fillStyle = lin(ctx, a[0], 0, b[0], 0, [[0, 'rgba(255,120,160,0)'], [0.3 + 0.4 * s, 'rgba(255,140,170,0.25)'], [1, 'rgba(255,120,160,0)']]);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  },
  head: (ctx, B, ph) => {
    // steep upturned mouth + chin barbels
    const a = B.P(0.0, -0.3), b = B.P(0.12, 0.6);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(B.P(0.04, 0.3)[0], B.P(0.04, 0.3)[1], b[0], b[1]);
    ctx.strokeStyle = SIL ? 'rgba(0,0,0,0)' : 'rgba(30,30,30,0.55)'; ctx.lineWidth = 0.6; ctx.stroke();
    const c = B.P(0.01, 0.2), s = sin(TAU * ph) * 0.8;
    ctx.beginPath();
    ctx.moveTo(c[0], c[1]); ctx.quadraticCurveTo(c[0] + 3, c[1] - 0.5, c[0] + 5.5, c[1] - 2 + s);
    ctx.moveTo(c[0] - 0.4, c[1] + 0.4); ctx.quadraticCurveTo(c[0] + 2.6, c[1] + 0.4, c[0] + 5, c[1] - 0.6 - s * 0.6);
    ctx.strokeStyle = SIL ? '#000' : 'rgba(120,110,90,0.9)'; ctx.lineWidth = 0.55; ctx.stroke();
  },
  gill: { u: 0.2, v0: -0.8, v1: 0.9 },
  eye: { u: 0.085, v: -0.35, r: 2.3, iris: '#c8a040' },
});

// 19 · Seahorse ------------------------------------------------------------
S.seahorse = (ctx, ph) => {
  const bob = 1.2 * sin(TAU * ph);
  const curl = 0.8 * sin(TAU * ph + 1);
  const ctrl = [[2, -21], [-3, -12], [-3, 0], [1, 11], [1.5, 20], [6, 28.5 + curl * 0.3], [13, 27], [13.5 + curl * 0.4, 21], [9.5, 20.5]];
  const spl = spline(ctrl);
  const B = makeBody({
    cl: (u) => { const p = spl(u); return [p[0], p[1] + bob]; }, L: 75, amp: 0.6, k: 0.6, head: 0.2, nose: 0.02, n: 46,
    prof: [[0, 4.2, 4.6], [0.1, 5.2, 7.6], [0.25, 5.4, 8.6], [0.4, 4.6, 6.4], [0.55, 3.2, 3.4], [0.75, 2.2, 2.2], [0.9, 1.5, 1.5], [1, 0.7, 0.7]],
  }, ph);
  const cols = [[-1, '#7a4a10'], [-0.6, '#b8761c'], [-0.2, '#e0a238'], [0.3, '#eebc58'], [0.8, '#f4d488'], [1, '#c09040']];
  // dorsal fin (back = v<0 side = left)
  finAlong(ctx, B, ph, { u0: 0.3, u1: 0.44, side: -1, len: LEN.round(6, 0.5), ang: [1.4, 1.2], n: 9, rip: 0.5, wk: 1.5, w: 3, col: '#f4e2b0', a: 0.45, ray: '#a07030', rayA: 0.5 });
  bodyFill(ctx, B, ph, {
    cols,
    pattern: (c) => {
      // bony rings
      c.beginPath();
      for (let u = 0.06; u < 0.97; u += 0.035) {
        const a = B.P(u, -1.1), b = B.P(u + 0.008, 0), d = B.P(u, 1.1);
        c.moveTo(a[0], a[1]); c.quadraticCurveTo(b[0], b[1], d[0], d[1]);
      }
      c.strokeStyle = 'rgba(90,50,10,0.32)'; c.lineWidth = 0.45; c.stroke();
      spots(c, B, 4, 50, 0.05, 0.95, -1, 1, 0.2, 0.45, '#fff4d8', 0.55);
    },
  });
  // head + snout
  const hy = -24 + bob;
  const H = makeBody({ x1: 21, x0: -1, y: hy, amp: 0, prof: [[0, 1.5, 1.6], [0.08, 1.6, 1.8], [0.45, 1.8, 2.0], [0.62, 3.8, 3.2], [0.82, 6, 4.8], [1, 5.6, 4.6]], nose: 0.03, arch: (u) => (1 - u) * 2.2, n: 26 }, ph);
  bodyFill(ctx, H, ph, {
    cols,
    pattern: (c) => spots(c, H, 9, 14, 0.4, 1, -1, 1, 0.2, 0.4, '#fff4d8', 0.6),
  });
  if (!SIL) {
    // coronet
    const p = H.P(0.85, -1);
    ctx.beginPath();
    ctx.moveTo(p[0] - 2, p[1] + 0.5); ctx.lineTo(p[0] - 1.4, p[1] - 2.6); ctx.lineTo(p[0] - 0.4, p[1] - 0.8); ctx.lineTo(p[0] + 0.4, p[1] - 2.2); ctx.lineTo(p[0] + 1.4, p[1] + 0.6);
    ctx.fillStyle = '#c88a2a'; ctx.fill();
  } else {
    const p = H.P(0.85, -1);
    ctx.beginPath(); ctx.moveTo(p[0] - 2, p[1] + 0.5); ctx.lineTo(p[0] - 1.4, p[1] - 2.6); ctx.lineTo(p[0] + 1.4, p[1] + 0.6); ctx.fillStyle = '#000'; ctx.fill();
  }
  // pectoral fin behind head
  fanFin(ctx, H, ph, { u: 0.95, v: 0.3, len: 4.5, ang: -0.6, spread: 0.8, n: 6, w: 3, flut: 0.4, col: '#f4e2b0', a: 0.45, ray: '#a07030' });
  const e = H.P(0.72, -0.25);
  eye(ctx, e[0], e[1], 1.6, '#8a6a20');
};

// 20 · Jellyfish -----------------------------------------------------------
S.jellyfish = (ctx, ph) => {
  const w = TAU * ph;
  const pulse = sin(w);                  // +1 contracted
  const rx = 19 - 2.6 * pulse, ry = 13 + 1.8 * pulse;
  const cy = -18 - 1.5 * pulse;
  const base = cy + ry * 0.35;
  // tentacles
  const tent = (x0, len, off, wdt, col) => {
    const P = chain(x0, base, len, 14, (t) => PI / 2 + 0.25 * sin(w - t * 5 + off) * t + (x0 / 30) * 0.4 * t);
    ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]);
    for (const p of P) ctx.lineTo(p[0], p[1]);
    ctx.strokeStyle = SIL ? '#000' : col; ctx.lineWidth = wdt; ctx.stroke();
  };
  for (let i = 0; i < 14; i++) {
    const t = i / 13, x = (t - 0.5) * rx * 1.8;
    tent(x, 40 + 10 * sin(i * 1.7) - Math.abs(x) * 0.5, i * 0.9, 0.45, 'rgba(255,190,220,0.55)');
  }
  // oral arms: frilly ribbons
  for (let i = 0; i < 4; i++) {
    const x0 = (i - 1.5) * 4;
    const P = chain(x0, base - 2, 34 - Math.abs(i - 1.5) * 4, 16, (t) => PI / 2 + (i - 1.5) * 0.12 + 0.35 * sin(w - t * 4 + i) * t);
    ctx.save();
    if (!SIL) glowOn(ctx, '#ff7ab8', 2);
    ribbon(ctx, P, (t) => 2.2 * (1 - t * 0.7) * (0.85 + 0.25 * sin(t * 30 + i)));
    ctx.fillStyle = SIL ? '#000' : 'rgba(240,120,190,0.42)';
    ctx.fill();
    glowOff(ctx);
    if (!SIL) { ctx.strokeStyle = 'rgba(255,200,230,0.5)'; ctx.lineWidth = 0.35; ctx.stroke(); }
    ctx.restore();
  }
  // bell
  const bell = () => {
    const Hd = ry * 1.45, tp = base - Hd;
    ctx.beginPath();
    ctx.moveTo(-rx, base);
    ctx.bezierCurveTo(-rx * 1.02, base - Hd * 0.62, -rx * 0.56, tp, 0, tp);
    ctx.bezierCurveTo(rx * 0.56, tp, rx * 1.02, base - Hd * 0.62, rx, base);
    // scalloped margin
    const m = 16;
    for (let i = 0; i < m; i++) {
      const xa = rx - (2 * rx) * (i + 0.5) / m, xb = rx - (2 * rx) * (i + 1) / m;
      ctx.quadraticCurveTo(xa, base + 2.2 + 0.6 * pulse, xb, base);
    }
    ctx.closePath();
  };
  bell();
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return; }
  ctx.fillStyle = radg(ctx, 0, cy - ry * 0.2, 1, rx * 1.1, [[0, 'rgba(255,225,240,0.85)'], [0.5, 'rgba(240,140,200,0.6)'], [1, 'rgba(170,80,190,0.5)']], -rx * 0.3, cy - ry * 0.5);
  ctx.fill();
  ctx.save();
  ctx.clip();
  // radial canals + gonads
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = PI + PI * (i + 0.5) / 12;
    ctx.moveTo(0, base);
    ctx.quadraticCurveTo(cos(a) * rx * 0.6, cy + sin(a) * ry * 0.3, cos(a) * rx, base + sin(a) * ry * 1.3);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 0.4; ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * rx * 0.3, y = base - ry * 0.55 - Math.abs(i - 1.5) * 1.2;
    ctx.fillStyle = radg(ctx, x, y, 0, rx * 0.2, [[0, 'rgba(255,90,170,0.55)'], [0.6, 'rgba(240,80,160,0.3)'], [1, 'rgba(240,80,160,0)']]);
    ell(ctx, x, y, rx * 0.2, ry * 0.32, (i - 1.5) * 0.3);
    ctx.fill();
  }
  // top specular
  ell(ctx, -rx * 0.38, base - ry * 1.05, rx * 0.32, ry * 0.2, -0.5);
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill();
  ctx.restore();
  bell();
  ctx.strokeStyle = 'rgba(255,220,240,0.6)'; ctx.lineWidth = 0.5; ctx.stroke();
};

// 21 · Electric eel --------------------------------------------------------
S.electric_eel = fish({
  body: { x1: 44, x0: -44, prof: [[0, 4.2, 3.8], [0.06, 6.8, 6.2], [0.2, 7.2, 7.2], [0.6, 5.4, 5.4], [0.88, 2.6, 2.6], [1, 0.4, 0.4]], amp: 6, k: 1.15, head: 0.08, pow: 1.4, nose: 0.06, n: 48 },
  cols: [[-1, '#1e241c'], [-0.7, '#32392c'], [-0.4, '#4a5240'], [-0.2, '#606a52'], [0.1, '#4a5040'], [0.45, '#b8702a'], [0.75, '#e09a3a'], [1, '#a06020']],
  fins: [{ u0: 0.22, u1: 1, side: 1, len: LEN.round(4.5, 0.4), ang: [1.3, 0.6], n: 30, rip: 0.4, wk: 4, w: 2, col: '#8a7a5a', a: 0.6, ray: '#4a3a20', rayA: 0.35 }],
  front: [{ u: 0.13, v: 0.3, len: 5, ang: 0.6, col: '#8a7a5a', a: 0.5, w: 3 }],
  pattern: (ctx, B) => {
    spots(ctx, B, 11, 70, 0.1, 0.95, -0.9, 0.1, 0.25, 0.45, '#8a9a70', 0.35);
    // sensory pores on the head
    spots(ctx, B, 5, 16, 0.02, 0.1, -0.7, 0.3, 0.2, 0.32, '#c8c8a0', 0.5);
  },
  gill: { u: 0.12, v0: -0.2, v1: 0.5, a: 0.2 },
  mouth: { v0: 0.2, u1: 0.04, v1: 0.3 },
  eye: { u: 0.035, v: -0.35, r: 1.1, iris: '#4a5a40' },
});

// 22 · Moray eel -----------------------------------------------------------
S.moray_eel = fish({
  body: { x1: 42, x0: -44, prof: [[0, 3.6, 3.2], [0.05, 6.4, 5.4], [0.14, 8.2, 7.6], [0.6, 7.4, 6.8], [0.9, 4, 4], [1, 0.6, 0.6]], amp: 5, k: 1.05, head: 0.1, pow: 1.4, nose: 0.06, n: 46 },
  cols: [[-1, '#1c1a10'], [-0.7, '#2e2a18'], [-0.35, '#463e22'], [0, '#4e4628'], [0.5, '#5a5230'], [1, '#2a2614']],
  fins: [
    { u0: 0.12, u1: 1.0, side: -1, len: LEN.round(3.6, 0.6), ang: [1.2, 0.7], n: 26, rip: 0.2, wk: 3, col: '#3a3420', a: 0.85, ray: '#c8c090', rayA: 0.15, deco: (ctx, R) => finSpots(ctx, R, 5, 40, '#e8e0a8') },
    { u0: 0.48, u1: 1.0, side: 1, len: LEN.round(3.2, 0.6), ang: [1.2, 0.7], n: 18, rip: 0.2, wk: 3, off: 1, col: '#3a3420', a: 0.85, deco: (ctx, R) => finSpots(ctx, R, 6, 24, '#e8e0a8') },
  ],
  pattern: (ctx, B) => {
    spots(ctx, B, 77, 170, 0.0, 1, -1.05, 1.05, 0.4, 0.95, '#e6dca0', 0.85);
    spots(ctx, B, 78, 60, 0.02, 1, -1, 1, 0.2, 0.4, '#f8f2d0', 0.6);
  },
  head: (ctx, B, ph) => {
    if (SIL) return;
    // gaping mouth (breathing rhythm)
    const open = 0.5 + 0.5 * sin(TAU * ph);
    const a = B.P(0.0, 0.05), b = B.P(0.11, 0.2), c = B.P(0.055, 0.25 + 0.4 * open);
    ctx.beginPath(); ctx.moveTo(a[0] + 0.5, a[1]); ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]);
    ctx.quadraticCurveTo(B.P(0.05, 0.05)[0], B.P(0.05, 0.05)[1], a[0] + 0.5, a[1]);
    ctx.fillStyle = '#2a0e0a'; ctx.fill();
    teeth(ctx, [[a[0], a[1]], B.P(0.05, 0.08), b], 6, 0.9, 1, '#f0ece0');
  },
  gill: { u: 0.17, v0: 0.1, v1: 0.6, bulge: 0.01, a: 0.25 },
  eye: { u: 0.04, v: -0.45, r: 1.4, iris: '#c8b850' },
});

// 23 · Mahi-mahi -----------------------------------------------------------
S.mahi_mahi = fish({
  body: { x1: 42, x0: -22, prof: [[0, 9, 4], [0.05, 12.5, 6], [0.18, 13, 9], [0.5, 10, 8], [0.85, 4.4, 4], [1, 3.8, 3.4]], amp: 2, k: 0.85, nose: 0.1 },
  cols: [[-1, '#0e3a4a'], [-0.75, '#1a6474'], [-0.5, '#2e8a6a'], [-0.28, '#5aae5a'], [-0.05, '#b8c43a'], [0.3, '#e2c434'], [0.7, '#f0e08a'], [1, '#b8a050']],
  fin: { col: '#1e7a8a', a: 0.7, ray: '#0a3a44', tip: '#50b0c0' },
  caudal: { type: 'deep', len: 23, up: 0.62, col: '#5a9a6a', tip: '#c8c050' },
  fins: [
    { u0: 0.05, u1: 0.85, len: (t) => 8.5 * (1 - 0.6 * t) + 1, ang: [1.3, 0.8], n: 22, rip: 0.12, wk: 1.5 },
    { u0: 0.52, u1: 0.86, side: 1, len: (t) => 6 * (1 - 0.5 * t) + 1, ang: [1.1, 0.6], n: 12, col: '#b8b040', a: 0.6 },
  ],
  front: [{ u: 0.24, v: 0.45, len: 9, ang: 0.45, col: '#a8b860', a: 0.5 }, { u: 0.3, v: 0.95, len: 7, ang: 0.6, n: 5, w: 1, off: 2, col: '#d8d070' }],
  scales: { s: 1.4, a: 0.08 },
  pattern: (ctx, B) => spots(ctx, B, 21, 60, 0.12, 0.9, -0.6, 0.6, 0.35, 0.7, '#1a5a7a', 0.55),
  gill: { u: 0.2 },
  mouth: { v0: 0.45, u1: 0.06, v1: 0.6 },
  eye: { u: 0.08, v: 0.15, r: 2.3, iris: '#c0a040' },
});

// 24 · Barracuda -----------------------------------------------------------
S.barracuda = fish({
  body: { x1: 46, x0: -26, prof: [[0, 1.4, 2.4], [0.08, 4.4, 4.8], [0.25, 7, 7], [0.55, 7, 6.4], [0.85, 4, 3.6], [1, 3.4, 3]], amp: 1.8, k: 0.9, nose: 0.02 },
  cols: cs('#2e3c48', '#9aa8b0', '#eef0f0', { sheen: '#d6e0e6', mid: 0.3 }),
  fin: { col: '#6a7880', a: 0.6, ray: '#2a343a', tip: '#a8b4ba' },
  caudal: { type: 'fork', len: 15, up: 0.65, deco: (ctx, R) => edgeBand(ctx, R, 'rgba(30,36,42,0.7)', 0.75) },
  fins: [
    { u0: 0.32, u1: 0.42, len: LEN.tri(7, 0.1), ang: [1.2, 0.5], n: 6 },
    { u0: 0.62, u1: 0.72, len: LEN.tri(6, 0.1), ang: [1.1, 0.5], n: 6 },
    { u0: 0.64, u1: 0.74, side: 1, len: LEN.tri(5, 0.1), ang: [1.0, 0.5], n: 6 },
  ],
  front: [{ u: 0.24, v: 0.45, len: 7, ang: 0.45 }, { u: 0.46, v: 0.92, len: 6, ang: 0.6, n: 5, w: 1, off: 2 }],
  scales: { s: 1.3, a: 0.08 },
  pattern: (ctx, B) => {
    for (let i = 0; i < 18; i++) bar(ctx, B, 0.22 + i * 0.042, 0.016, '#1c2830', 0.4, { v0: -1.1, v1: -0.2, curve: -0.04 });
    spots(ctx, B, 9, 16, 0.6, 0.95, 0.1, 0.7, 0.4, 0.7, '#1c2228', 0.6);
  },
  head: (ctx, B) => {
    if (SIL) return;
    const a = B.P(0.0, 0.3), m = B.P(0.08, 0.15), b = B.P(0.15, 0.3);
    ctx.beginPath(); ctx.moveTo(a[0] + 0.8, a[1]); ctx.quadraticCurveTo(m[0], m[1], b[0], b[1]);
    ctx.strokeStyle = 'rgba(20,26,30,0.6)'; ctx.lineWidth = 0.5; ctx.stroke();
    teeth(ctx, [B.P(0.025, 0.1), B.P(0.08, 0.12), B.P(0.13, 0.25)], 5, 1.1, -1, '#f8f6f0', { vary: true });
  },
  lateral: { v: -0.1, a: 0.25 },
  gill: { u: 0.2 },
  eye: { u: 0.12, v: -0.3, r: 2.0, iris: '#c8c090' },
});

// 25 · Stingray (top view) -------------------------------------------------
// Rays are drawn from above. `half` is the right-hand wing outline (y ≥ 0)
// from snout to tail base; the wing flaps with a wave travelling backward.
function rayDisc(ctx, ph, o) {
  const { half, amp = 0.7, k = 1.2, span = 30, front = 26 } = o;
  const w = TAU * ph;
  const th = (x, y) => amp * Math.pow(Math.abs(y) / span, 1.4) * sin(w - k * (front - x) / 30);
  const map = (p, s) => {
    const t = th(p[0], p[1]);
    return [p[0] - Math.abs(p[1]) * 0.08 * sin(t) * 0 + 0.0, s * p[1] * cos(t)];
  };
  const R = half.map((p) => map(p, 1));
  const Lf = half.slice().reverse().map((p) => map(p, -1));
  const outline = () => smoothClosed(ctx, R.concat(Lf));
  const tipT = th(half[o.tip ?? Math.floor(half.length / 2)][0], span);
  return { outline, tipT, map, th };
}

// Wings tilting toward the light brighten, tilting away darken (smoothly).
function wingLight(ctx, D, span, col) {
  const lift = sin(D.tipT);
  const lo = `rgba(0,0,0,${0.18 * Math.max(0, -lift)})`, hi = rgba(col, 0.2 * Math.max(0, lift));
  ctx.fillStyle = lin(ctx, 0, -span, 0, span, [[0, lift > 0 ? hi : lo], [0.35, 'rgba(0,0,0,0)'], [0.65, 'rgba(0,0,0,0)'], [1, lift > 0 ? hi : lo]]);
  ctx.fillRect(-40, -span - 2, 80, span * 2 + 4);
}

S.stingray = (ctx, ph) => {
  const w = TAU * ph;
  // tail
  const tail = chain(-20, 0, 30, 14, (t) => PI + 0.25 * sin(w - t * 4) * t);
  ctx.save();
  ribbon(ctx, tail, (t) => 2.2 * (1 - t) + 0.2);
  ctx.fillStyle = SIL ? '#000' : '#6a5a40';
  ctx.fill();
  if (!SIL) {
    // barb
    const p = tail[8], q = tail[10];
    line(ctx, [p, [q[0], q[1] - 1.2]], 'rgba(230,220,190,0.8)', 0.5);
  }
  ctx.restore();
  const half = [[27, 0], [25, 5], [19, 13], [10, 22], [2, 28], [-4, 29.5], [-10, 26], [-16, 17], [-20, 9], [-21, 4], [-20, 0]];
  const D = rayDisc(ctx, ph, { half, amp: 0.75, span: 29.5, front: 27, tip: 5 });
  D.outline();
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return; }
  ctx.fillStyle = radg(ctx, 2, 0, 2, 34, [[0, '#a08a62'], [0.45, '#8a7450'], [0.85, '#6e5a3c'], [1, '#5a4a32']], 6, -4);
  ctx.fill();
  ctx.save();
  ctx.clip();
  // wing lighting: lifted wing catches light
  wingLight(ctx, D, 30, '#fff0d0');
  // spots
  const r = rng(12);
  ctx.beginPath();
  for (let i = 0; i < 90; i++) {
    const x = -20 + r() * 46, y = (r() - 0.5) * 56, p = D.map([x, Math.abs(y)], Math.sign(y) || 1), rr = 0.4 + r() * 0.9;
    ctx.moveTo(p[0] + rr, p[1]); ctx.arc(p[0], p[1], rr, 0, TAU);
  }
  ctx.fillStyle = 'rgba(60,44,26,0.5)'; ctx.fill();
  // central body ridge
  ell(ctx, 0, 0, 20, 8.5);
  ctx.fillStyle = radg(ctx, 2, -1, 1, 20, [[0, 'rgba(190,170,130,0.45)'], [1, 'rgba(190,170,130,0)']]);
  ctx.fill();
  ctx.restore();
  D.outline();
  ctx.strokeStyle = 'rgba(60,46,28,0.45)'; ctx.lineWidth = 0.5; ctx.stroke();
  // eyes + spiracles
  for (const s of [-1, 1]) {
    eye(ctx, 15, s * 4, 1.3, '#a08a40', { ring: 0.6 });
    ell(ctx, 11.5, s * 4.6, 1.2, 0.7);
    ctx.fillStyle = 'rgba(40,30,20,0.6)'; ctx.fill();
  }
};

// 26 · Octopus -------------------------------------------------------------
function octoArm(ctx, x, y, a0, len, ph, off, curl, wdt, col, suck, o = {}) {
  const w = TAU * ph;
  const P = chain(x, y, len, 18, (t) => a0 + curl * t * t + (o.wave ?? 0.6) * t * sin(w - t * 4.5 + off));
  ribbon(ctx, P, (t) => wdt * (1 - t * 0.92));
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return P; }
  const m = P[9];
  ctx.fillStyle = lin(ctx, x, y, m[0], m[1] + wdt, [[0, col], [1, dk(col, 0.15)]]);
  ctx.fill();
  ctx.strokeStyle = rgba(dk(col, 0.5), 0.35); ctx.lineWidth = 0.35; ctx.stroke();
  // suckers along the inner side
  if (suck) {
    ctx.beginPath();
    for (let i = 2; i < P.length - 2; i++) {
      const a = P[i - 1], b = P[i + 1];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const l = Math.hypot(tx, ty) || 1;
      const hw = wdt * (1 - i / 18 * 0.92);
      const s = o.side ?? 1;
      const cx = P[i][0] - ty / l * hw * 0.75 * s, cy = P[i][1] + tx / l * hw * 0.75 * s, rr = hw * 0.38;
      if (rr < 0.25) continue;
      ctx.moveTo(cx + rr, cy); ctx.arc(cx, cy, rr, 0, TAU);
    }
    ctx.fillStyle = suck; ctx.fill();
    ctx.strokeStyle = rgba(dk(col, 0.4), 0.35); ctx.lineWidth = 0.25; ctx.stroke();
  }
  return P;
}

S.octopus = (ctx, ph) => {
  const w = TAU * ph, pulse = sin(w);
  const col = '#b0542e', far = '#8a3e22';
  const ax = 2, ay = 4;
  // far arms
  octoArm(ctx, ax, ay - 1, PI - 0.35, 44, ph, 0.5, 1.4, 3.2, far, null);
  octoArm(ctx, ax, ay, PI + 0.15, 44, ph, 2.2, -1.2, 3.2, far, null);
  octoArm(ctx, ax + 2, ay + 1, PI - 0.85, 36, ph, 3.4, 1.8, 3.2, far, null);
  // web
  ctx.beginPath();
  ctx.moveTo(10, -4);
  ctx.quadraticCurveTo(-10, -6 + pulse, -14, 2);
  ctx.quadraticCurveTo(-10, 12 - pulse, 4, 14);
  ctx.quadraticCurveTo(14, 8, 10, -4);
  ctx.fillStyle = SIL ? '#000' : rgba(far, 0.85);
  ctx.fill();
  // near arms
  octoArm(ctx, ax, ay + 2, PI - 0.55, 46, ph, 1.2, 2.0, 3.6, col, '#f0c8a8');
  octoArm(ctx, ax, ay + 3, PI + 0.05, 48, ph, 3.0, -1.6, 3.6, col, '#f0c8a8', { side: -1 });
  octoArm(ctx, ax + 3, ay + 4, PI - 1.15, 34, ph, 4.4, 1.8, 3.4, col, '#f0c8a8');
  octoArm(ctx, ax + 5, ay + 4, 1.9, 22, ph, 5.4, 1.4, 3.2, col, '#f0c8a8');
  // mantle (pointing forward-up), breathing
  ctx.save();
  ctx.translate(20, -7);
  ctx.rotate(-0.4);
  const ml = 19 + 0.8 * pulse, mw = 11.5 - 0.6 * pulse;
  const mantle = () => {
    ctx.beginPath();
    ctx.moveTo(-12, -mw * 0.7);
    ctx.bezierCurveTo(-2, -mw * 1.15, ml * 0.95, -mw * 0.9, ml, 0);
    ctx.bezierCurveTo(ml * 0.95, mw * 0.9, -2, mw * 1.1, -12, mw * 0.75);
    ctx.closePath();
  };
  mantle();
  if (!SIL) {
    ctx.fillStyle = radg(ctx, 4, -4, 1, 24, [[0, '#d88458'], [0.5, col], [1, '#6a2a14']], 2, -7);
    ctx.fill();
    ctx.save(); ctx.clip();
    spots(ctx, { P: (u, v) => [-12 + u * (ml + 12), v * mw] }, 4, 50, 0, 1, -1, 1, 0.4, 1.2, '#6a2412', 0.35);
    spots(ctx, { P: (u, v) => [-12 + u * (ml + 12), v * mw] }, 8, 40, 0, 1, -1, 1, 0.2, 0.5, '#f8c8a0', 0.4);
    ctx.restore();
    mantle();
    ctx.strokeStyle = 'rgba(90,30,12,0.4)'; ctx.lineWidth = 0.5; ctx.stroke();
  } else { ctx.fillStyle = '#000'; ctx.fill(); }
  ctx.restore();
  // head + eye
  ell(ctx, 6, 1, 8.5, 7.5, -0.3);
  if (!SIL) {
    ctx.fillStyle = radg(ctx, 6, -1, 1, 10, [[0, '#c46a40'], [1, '#8a3a1c']]);
    ctx.fill();
    ell(ctx, 7, -3.5, 3.8, 3.2);
    ctx.fillStyle = 'rgba(200,110,70,0.9)'; ctx.fill();
    eye(ctx, 7.3, -3.4, 2.2, '#d8b860', { hslit: true, ring: 0.3 });
  } else { ctx.fillStyle = '#000'; ctx.fill(); }
};

// 27 · Swordfish -----------------------------------------------------------
function billOver(len, wdt, col) {
  return (ctx, B) => {
    const f = B.fr(0.02), p = B.P(0.02, 0.05);
    const dx = -f.tx, dy = -f.ty;
    ctx.beginPath();
    ctx.moveTo(p[0] - f.nx * wdt, p[1] - f.ny * wdt);
    ctx.lineTo(p[0] + dx * len, p[1] + dy * len);
    ctx.lineTo(p[0] + f.nx * wdt * 0.6, p[1] + f.ny * wdt * 0.6);
    ctx.closePath();
    ctx.fillStyle = SIL ? '#000' : lin(ctx, p[0], p[1] - wdt, p[0], p[1] + wdt, [[0, dk(col, 0.25)], [0.5, col], [1, lt(col, 0.25)]]);
    ctx.fill();
  };
}
S.swordfish = fish({
  body: { x1: 24, x0: -26, prof: [[0, 2.6, 2.2], [0.1, 7.5, 6.5], [0.32, 10.5, 9.5], [0.62, 8, 7], [0.9, 3, 2.6], [1, 2.2, 2]], amp: 1.8, k: 0.85, nose: 0.03 },
  cols: cs('#241e3a', '#5a5878', '#d8d8dc', { sheen: '#8a88a8', mid: 0.25 }),
  fin: { col: '#3a3450', a: 0.8, ray: '#1a1428', rayA: 0.3, tip: '#5a5470' },
  caudal: { type: 'lunate', len: 21, up: 0.95, n: 16, ub: 0.97, h: 0.8, ray: null, a: 0.95, tipA: 0.95 },
  fins: [
    { u0: 0.12, u1: 0.3, len: LEN.tri(17, 0.12, 0.15, 0.6), ang: [1.35, 0.3], n: 10, sharp: true },
    { u0: 0.88, u1: 0.92, len: 3, ang: 0.6, n: 2 },
    { u0: 0.86, u1: 0.91, side: 1, len: 3, ang: 0.6, n: 2 },
  ],
  under: billOver(24, 1.4, '#3a3448'),
  front: [{ u: 0.22, v: 0.8, len: 15, ang: 0.6, spread: 0.25, lenF: (t) => 1 - 0.6 * t, w: 1, flut: 0.1, col: '#3a3450', a: 0.85 }],
  mid: (ctx, B) => { if (SIL) return; const p = B.P(0.98, 0); ell(ctx, p[0], p[1], 3, 1.1); ctx.fillStyle = '#2a2438'; ctx.fill(); },
  gill: { u: 0.18 },
  mouth: { v0: 0.2, u1: 0.07, v1: 0.35 },
  eye: { u: 0.075, v: -0.15, r: 2.4, iris: '#5a7aa0' },
});

// 28 · Sailfish ------------------------------------------------------------
S.sailfish = fish({
  body: { x1: 24, x0: -26, prof: [[0, 2.4, 2], [0.1, 6.5, 5.5], [0.32, 9, 8], [0.62, 7, 6], [0.9, 2.8, 2.4], [1, 2.2, 2]], amp: 1.8, k: 0.85, nose: 0.03 },
  cols: cs('#10285a', '#3c64a0', '#dce0e6', { sheen: '#6a92c8', mid: 0.3 }),
  fin: { col: '#1e3c8a', a: 0.8, ray: '#0a1838', rayA: 0.45, tip: '#3a6ad0' },
  caudal: { type: 'lunate', len: 20, up: 0.95, n: 16, ub: 0.97, h: 0.8, ray: null, a: 0.95, tipA: 0.95 },
  fins: [
    {
      u0: 0.08, u1: 0.74, len: (t) => 26 * (0.45 + 0.55 * sin(PI * Math.min(1, t * 1.15))) * (1 - 0.5 * t) + 2, ang: [1.5, 1.1], n: 22, rip: 0.1, wk: 1.2, tipA: 0.6,
      deco: (ctx, R) => finSpots(ctx, R, 40, 60, '#061030'),
    },
    { u0: 0.88, u1: 0.92, len: 3, ang: 0.6, n: 2 },
  ],
  under: billOver(24, 1.2, '#1a2440'),
  front: [{ u: 0.22, v: 0.7, len: 11, ang: 0.6, spread: 0.3, lenF: (t) => 1 - 0.5 * t }, { u: 0.25, v: 0.98, len: 18, ang: 1.1, spread: 0.08, n: 2, w: 1, base: 0.6, flut: 0.1 }],
  pattern: (ctx, B) => {
    for (let i = 0; i < 14; i++) {
      const u = 0.22 + i * 0.05;
      for (let j = 0; j < 4; j++) {
        const p = B.P(u, -0.5 + j * 0.25);
        dot(ctx, p[0], p[1], 0.5, 'rgba(140,200,255,0.65)');
      }
    }
  },
  gill: { u: 0.18 },
  mouth: { v0: 0.2, u1: 0.07, v1: 0.35 },
  eye: { u: 0.075, v: -0.15, r: 2.3, iris: '#5a7aa0' },
});

// 29 · Manta ray (top view) ------------------------------------------------
function mantaDraw(ctx, ph, o) {
  const w = TAU * ph;
  // thin tail
  const tail = chain(-17, 0, 16, 8, (t) => PI + 0.15 * sin(w - t * 3) * t);
  ribbon(ctx, tail, (t) => 1.2 * (1 - t) + 0.15);
  ctx.fillStyle = SIL ? '#000' : o.top[2];
  ctx.fill();
  const half = [[20.5, 0], [20.5, 5], [19.5, 8.5], [14, 13.5], [6, 21], [-0.5, 30], [-3.5, 36], [-4.5, 38], [-5.2, 36.5], [-5.8, 31], [-8, 23], [-11.5, 15.5], [-15, 10], [-17.5, 5.5], [-18, 0]];
  const D = rayDisc(ctx, ph, { half, amp: 0.95, span: 37, front: 20, tip: 5, k: 1.3 });
  // cephalic fins
  for (const s of [-1, 1]) {
    const curl = 0.3 * sin(w * 2 + s);
    ctx.save();
    ctx.translate(19.5, s * 7.2);
    ctx.rotate(s * (0.12 + curl * 0.25));
    ell(ctx, 3, 0, 4.4, 1.6);
    ctx.fillStyle = SIL ? '#000' : o.top[1];
    ctx.fill();
    ctx.restore();
  }
  D.outline();
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return D; }
  if (o.glow) glowOn(ctx, o.glow, 6);
  ctx.fillStyle = radg(ctx, 2, 0, 2, 36, [[0, o.top[0]], [0.6, o.top[1]], [1, o.top[2]]], 6, -2);
  ctx.fill();
  glowOff(ctx);
  ctx.save();
  ctx.clip();
  wingLight(ctx, D, 38, '#ffffff');
  if (o.deco) o.deco(ctx, D, ph);
  ctx.restore();
  D.outline();
  ctx.strokeStyle = o.edge || 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.5; ctx.stroke();
  // head ridge + eyes at the sides of the head
  for (const s of [-1, 1]) eye(ctx, 17.5, s * 8.6, 1.1, '#605040', { ring: 0.5 });
  return D;
}
S.manta_ray = (ctx, ph) => mantaDraw(ctx, ph, {
  top: ['#3a4450', '#262e38', '#161c24'],
  deco: (ctx, D) => {
    // pale shoulder chevrons
    for (const s of [-1, 1]) {
      const pts = [[13, s * 7], [6, s * 13], [-3, s * 19], [-1, s * 12], [3, s * 8]].map((p) => D.map([p[0], Math.abs(p[1])], s));
      smoothClosed(ctx, pts);
      ctx.fillStyle = 'rgba(210,218,224,0.38)'; ctx.fill();
    }
    ell(ctx, 0, 0, 16, 6);
    ctx.fillStyle = 'rgba(80,90,100,0.25)'; ctx.fill();
  },
});

// 30 · Bluefin tuna --------------------------------------------------------
function finlets(ctx, B, ph, side, n, u0, u1, col) {
  for (let i = 0; i < n; i++) {
    const u = lerp(u0, u1, i / (n - 1));
    finAlong(ctx, B, ph, { u0: u, u1: u + 0.018, side, len: 2.2, ang: 0.7, n: 2, col, a: 0.95, sharp: true, edgeA: 0.4 });
  }
}
S.bluefin_tuna = fish({
  body: { x1: 44, x0: -22, prof: [[0, 3.6, 3.2], [0.1, 9, 8], [0.38, 12.2, 11.2], [0.68, 8.6, 7.8], [0.92, 2.8, 2.5], [1, 2, 1.8]], amp: 1.6, k: 0.8, nose: 0.05 },
  cols: [[-1, '#08142c'], [-0.75, '#14284e'], [-0.45, '#2c4a78'], [-0.28, '#6a8cb4'], [-0.05, '#a8b8c8'], [0.3, '#c8d0d8'], [0.75, '#eceeee'], [1, '#a8acb0']],
  fin: { col: '#3a4660', a: 0.75, ray: '#141c2c', tip: '#5a6680' },
  caudal: { type: 'lunate', len: 22, up: 1.0, n: 16, ub: 0.98, h: 0.75, col: '#1e2a44', ray: null, a: 0.95, tipA: 0.95 },
  fins: [
    { u0: 0.28, u1: 0.42, len: LEN.tri(7, 0.15, 0.3), ang: [1.2, 0.5], n: 8 },
    { u0: 0.5, u1: 0.6, len: LEN.tri(10, 0.1), ang: [1.2, 0.4], n: 6, col: '#7a7a60', sharp: true },
    { u0: 0.56, u1: 0.65, side: 1, len: LEN.tri(9, 0.1), ang: [1.1, 0.4], n: 6, col: '#9a9a80', sharp: true },
  ],
  mid: (ctx, B, ph) => {
    finlets(ctx, B, ph, -1, 7, 0.66, 0.92, '#e0c030');
    finlets(ctx, B, ph, 1, 7, 0.7, 0.93, '#e0c030');
  },
  front: [{ u: 0.24, v: 0.2, len: 14, ang: 0.35, spread: 0.25, lenF: (t) => 1 - 0.6 * t, w: 1, flut: 0.08, col: '#2a3650', a: 0.85 }],
  pattern: (ctx, B) => {
    for (let i = 0; i < 12; i++) bar(ctx, B, 0.3 + i * 0.05, 0.012, '#e8eef4', 0.25, { v0: 0.1, v1: 0.9 });
    spots(ctx, B, 5, 40, 0.3, 0.9, 0.1, 0.8, 0.3, 0.5, '#f4f8ff', 0.3);
  },
  post: (ctx, B) => { const p = B.P(0.97, 0); ell(ctx, p[0], p[1], 3.2, 1.1); ctx.fillStyle = 'rgba(30,36,50,0.8)'; ctx.fill(); },
  scales: { s: 1.2, a: 0.06 },
  gill: { u: 0.2 },
  mouth: { v0: 0.2, u1: 0.06, v1: 0.3 },
  eye: { u: 0.1, v: -0.15, r: 2.4, iris: '#3a4860' },
});

// Sharks -------------------------------------------------------------------
function gillSlits(ctx, B, u0, u1, n = 5, a = 0.35) {
  if (SIL) return;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const u = lerp(u0, u1, i / (n - 1));
    const p = B.P(u, -0.35), q = B.P(u + 0.008, 0.15), r = B.P(u - 0.004, 0.55 - i * 0.03);
    ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(q[0], q[1], r[0], r[1]);
  }
  ctx.strokeStyle = `rgba(20,24,30,${a})`; ctx.lineWidth = 0.55; ctx.stroke();
  ctx.save(); ctx.translate(0.45, 0); ctx.strokeStyle = `rgba(255,255,255,${a * 0.4})`; ctx.lineWidth = 0.4; ctx.stroke(); ctx.restore();
}
function sharkSpec(o) {
  const fin = o.fin || { col: o.finCol || '#58646e', a: 0.97, tip: o.finTip || '#4a5660', ray: null, edgeA: 0.3, tipA: 0.97 };
  return {
    body: o.body,
    cols: o.cols,
    fin,
    caudal: { type: 'shark', len: o.tail ?? 24, up: 0.92, dn: 0.75, n: 14, ub: 0.97, h: 0.7, sharp: true, flex: 0.12, ...(o.caudal || {}) },
    fins: [
      { u0: o.d1 ?? 0.3, u1: (o.d1 ?? 0.3) + (o.d1w ?? 0.14), len: LEN.tri(o.d1h ?? 14, 0.1, 0.18, 0.6), ang: [1.25, 0.35], n: 9, sharp: true, rip: 0.03 },
      { u0: 0.74, u1: 0.8, len: LEN.tri(4, 0.1, 0.2, 0.6), ang: [1.1, 0.4], n: 4, sharp: true },
      { u0: 0.77, u1: 0.82, side: 1, len: LEN.tri(3.5, 0.1, 0.2, 0.6), ang: [1.0, 0.4], n: 4, sharp: true },
      { u0: 0.58, u1: 0.66, side: 1, len: LEN.tri(5, 0.1, 0.2, 0.6), ang: [1.0, 0.4], n: 5, sharp: true },
      ...(o.extraFins || []),
    ],
    far: [{ u: 0.25, v: 0.6, len: (o.pec ?? 17) * 0.8, ang: 0.6, spread: 0.3, lenF: (t) => 1 - 0.75 * t, w: 1, flut: 0.1, sharp: true }],
    front: [{ u: 0.26, v: 0.65, len: o.pec ?? 17, ang: 0.75, spread: 0.32, lenF: (t) => 1 - 0.75 * t, w: 1, flut: 0.12, off: 0.5, sharp: true }],
    pattern: o.pattern,
    post: o.post,
    scales: null,
    head: (ctx, B, ph) => { gillSlits(ctx, B, o.gu ?? 0.19, (o.gu ?? 0.19) + 0.08, 5); if (o.head) o.head(ctx, B, ph); },
    mouth: o.mouth ?? { u0: 0.04, v0: 0.6, u1: 0.13, v1: 0.55, bend: 0.12, a: 0.55 },
    eye: o.eye,
    over: o.over,
    under: o.under,
    mid: o.mid,
    glow: o.glow,
  };
}
const sharkProf = [[0, 4, 3], [0.06, 8, 6], [0.25, 13.5, 11.5], [0.5, 11.5, 9.5], [0.85, 4, 3], [1, 2.4, 2]];

// 31 · Hammerhead ----------------------------------------------------------
S.hammerhead = fish(sharkSpec({
  body: { x1: 38, x0: -24, prof: [[0, 3, 2.5], [0.06, 6, 5], [0.25, 11.5, 10], [0.5, 10, 8.5], [0.85, 3.6, 2.8], [1, 2.2, 1.8]], amp: 2, k: 0.85, nose: 0.04 },
  cols: cs('#5a6268', '#8a9296', '#eceae4', { sheen: '#a8b0b4', mid: 0.15 }),
  finCol: '#646c70', d1h: 19, d1: 0.28, d1w: 0.12, tail: 22,
  under: (ctx, B) => {
    // the cephalofoil: a flat blade seen nearly edge-on, lobes swept back
    const p = B.P(0.04, 0.05), f = B.fr(0.04);
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.rotate(Math.atan2(-f.ty, -f.tx));
    const up = 10.5, dn = 12;
    ctx.beginPath();
    ctx.moveTo(-5, -4);
    ctx.bezierCurveTo(-3, -up + 2, -1.5, -up - 0.6, 1.2, -up - 0.4);
    ctx.bezierCurveTo(3.6, -up - 0.2, 4.6, -up + 1.6, 4.2, -up + 3.6);
    ctx.quadraticCurveTo(5.6, 0, 4.4, dn - 3.6);
    ctx.bezierCurveTo(4.8, dn - 1.4, 3.6, dn + 0.2, 1.2, dn + 0.4);
    ctx.bezierCurveTo(-1.5, dn + 0.6, -3, dn - 2, -5, 4);
    ctx.closePath();
    if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); ctx.restore(); return; }
    ctx.fillStyle = lin(ctx, 0, -up, 0, dn, [[0, '#5e666c'], [0.45, '#7e868a'], [0.7, '#a8aeae'], [1, '#d8d8d2']]);
    ctx.fill();
    ctx.fillStyle = lin(ctx, -5, 0, 5, 0, [[0, 'rgba(40,46,50,0.35)'], [0.5, 'rgba(40,46,50,0)'], [1, 'rgba(255,255,255,0.12)']]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,46,50,0.45)'; ctx.lineWidth = 0.45; ctx.stroke();
    eye(ctx, 2.4, -up + 1.4, 1.15, '#b0a060', { ring: 0.4 });
    eye(ctx, 2.6, dn - 1.4, 1.25, '#b0a060', { ring: 0.4 });
    ctx.restore();
  },
  eye: null,
}));

// 32 · Great white ---------------------------------------------------------
S.great_white = fish(sharkSpec({
  body: { x1: 42, x0: -22, prof: sharkProf, amp: 1.8, k: 0.85, nose: 0.07 },
  cols: [[-1, '#2c3640'], [-0.75, '#46525e'], [-0.4, '#68747e'], [-0.2, '#8a96a0'], [0.12, '#7c8892'], [0.24, '#e6e8e6'], [0.7, '#f4f4f0'], [1, '#b8bab8']],
  finCol: '#4e5a64',
  pattern: (ctx, B) => {
    // jagged countershading boundary
    const pts = [];
    for (let i = 0; i <= 30; i++) { const u = 0.04 + i * 0.03; pts.push(B.P(u, 0.18 + 0.08 * sin(i * 2.7) + 0.05 * sin(i * 1.3))); }
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts) ctx.lineTo(p[0], p[1]);
    for (let i = 30; i >= 0; i--) { const p = B.P(0.04 + i * 0.03, 1.3); ctx.lineTo(p[0], p[1]); }
    ctx.closePath();
    ctx.fillStyle = 'rgba(240,240,236,0.9)'; ctx.fill();
  },
  head: (ctx, B) => {
    if (SIL) return;
    const a = B.P(0.045, 0.55), b = B.P(0.14, 0.6);
    teeth(ctx, [a, B.P(0.09, 0.72), b], 7, 1.3, 1, '#fbf8f0', { taper: true });
  },
  eye: { u: 0.1, v: -0.2, r: 1.6, iris: '#151a20', ring: 0.2 },
}));

// 33 · Coelacanth ----------------------------------------------------------
S.coelacanth = fish({
  body: { x1: 40, x0: -22, prof: [[0, 5, 5], [0.1, 8.6, 8.2], [0.35, 11, 10], [0.65, 8.6, 7.8], [0.9, 4.6, 4.2], [1, 4, 3.6]], amp: 1.6, k: 0.8, nose: 0.08 },
  cols: cs('#14243a', '#33506a', '#55728a', { sheen: '#4a6a88', belDk: 0.3 }),
  fin: { col: '#2c4660', a: 0.8, ray: '#0e1a28', tip: '#4a6a88' },
  caudal: {
    type: 'round', len: 14, up: 0.85, n: 16, ub: 0.9,
    deco: (ctx, R) => {
      const m = R[Math.floor(R.length / 2)];
      ell(ctx, m.ex - 1, m.ey, 4, 2.2);
      ctx.fillStyle = 'rgba(60,90,120,0.95)'; ctx.fill();
    },
  },
  fins: [{ u0: 0.32, u1: 0.42, len: LEN.tri(8, 0.15), ang: [1.25, 0.6], n: 7 }],
  scales: { s: 3.2, a: 0.2, col: '#081420', hi: '#9ab8d0', hiA: 0.14 },
  pattern: (ctx, B) => {
    ctx.fillStyle = 'rgba(230,236,240,0.75)';
    const r = rng(33);
    for (let i = 0; i < 26; i++) { blob(ctx, B, 0.1 + r() * 0.85, -0.9 + r() * 1.8, 0.012 + r() * 0.02, 0.06 + r() * 0.1, i, 0.4, 8); ctx.fill(); }
  },
  mid: (ctx, B, ph) => {
    const lobe = (u, v, ang, len, off) => { const p = B.P(u, v); lobeFin(ctx, p[0], p[1], ang + B.ang(u) - PI, len, '#2c4862', ph, off); };
    lobe(0.62, -0.95, PI + 0.8, 12, 0.3);   // 2nd dorsal
    lobe(0.62, 0.95, PI - 0.8, 11, 1.4);    // anal
    lobe(0.5, 0.9, PI - 1.0, 10, 2.2);      // far pelvic
  },
  over: (ctx, B, ph) => {
    const p = B.P(0.3, 0.45), q = B.P(0.42, 0.85);
    lobeFin(ctx, p[0], p[1], B.ang(0.3) - 0.7, 14, '#38587a', ph, 0);
    lobeFin(ctx, q[0], q[1], B.ang(0.42) - 0.9, 11, '#38587a', ph, 1.6);
  },
  gill: { u: 0.25, v0: -0.8, v1: 0.85, bulge: 0.06 },
  mouth: { v0: 0.25, u1: 0.08, v1: 0.4 },
  eye: { u: 0.1, v: -0.25, r: 2.7, iris: '#58e8c0', glintA: 1 },
});

// 34 · Oarfish -------------------------------------------------------------
S.oarfish = fish({
  body: { x1: 44, x0: -46, prof: [[0, 3.6, 3.2], [0.04, 6, 5], [0.15, 6.2, 5.2], [0.7, 4.6, 4], [1, 0.6, 0.6]], amp: 7, k: 1.05, head: 0.15, pow: 1.2, nose: 0.05, n: 50 },
  cols: cs('#6a7a88', '#c4ccd4', '#eef2f4', { sheen: '#f4f8fc', mid: 0.25 }),
  fins: [
    { u0: 0.08, u1: 1.0, side: -1, len: LEN.round(4.5, 0.6), ang: [1.2, 0.8], n: 40, rip: 0.3, wk: 5, w: 2, col: '#e0302a', a: 0.75, ray: '#801010', rayA: 0.5 },
    { u0: 0.015, u1: 0.08, side: -1, len: LEN.round(15, 0.7), ang: [1.0, 0.7], n: 8, rip: 0.2, wk: 1, col: '#f03a30', a: 0.8, ray: '#901010', notch: 0.3 },
  ],
  front: [{ u: 0.1, v: 0.95, len: 20, ang: 1.0, spread: 0.05, n: 2, w: 1, base: 0.5, flut: 0.18, col: '#e04040', a: 0.8, fore: 0.1 }],
  pattern: (ctx, B) => {
    const r = rng(8);
    ctx.beginPath();
    for (let i = 0; i < 70; i++) {
      const u = 0.06 + r() * 0.9, v = -0.6 + r() * 1.2, p = B.P(u, v), q = B.P(u + 0.012, v - 0.15);
      ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
    }
    ctx.strokeStyle = 'rgba(40,50,70,0.55)'; ctx.lineWidth = 0.6; ctx.stroke();
  },
  gill: { u: 0.06, v0: -0.6, v1: 0.7, a: 0.25 },
  mouth: { v0: 0.0, u1: 0.025, v1: 0.3 },
  eye: { u: 0.03, v: -0.15, r: 1.9, iris: '#c8d0d8' },
});

// 35 · Whale shark ---------------------------------------------------------
S.whale_shark = fish(sharkSpec({
  body: { x1: 44, x0: -22, prof: [[0, 6.5, 4.5], [0.04, 11, 7.5], [0.22, 16, 12.5], [0.48, 14.5, 11.5], [0.82, 5.5, 4], [1, 2.6, 2.2]], amp: 1.5, k: 0.75, nose: 0.05 },
  cols: [[-1, '#18263a'], [-0.75, '#2a3e56'], [-0.4, '#3e5872'], [-0.15, '#56708a'], [0.15, '#6a8498'], [0.35, '#d8dee2'], [0.8, '#eef0f0'], [1, '#a8b0b8']],
  finCol: '#2e4258', finTip: '#26384c', d1: 0.36, d1h: 11, d1w: 0.13, tail: 25, pec: 18, gu: 0.16,
  mouth: { u0: 0.0, v0: 0.32, u1: 0.08, v1: 0.42, bend: 0.03, a: 0.7, w: 0.8 },
  pattern: (ctx, B) => {
    ctx.beginPath();
    for (let i = 0; i < 18; i++) {
      const u = 0.12 + i * 0.048;
      for (let j = 0; j < 6; j++) {
        const v = -0.92 + j * 0.2 + (i % 2) * 0.1, p = B.P(u + 0.012 * sin(i + j), v), r = 0.75 - Math.abs(v + 0.4) * 0.3;
        ctx.moveTo(p[0] + r, p[1]); ctx.arc(p[0], p[1], r, 0, TAU);
      }
    }
    ctx.fillStyle = 'rgba(236,240,244,0.85)'; ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const u = 0.14 + i * 0.058, a = B.P(u, -1), b = B.P(u + 0.01, 0.15);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    ctx.strokeStyle = 'rgba(220,230,240,0.45)'; ctx.lineWidth = 0.6; ctx.stroke();
    spots(ctx, B, 14, 40, 0.0, 0.14, -1, 0.2, 0.3, 0.5, '#e8eef2', 0.75);
    bodyLine(ctx, B, 0.2, 0.95, -0.55, '#90a8bc', 0.45, 0.6);
    bodyLine(ctx, B, 0.3, 0.95, -0.1, '#90a8bc', 0.35, 0.6);
  },
  eye: { u: 0.065, v: 0.05, r: 1.3, iris: '#303a40', ring: 0.3 },
}));

// 36 · Giant squid ---------------------------------------------------------
function squid(ctx, ph, o) {
  const w = TAU * ph, pulse = sin(w);
  const { col, dark, light, suck, mantleL = 40, mx = 46 } = o;
  // arms + tentacles trailing behind the head (−x)
  const hx = mx - mantleL - 2, hy = 2;
  const arms = o.arms;
  for (const a of arms.far) octoArm(ctx, hx, hy + a[0], PI + a[1], a[2], ph, a[3], a[4], a[5], dark, null, { wave: 0.35 });
  // long feeding tentacles with clubs
  for (const tt of o.tent) {
    const P = chain(hx, hy + tt[0], tt[1], 24, (t) => PI + tt[2] + 0.3 * t * sin(w - t * 5 + tt[3]) + tt[4] * t * t);
    ribbon(ctx, P, (t) => (t > 0.82 ? 1.8 * sin(PI * (t - 0.82) / 0.18) + 0.6 : 0.9 - 0.3 * t));
    ctx.fillStyle = SIL ? '#000' : col;
    ctx.fill();
  }
  for (const a of arms.near) octoArm(ctx, hx, hy + a[0], PI + a[1], a[2], ph, a[3], a[4], a[5], col, suck, { wave: 0.35, side: a[6] || 1 });
  // mantle
  const B = makeBody({ x1: mx, x0: mx - mantleL, y: hy - 1, amp: 0.6, k: 0.5, prof: [[0, 0.5, 0.5], [0.05, 3, 3], [0.3, 7.8, 7.8], [0.75, 9.6, 9.6], [1, 8.4, 8.4]], nose: 0.02, scaleH: () => 1 - 0.06 * pulse }, ph);
  // fins at mantle tip
  for (const s of [-1, 1]) {
    finAlong(ctx, B, ph, { u0: 0.0, u1: 0.32, side: s, len: (t) => 9 * sin(PI * Math.pow(t, 0.7)) + 0.5, ang: [0.6, 1.5], n: 10, rip: 0.3, wk: 1, w: 1, off: s, col: o.finCol || col, a: 0.85, edgeA: 0.3 });
  }
  bodyFill(ctx, B, ph, {
    cols: [[-1, dark], [-0.5, col], [-0.2, light], [0.3, col], [1, dark]],
    pattern: o.pattern || ((c) => {
      spots(c, B, 6, 90, 0, 1, -1, 1, 0.3, 0.8, dark, 0.35);
      spots(c, B, 7, 40, 0, 1, -1, 1, 0.2, 0.5, light, 0.4);
    }),
    glow: o.glow,
  });
  // head
  ell(ctx, hx + 2, hy, 6.5, 6);
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return; }
  ctx.fillStyle = radg(ctx, hx + 2, hy - 2, 1, 8, [[0, light], [1, col]]);
  ctx.fill();
  eye(ctx, hx + 2.5, hy - 0.5, o.eyeR || 3.6, o.iris || '#d8c070', { ring: 0.6, ...(o.eyeO || {}) });
}
S.giant_squid = (ctx, ph) => squid(ctx, ph, {
  col: '#a8382a', dark: '#6a1c14', light: '#d86a50', suck: '#f4c0a8',
  arms: {
    far: [[-1, -0.25, 38, 0.5, 0.6, 2.6], [1, 0.18, 40, 1.6, -0.5, 2.6], [-2, -0.5, 32, 2.6, 0.9, 2.4]],
    near: [[0, -0.12, 44, 1.0, 0.9, 3.4], [2, 0.32, 40, 2.0, -0.9, 3.4, -1], [1, 0.04, 46, 3.1, 0.3, 3.4]],
  },
  tent: [[-1, 58, -0.14, 0.4, 0.35], [1, 56, 0.12, 2.0, -0.4]],
});

// 37 · Dragonfish ----------------------------------------------------------
S.dragonfish = fish({
  body: { x1: 44, x0: -28, prof: [[0, 3, 4], [0.06, 5.6, 7], [0.2, 6.6, 7.2], [0.6, 6, 5.6], [0.9, 3, 2.6], [1, 2.6, 2.2]], amp: 3, k: 1.0, nose: 0.05, pow: 1.6 },
  cols: [[-1, '#050608'], [-0.6, '#0e1118'], [-0.3, '#1c2230'], [-0.15, '#2a3244'], [0.2, '#141820'], [1, '#08090c']],
  fin: { col: '#1a1e28', a: 0.75, ray: '#4a5470', rayA: 0.3 },
  caudal: { type: 'fork', len: 12, up: 0.6 },
  fins: [
    { u0: 0.78, u1: 0.9, len: LEN.round(6, 0.5), ang: [0.9, 0.4], n: 7 },
    { u0: 0.74, u1: 0.9, side: 1, len: LEN.round(6.5, 0.5), ang: [0.9, 0.4], n: 8 },
  ],
  post: (ctx, B, ph) => {
    // photophore rows
    const tw = (i) => 0.65 + 0.35 * sin(TAU * ph * 2 + i * 0.9);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const u = 0.12 + i * 0.032, p = B.P(u, 0.62), q = B.P(u + 0.016, 0.85);
      dot(ctx, p[0], p[1], 0.9, `rgba(80,180,255,${0.35 * tw(i)})`);
      dot(ctx, p[0], p[1], 0.38, `rgba(190,235,255,${tw(i)})`);
      if (i < 20) dot(ctx, q[0], q[1], 0.3, `rgba(170,120,255,${0.8 * tw(i + 3)})`);
    }
    ctx.restore();
    scaleTex(ctx, B, { s: 2.2, a: 0.25, col: '#3a4a6a', w: 0.3 });
  },
  rim: '#000000',
  edge: '#3a4660',
  head: (ctx, B, ph) => {
    if (SIL) return;
    const open = 0.6 + 0.4 * sin(TAU * ph);
    // gaping jaw
    const a = B.P(0.0, 0.0), b = B.P(0.14, 0.15), c = B.P(0.05, 0.5 + 0.5 * open);
    ctx.beginPath(); ctx.moveTo(a[0] + 0.5, a[1]); ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]); ctx.closePath();
    ctx.fillStyle = '#000000'; ctx.fill();
    teeth(ctx, [[a[0], a[1]], B.P(0.05, 0.05), B.P(0.12, 0.12)], 5, 2.8, 1, 'rgba(220,235,255,0.9)', { vary: true, rake: -0.6 });
    teeth(ctx, [B.P(0.02, 0.3 + 0.5 * open), B.P(0.07, 0.38 + 0.4 * open), b], 4, 2.2, -1, 'rgba(220,235,255,0.9)', { vary: true });
    // postorbital photophore
    const p = B.P(0.11, -0.25);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    aura(ctx, p[0], p[1], 3.5, '#ff4060', 0.6);
    dot(ctx, p[0], p[1], 0.9, '#ffb0c0');
    ctx.restore();
  },
  over: (ctx, B, ph) => {
    // chin barbel with glowing lure
    const p = B.P(0.06, 0.95);
    const P = chain(p[0], p[1], 20, 12, (t) => PI * 0.55 + 1.6 * t + 0.4 * t * sin(TAU * ph - t * 3));
    ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]);
    for (const q of P) ctx.lineTo(q[0], q[1]);
    ctx.strokeStyle = SIL ? '#000' : 'rgba(40,46,60,0.9)'; ctx.lineWidth = 0.55; ctx.stroke();
    const e = P[P.length - 1];
    if (SIL) { dot(ctx, e[0], e[1], 1.2, '#000'); return; }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    aura(ctx, e[0], e[1], 5 + sin(TAU * ph * 2), '#ff5aa0', 0.55);
    dot(ctx, e[0], e[1], 1.1, '#ffd0e8');
    ctx.restore();
  },
  eye: { u: 0.07, v: -0.35, r: 1.7, iris: '#3a5a8a' },
});

// 38 · Anglerfish ----------------------------------------------------------
S.anglerfish = fish({
  body: { x1: 34, x0: -14, prof: [[0, 9, 12], [0.08, 14, 16], [0.3, 17, 17], [0.6, 13, 12], [0.9, 5.4, 4.6], [1, 4.4, 3.8]], amp: 1.2, k: 0.7, nose: 0.1, scaleH: (ph) => 1 + 0.02 * sin(TAU * ph) },
  cols: [[-1, '#16110e'], [-0.7, '#2c231c'], [-0.35, '#463a30'], [0, '#3e332a'], [0.5, '#2e2620'], [1, '#14100c']],
  fin: { col: '#3a3028', a: 0.7, ray: '#120e0a', tip: '#5a4a3c' },
  caudal: { type: 'round', len: 12, up: 0.7, ub: 0.9 },
  fins: [
    { u0: 0.66, u1: 0.84, len: LEN.round(6, 0.5), ang: [0.9, 0.4], n: 7 },
    { u0: 0.68, u1: 0.84, side: 1, len: LEN.round(5, 0.5), ang: [0.9, 0.4], n: 6 },
  ],
  front: [{ u: 0.42, v: 0.4, len: 8, ang: 0.4, spread: 0.7, w: 2, flut: 0.3 }],
  pattern: (ctx, B) => {
    spots(ctx, B, 3, 80, 0.05, 0.95, -1, 1, 0.3, 0.9, '#5a4a3c', 0.4);
    spots(ctx, B, 4, 50, 0.05, 0.95, -1, 1, 0.3, 0.7, '#0c0806', 0.35);
  },
  rim: '#000000',
  edge: '#6a5a4c',
  head: (ctx, B, ph) => {
    if (SIL) return;
    const open = 0.5 + 0.5 * sin(TAU * ph);
    // cavernous mouth: upper jaw edge → lower jaw edge
    const up = [B.P(0.005, -0.05), B.P(0.08, 0.0), B.P(0.2, 0.1)];
    const lo = [B.P(-0.02, 0.35 + 0.15 * open), B.P(0.08, 0.5 + 0.1 * open), B.P(0.2, 0.25)];
    ctx.beginPath();
    ctx.moveTo(up[0][0], up[0][1]); ctx.quadraticCurveTo(up[1][0], up[1][1], up[2][0], up[2][1]);
    ctx.quadraticCurveTo(lo[1][0], lo[1][1], lo[0][0], lo[0][1]);
    ctx.closePath();
    ctx.fillStyle = '#080404'; ctx.fill();
    teeth(ctx, up, 8, 3.2, 1, 'rgba(235,230,215,0.95)', { vary: true, rake: -0.5 });
    teeth(ctx, [lo[0], lo[1], lo[2]], 7, 3.8, -1, 'rgba(235,230,215,0.95)', { vary: true, rake: -0.8 });
  },
  over: (ctx, B, ph) => {
    // illicium + esca
    const p = B.P(0.08, -0.95), f = B.fr(0.08);
    const s = sin(TAU * ph);
    const ex = p[0] + 10 + 1.2 * s, ey = p[1] - 6 + 1.5 * cos(TAU * ph);
    ctx.beginPath(); ctx.moveTo(p[0], p[1]);
    ctx.quadraticCurveTo(p[0] + 2, p[1] - 12, ex, ey);
    ctx.strokeStyle = SIL ? '#000' : 'rgba(80,66,52,0.95)'; ctx.lineWidth = 0.8; ctx.stroke();
    void f;
    if (SIL) { dot(ctx, ex, ey, 1.8, '#000'); return; }
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = 0.75 + 0.25 * sin(TAU * ph * 2);
    aura(ctx, ex, ey, 9, '#7af0ff', 0.55 * g);
    dot(ctx, ex, ey, 1.9, `rgba(200,255,255,${g})`);
    ctx.restore();
  },
  eye: { u: 0.17, v: -0.55, r: 1.4, iris: '#8a7a50' },
});

// 39 · Ghost shark (chimaera) ----------------------------------------------
S.ghost_shark = fish({
  body: { x1: 40, x0: -46, prof: [[0, 3.2, 3.6], [0.05, 7, 6.4], [0.16, 10.5, 8.6], [0.32, 9.6, 7.6], [0.55, 4.4, 3.6], [0.8, 1.4, 1.2], [1, 0.25, 0.25]], amp: 4, k: 1.0, pow: 1.5, nose: 0.06, n: 44 },
  cols: [[-1, '#6a6a86'], [-0.7, '#9a9ab4'], [-0.4, '#c4c4d6'], [-0.2, '#e0e2ee'], [0.2, '#d4d6e4'], [0.7, '#eeeef4'], [1, '#a4a4b8']],
  fin: { col: '#b8b8d0', a: 0.5, ray: '#6a6a86', rayA: 0.3, tip: '#e8e8f4' },
  fins: [
    { u0: 0.14, u1: 0.22, len: LEN.tri(14, 0.05, 0.2, 0.9), ang: [1.25, 0.35], n: 6, sharp: true },
    { u0: 0.26, u1: 0.62, len: LEN.round(3.6, 0.6), ang: [1.0, 0.6], n: 16, rip: 0.2, wk: 2 },
    { u0: 0.5, u1: 0.9, side: 1, len: LEN.round(2.6, 0.6), ang: [1.0, 0.6], n: 12, rip: 0.2, wk: 2 },
  ],
  far: [{ u: 0.17, v: 0.6, len: 18, ang: 0.4, spread: 0.6, w: 1, flut: 0.4, fore: 0.35, lenF: (t) => 1 - 0.6 * t }],
  front: [{ u: 0.17, v: 0.65, len: 20, ang: 0.55, spread: 0.65, w: 1, flut: 0.45, fore: 0.35, off: 0.6, lenF: (t) => 1 - 0.6 * t, a: 0.55 }],
  pattern: (ctx, B) => {
    bodyLine(ctx, B, 0.03, 0.75, (u) => -0.2 + 0.12 * sin(u * 40), '#5a5a80', 0.5, 0.45, 40);
    bodyLine(ctx, B, 0.02, 0.14, (u) => 0.35 + 0.1 * sin(u * 60), '#5a5a80', 0.45, 0.4, 16);
    spots(ctx, B, 4, 20, 0.15, 0.6, -0.8, 0.2, 0.4, 0.9, '#8a8aa8', 0.3);
  },
  glow: ['#c0d0ff', 3],
  gill: { u: 0.12, v0: -0.3, v1: 0.6, a: 0.25 },
  mouth: { u0: 0.02, v0: 0.6, u1: 0.06, v1: 0.75, a: 0.4 },
  eye: { u: 0.075, v: -0.3, r: 3.2, iris: '#38e0b0', glintA: 1 },
});

// --- Prehistoric ----------------------------------------------------------

// 40 · Dunkleosteus --------------------------------------------------------
S.dunkleosteus = fish({
  body: { x1: 40, x0: -28, prof: [[0, 9, 9], [0.06, 13, 13], [0.24, 16.5, 15.5], [0.5, 13.5, 11.5], [0.8, 6.5, 5.5], [1, 3.6, 3.2]], amp: 2.2, k: 0.85, nose: 0.06 },
  cols: cs('#2e343a', '#5c646c', '#b4b0a4', { sheen: '#7c848a', mid: 0.3 }),
  fin: { col: '#4a5058', a: 0.92, tip: '#3a4048', edgeA: 0.3, tipA: 0.9 },
  caudal: { type: 'shark', len: 22, up: 0.9, dn: 0.75, ub: 0.96, h: 0.7, sharp: true },
  fins: [
    { u0: 0.4, u1: 0.52, len: LEN.tri(8, 0.15, 0.2, 0.6), ang: [1.2, 0.4], n: 6, sharp: true },
    { u0: 0.62, u1: 0.7, side: 1, len: LEN.tri(5, 0.15, 0.2, 0.6), ang: [1.0, 0.4], n: 5, sharp: true },
  ],
  front: [{ u: 0.36, v: 0.7, len: 12, ang: 0.8, spread: 0.3, lenF: (t) => 1 - 0.7 * t, w: 1, flut: 0.12, sharp: true }],
  pattern: (ctx, B) => {
    spots(ctx, B, 6, 40, 0.35, 1, -1, 0.2, 0.4, 1.1, '#20262c', 0.35);
  },
  head: (ctx, B, ph) => {
    // bony armour: thoracic ring, head shield and a hinged lower jaw plate
    const open = 0.5 + 0.5 * sin(TAU * ph - 0.5);
    const plate = (uv, c0, c1, c2) => {
      smoothClosed(ctx, uv.map(([u, v]) => B.P(u, v)));
      if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return; }
      const a = B.P(0.15, -1.1), b = B.P(0.15, 1.1);
      ctx.fillStyle = lin(ctx, a[0], a[1], b[0], b[1], [[0, c0], [0.45, c1], [1, c2]]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(36,28,18,0.55)'; ctx.lineWidth = 0.5; ctx.stroke();
    };
    const clipBody = (fn) => { ctx.save(); if (!SIL) { B.outline(ctx); ctx.clip(); } fn(); ctx.restore(); };
    // thoracic ring behind the head
    clipBody(() => plate([[0.25, -1.08], [0.33, -1.08], [0.38, -0.5], [0.385, 0.3], [0.35, 1.08], [0.27, 1.08], [0.29, 0.3], [0.29, -0.5]], '#78705e', '#5c5646', '#3e3a30'));
    // lower jaw plate (opens and closes)
    ctx.save();
    const hinge = B.P(0.21, 0.35);
    ctx.translate(hinge[0], hinge[1]); ctx.rotate(0.24 * open); ctx.translate(-hinge[0], -hinge[1]);
    plate([[-0.012, 0.36], [0.1, 0.33], [0.22, 0.36], [0.23, 0.7], [0.15, 1.06], [0.03, 1.02], [-0.01, 0.7]], '#8a806a', '#6a6250', '#46402f');
    if (!SIL) { // upward bony fang at the jaw tip
      const t = B.P(-0.005, 0.38), t2 = B.P(0.035, 0.36);
      ctx.beginPath(); ctx.moveTo(t[0], t[1]); ctx.lineTo(t[0] + 0.6, t[1] - 3.2); ctx.lineTo(t2[0], t2[1]); ctx.closePath();
      ctx.fillStyle = '#e8dcc0'; ctx.fill();
    }
    ctx.restore();
    if (!SIL) { // dark gape
      const a = B.P(0.0, 0.3), b = B.P(0.2, 0.33), c = B.P(0.02, 0.4 + 0.6 * open);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath();
      ctx.fillStyle = '#160c08'; ctx.fill();
    }
    // head shield
    clipBody(() => plate([[-0.03, 0.0], [-0.02, -0.7], [0.04, -1.2], [0.16, -1.2], [0.27, -1.15], [0.31, -0.55], [0.3, -0.05], [0.24, 0.3], [0.12, 0.34], [0.01, 0.31]], '#8e8874', '#6c6858', '#4a483c'));
    if (SIL) return;
    // shearing blade at the front of the upper jaw
    const f1 = B.P(0.0, 0.28), f2 = B.P(0.06, 0.32);
    ctx.beginPath(); ctx.moveTo(f1[0] + 0.8, f1[1] - 0.6); ctx.lineTo(f1[0] + 0.2, f1[1] + 3.2); ctx.lineTo(f2[0], f2[1]); ctx.closePath();
    ctx.fillStyle = '#ece2c8'; ctx.fill();
    // sutures between the skull plates + pitted bone texture
    bodyLine(ctx, B, 0.17, 0.2, (u) => -1.0 + (u - 0.17) * 25, '#3a2c18', 0.45, 0.45, 4);
    bodyLine(ctx, B, 0.05, 0.29, (u) => -0.42 + 0.2 * sin(u * 20), '#3a2c18', 0.35, 0.45, 8);
    const r = rng(9);
    ctx.beginPath();
    for (let i = 0; i < 90; i++) {
      const u = r() * 0.3, v = -0.95 + r() * 1.2, p = B.P(u, v), rr = 0.22 + r() * 0.25;
      ctx.moveTo(p[0] + rr, p[1]); ctx.arc(p[0], p[1], rr, 0, TAU);
    }
    ctx.fillStyle = 'rgba(40,32,20,0.4)'; ctx.fill();
    const hl = B.P(0.12, -0.8);
    ctx.fillStyle = radg(ctx, hl[0], hl[1], 0, 9, [[0, 'rgba(255,240,210,0.22)'], [1, 'rgba(255,240,210,0)']]);
    ctx.fillRect(hl[0] - 9, hl[1] - 9, 18, 18);
  },
  eye: { u: 0.11, v: -0.45, r: 2.2, iris: '#c09040', ring: 0.7 },
});

// 41 · Helicoprion ---------------------------------------------------------
S.helicoprion = fish(sharkSpec({
  body: { x1: 42, x0: -22, prof: [[0, 4, 4], [0.06, 8, 8], [0.25, 12.5, 11], [0.5, 10.5, 9], [0.85, 4, 3.4], [1, 2.6, 2.2]], amp: 1.8, k: 0.85, nose: 0.07 },
  cols: cs('#3a3c2c', '#7a7a5c', '#dcd6bc', { sheen: '#9a9a78', mid: 0.25 }),
  finCol: '#5c5e46', d1h: 11, tail: 22, pec: 14,
  pattern: (ctx, B) => {
    for (let i = 0; i < 8; i++) bar(ctx, B, 0.3 + i * 0.08, 0.035, '#2a2c1e', 0.22, { v0: -1.2, v1: 0 });
    spots(ctx, B, 3, 30, 0.2, 0.9, -0.8, 0.1, 0.3, 0.6, '#c8c49a', 0.3);
  },
  mouth: { u0: 0.02, v0: 0.45, u1: 0.12, v1: 0.5, bend: 0.1, a: 0.6 },
  head: (ctx, B, ph) => {
    // tooth whorl on the lower jaw (log spiral of serrated teeth)
    const c = B.P(0.075, 0.92), f = B.fr(0.075);
    const rot = Math.atan2(-f.ty, -f.tx);
    ctx.save();
    ctx.translate(c[0], c[1]);
    ctx.rotate(rot + 0.05 * sin(TAU * ph));
    // jaw cartilage holding the whorl
    ell(ctx, 0.5, 0.2, 8.4, 6.2);
    ctx.fillStyle = SIL ? '#000' : radg(ctx, -1, -1.5, 0, 9, [[0, '#7c7a5e'], [1, '#4a4a36']]);
    ctx.fill();
    if (SIL) { ctx.restore(); return; }
    ctx.beginPath();
    for (let i = 0; i < 26; i++) {
      const th = -0.6 - i * 0.42, r = 7.6 * Math.exp(-0.075 * i);
      const x = cos(th) * r, y = sin(th) * r * 0.95 + 0.4;
      const nx = cos(th), ny = sin(th), s = 1.25 * Math.exp(-0.06 * i) + 0.35;
      ctx.moveTo(x - ny * s * 0.6, y + nx * s * 0.6);
      ctx.lineTo(x + nx * s * 1.4, y + ny * s * 1.4);
      ctx.lineTo(x + ny * s * 0.6, y - nx * s * 0.6);
    }
    ctx.fillStyle = '#efe6cc'; ctx.fill();
    ctx.strokeStyle = 'rgba(80,60,30,0.5)'; ctx.lineWidth = 0.2; ctx.stroke();
    // spiral line
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) { const th = -0.6 - i * 0.18, r = 6.6 * Math.exp(-0.032 * i); const x = cos(th) * r, y = sin(th) * r * 0.95 + 0.4; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.strokeStyle = 'rgba(90,70,40,0.6)'; ctx.lineWidth = 0.35; ctx.stroke();
    ctx.restore();
  },
  eye: { u: 0.1, v: -0.3, r: 1.8, iris: '#a09050', ring: 0.4 },
}));

// 42 · Xiphactinus ---------------------------------------------------------
S.xiphactinus = fish({
  body: { x1: 42, x0: -28, prof: [[0, 6.5, 8], [0.08, 10, 11], [0.3, 11.5, 10.5], [0.62, 9, 8], [0.9, 4, 3.6], [1, 3.4, 3]], amp: 2, k: 0.85, nose: 0.08 },
  cols: [[-1, '#262a24'], [-0.75, '#3e4436'], [-0.45, '#6a6e58'], [-0.25, '#a8a888'], [0, '#9a9478'], [0.35, '#c8c2a4'], [0.75, '#e6e2d0'], [1, '#a8a490']],
  fin: { col: '#5a5a48', a: 0.75, ray: '#24241a', tip: '#7a7a62' },
  caudal: { type: 'deep', len: 22, up: 0.68, n: 16 },
  fins: [
    { u0: 0.48, u1: 0.6, len: LEN.tri(9, 0.1), ang: [1.2, 0.5], n: 8 },
    { u0: 0.7, u1: 0.84, side: 1, len: LEN.tri(6, 0.1), ang: [1.0, 0.4], n: 8 },
  ],
  front: [{ u: 0.2, v: 0.85, len: 16, ang: 0.45, spread: 0.3, w: 1, flut: 0.12, lenF: (t) => 1 - 0.65 * t, sharp: true }, { u: 0.5, v: 0.92, len: 6, ang: 0.6, n: 5, w: 1, off: 2 }],
  scales: { s: 2.0, a: 0.14, hi: '#f0e8c8', hiA: 0.12 },
  lateral: { v: -0.05, a: 0.25 },
  head: (ctx, B, ph) => {
    // bulldog jaw: the lower jaw juts forward and up past the snout, fanged
    const open = 0.5 + 0.5 * sin(TAU * ph);
    const tip = B.P(0.0, 0.0), f = B.fr(0.0);
    const fx = -f.tx, fy = -f.ty;               // forward
    const jt = [tip[0] + fx * 4.6 - f.nx * (3.2 - 1.8 * open), tip[1] + fy * 4.6 - f.ny * (3.2 - 1.8 * open)];
    const corner = B.P(0.14, 0.2), throat = B.P(0.12, 1.0), chin = B.P(0.0, 0.95);
    if (!SIL) { // gape
      ctx.beginPath(); ctx.moveTo(tip[0], tip[1]); ctx.lineTo(corner[0], corner[1]); ctx.lineTo(jt[0], jt[1]); ctx.closePath();
      ctx.fillStyle = '#1a0c08'; ctx.fill();
      teeth(ctx, [[tip[0] - 0.4, tip[1] + 0.3], B.P(0.06, 0.12), corner], 5, 2.4, 1, '#f2ecd8', { vary: true, rake: -0.3 });
    }
    ctx.beginPath();
    ctx.moveTo(jt[0], jt[1]);
    ctx.quadraticCurveTo(lerp(jt[0], corner[0], 0.5), lerp(jt[1], corner[1], 0.5) + 1.5 * open, corner[0], corner[1]);
    ctx.lineTo(throat[0], throat[1]);
    ctx.quadraticCurveTo(chin[0] + 2, chin[1] + 1, jt[0] - 0.5, jt[1] + 1.2);
    ctx.closePath();
    ctx.fillStyle = SIL ? '#000' : lin(ctx, 0, jt[1] - 2, 0, throat[1], [[0, '#9a9478'], [0.5, '#c8c2a4'], [1, '#a8a490']]);
    ctx.fill();
    if (SIL) return;
    ctx.strokeStyle = 'rgba(40,36,24,0.45)'; ctx.lineWidth = 0.45; ctx.stroke();
    teeth(ctx, [[jt[0] - 0.3, jt[1] + 0.2], [lerp(jt[0], corner[0], 0.5), lerp(jt[1], corner[1], 0.5) + 1.3 * open], corner], 5, 2.8, -1, '#f2ecd8', { vary: true, rake: 0.5 });
  },
  gill: { u: 0.2 },
  eye: { u: 0.085, v: -0.4, r: 2.3, iris: '#c8a050' },
});

// 43 · Leedsichthys --------------------------------------------------------
S.leedsichthys = fish({
  body: { x1: 44, x0: -26, prof: [[0, 6, 7], [0.06, 10, 11.5], [0.24, 14.5, 13.5], [0.55, 11.5, 10.5], [0.86, 5.2, 4.4], [1, 3.6, 3.2]], amp: 1.6, k: 0.75, nose: 0.05 },
  cols: cs('#2a3028', '#5e685a', '#c8c8b4', { sheen: '#7e8a78', mid: 0.25 }),
  fin: { col: '#4a5244', a: 0.75, ray: '#1e241a', tip: '#6a7262' },
  caudal: { type: 'deep', len: 22, up: 0.7, n: 16 },
  fins: [
    { u0: 0.42, u1: 0.56, len: LEN.tri(7, 0.15), ang: [1.2, 0.5], n: 8 },
    { u0: 0.7, u1: 0.84, side: 1, len: LEN.tri(5, 0.15), ang: [1.0, 0.4], n: 7 },
  ],
  front: [{ u: 0.3, v: 0.75, len: 16, ang: 0.5, spread: 0.3, w: 1, flut: 0.12, lenF: (t) => 1 - 0.6 * t }],
  scales: { s: 2.6, a: 0.14 },
  pattern: (ctx, B) => {
    ctx.fillStyle = 'rgba(30,36,28,0.25)';
    const r = rng(43);
    for (let i = 0; i < 14; i++) { blob(ctx, B, 0.2 + r() * 0.75, -0.9 + r() * 0.9, 0.03, 0.15, i + 50, 0.4, 8); ctx.fill(); }
  },
  head: (ctx, B, ph) => {
    if (SIL) return;
    // enormous gaping filter mouth with gill rakers
    const open = 0.75 + 0.25 * sin(TAU * ph);
    const up = B.P(0.012, -0.15), back = B.P(0.19, 0.18), low = B.P(0.03, 0.55 + 0.75 * open), mid = B.P(0.1, -0.02);
    const mouth = () => {
      ctx.beginPath(); ctx.moveTo(up[0], up[1]); ctx.quadraticCurveTo(mid[0], mid[1], back[0], back[1]);
      ctx.lineTo(low[0], low[1]); ctx.quadraticCurveTo(low[0] - 1, lerp(low[1], up[1], 0.5), up[0], up[1]); ctx.closePath();
    };
    mouth();
    ctx.fillStyle = radg(ctx, up[0], lerp(up[1], low[1], 0.5), 0, 14, [[0, '#4a1e18'], [1, '#120806']]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,190,170,0.5)'; ctx.lineWidth = 0.6; ctx.stroke();
    ctx.save(); mouth(); ctx.clip();
    ctx.beginPath();
    for (let i = 0; i < 12; i++) {
      const t = 0.2 + i * 0.065, a = [lerp(up[0], back[0], t), lerp(up[1], back[1], t)], b = [lerp(low[0], back[0], t), lerp(low[1], back[1], t)];
      ctx.moveTo(a[0] - 1, a[1] - 1); ctx.lineTo(b[0] - 1.5, b[1] + 1);
    }
    ctx.strokeStyle = 'rgba(220,190,170,0.45)'; ctx.lineWidth = 0.4; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.moveTo(up[0], up[1]); ctx.quadraticCurveTo(mid[0], mid[1], back[0], back[1]); ctx.lineTo(low[0], low[1]);
    ctx.strokeStyle = 'rgba(230,220,200,0.45)'; ctx.lineWidth = 0.55; ctx.stroke();
  },
  gill: { u: 0.22, v0: -0.8, v1: 0.9, bulge: 0.05 },
  eye: { u: 0.1, v: -0.5, r: 1.4, iris: '#a09060', ring: 0.4 },
});

// 44 · Ichthyosaurus -------------------------------------------------------
S.ichthyosaurus = fish({
  body: { x1: 47, x0: -22, prof: [[0, 0.8, 0.9], [0.08, 2, 2.3], [0.15, 6, 5], [0.24, 10, 9], [0.42, 12, 12], [0.7, 7, 6.5], [0.94, 2.6, 2.3], [1, 2.2, 2]], amp: 1.8, k: 0.8, nose: 0.02, pow: 2.2 },
  cols: [[-1, '#1c2630'], [-0.75, '#2e3c48'], [-0.4, '#4c5c68'], [-0.2, '#6a7a86'], [0.15, '#5e6c76'], [0.4, '#c8c8be'], [0.8, '#e2e0d6'], [1, '#a8a69c']],
  fin: { col: '#36444e', a: 0.95, tip: '#2c3842', edgeA: 0.3, tipA: 0.95 },
  caudal: { type: 'lunate', len: 22, up: 0.95, dn: 1.05, n: 14, ub: 0.98, h: 0.75 },
  fins: [{ u0: 0.38, u1: 0.5, len: LEN.tri(10, 0.2, 0.15, 0.5), ang: [1.2, 0.35], n: 7, sharp: true }],
  mid: (ctx, B, ph) => {
    const p = B.P(0.66, 0.8), q = B.P(0.3, 0.75);
    paddle(ctx, q[0] + 1, q[1] - 1, B.ang(0.3) - 0.7 + 0.35 * sin(TAU * ph + 1.6), 13, 4.5, '#2c3842');
    paddle(ctx, p[0], p[1], B.ang(0.66) - 0.6 + 0.3 * sin(TAU * ph + 3), 8, 3.2, '#2c3842');
  },
  over: (ctx, B, ph) => {
    const q = B.P(0.3, 0.8);
    paddle(ctx, q[0], q[1], B.ang(0.3) - 0.85 + 0.35 * sin(TAU * ph + 0.3), 14, 5, '#3c4a56');
  },
  pattern: (ctx, B) => spots(ctx, B, 44, 40, 0.15, 0.9, -1, 0, 0.3, 0.6, '#1a242c', 0.25),
  head: (ctx, B, ph) => {
    if (SIL) return;
    const open = 0.5 + 0.5 * sin(TAU * ph);
    const a = B.P(0.0, 0.0), b = B.P(0.17, 0.25);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    ctx.strokeStyle = 'rgba(20,26,30,0.7)'; ctx.lineWidth = 0.5; ctx.stroke();
    teeth(ctx, [B.P(0.012, -0.05), B.P(0.07, 0.0), B.P(0.15, 0.15)], 10, 1.0, 1, '#f2eee0');
    teeth(ctx, [B.P(0.015, 0.25 + 0.2 * open), B.P(0.08, 0.28 + 0.1 * open), B.P(0.15, 0.3)], 9, 0.9, -1, '#f2eee0');
  },
  eye: { u: 0.17, v: -0.3, r: 3.6, iris: '#b89848', ring: 0.8, sclera: '#6a6050' },
});

// 45 · Plesiosaurus --------------------------------------------------------
function reptileHead(ctx, x, y, ang, L, H, o) {
  const { top, bot, jaw = 0.15, eyeR = H * 0.22, iris = '#c8a040', teethN = 7, eyeO = {} } = o;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  const fill = (c0, c1) => (SIL ? '#000' : lin(ctx, 0, -H, 0, H, [[0, c0], [1, c1]]));
  // lower jaw
  ctx.save();
  ctx.translate(L * 0.2, H * 0.2);
  ctx.rotate(jaw);
  ctx.beginPath();
  ctx.moveTo(-L * 0.12, -H * 0.05);
  ctx.lineTo(L * 0.76, -H * 0.04);
  ctx.quadraticCurveTo(L * 0.8, H * 0.22, L * 0.6, H * 0.32);
  ctx.quadraticCurveTo(L * 0.2, H * 0.62, -L * 0.2, H * 0.52);
  ctx.closePath();
  ctx.fillStyle = fill(bot, dk(bot, 0.25));
  ctx.fill();
  if (!SIL) {
    teeth(ctx, [[L * 0.1, -H * 0.04], [L * 0.72, -H * 0.04]], teethN, H * 0.22, -1, '#f2ecd8', { vary: true });
  }
  ctx.restore();
  // mouth interior
  if (!SIL) {
    ctx.beginPath();
    ctx.moveTo(L * 0.08, H * 0.18);
    ctx.lineTo(L * 0.98, H * 0.15);
    ctx.lineTo(L * 0.2 + cos(jaw) * L * 0.76, H * 0.16 + sin(jaw) * L * 0.76);
    ctx.closePath();
    ctx.fillStyle = '#3a1210'; ctx.fill();
  }
  // upper head
  ctx.beginPath();
  ctx.moveTo(-L * 0.08, -H * 0.85);
  ctx.quadraticCurveTo(L * 0.25, -H * 1.12, L * 0.5, -H * 0.82);
  ctx.quadraticCurveTo(L * 0.85, -H * 0.55, L * 1.0, -H * 0.12);
  ctx.quadraticCurveTo(L * 1.04, H * 0.14, L * 0.92, H * 0.17);
  ctx.lineTo(L * 0.12, H * 0.22);
  ctx.quadraticCurveTo(-L * 0.05, H * 0.5, -L * 0.15, H * 0.3);
  ctx.closePath();
  ctx.fillStyle = fill(top, mix(top, bot, 0.6));
  if (o.glow && !SIL) glowOn(ctx, o.glow, 4);
  ctx.fill();
  glowOff(ctx);
  if (!SIL) {
    ctx.strokeStyle = rgba(dk(top, 0.5), 0.4); ctx.lineWidth = 0.4; ctx.stroke();
    teeth(ctx, [[L * 0.18, H * 0.21], [L * 0.92, H * 0.17]], teethN + 1, H * 0.22, 1, '#f2ecd8', { vary: true });
    // brow ridge + nostril
    ctx.beginPath(); ctx.moveTo(L * 0.3, -H * 0.82); ctx.quadraticCurveTo(L * 0.45, -H * 0.95, L * 0.6, -H * 0.66);
    ctx.strokeStyle = rgba(dk(top, 0.5), 0.5); ctx.lineWidth = 0.5; ctx.stroke();
    ell(ctx, L * 0.9, -H * 0.24, L * 0.025, H * 0.06, -0.4);
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill();
    if (o.scales) {
      ctx.beginPath();
      const r = rng(5);
      for (let i = 0; i < 30; i++) { const px = r() * L * 0.8, py = -H * 0.8 + r() * H * 0.8, rr = H * 0.06; ctx.moveTo(px + rr, py); ctx.arc(px, py, rr, 0, TAU); }
      ctx.fillStyle = rgba(o.scales, 0.3); ctx.fill();
    }
    eye(ctx, L * 0.42, -H * 0.45, eyeR, iris, eyeO);
  }
  if (o.extra) o.extra(ctx, L, H);
  ctx.restore();
}

function neck(ctx, pts, w0, w1, top, bot, o = {}) {
  ribbon(ctx, pts, (t) => lerp(w0, w1, t));
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return; }
  const a = pts[0], b = pts[pts.length - 1];
  ctx.fillStyle = lin(ctx, a[0], a[1] - w0, a[0] + 3, a[1] + w0 * 2, [[0, top], [1, bot]]);
  if (o.glow) glowOn(ctx, o.glow, 4);
  ctx.fill();
  glowOff(ctx);
  ctx.save();
  ctx.clip();
  // belly side lighter + scale bands
  const m = pts.length;
  ctx.beginPath();
  for (let i = 1; i < m - 1; i += 1) {
    const p = pts[i], q = pts[i + 1];
    let tx = q[0] - p[0], ty = q[1] - p[1];
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const hw = lerp(w0, w1, i / (m - 1));
    ctx.moveTo(p[0] - ty * hw * 1.2, p[1] + tx * hw * 1.2);
    ctx.lineTo(p[0] + ty * hw * 0.2, p[1] - tx * hw * 0.2);
  }
  ctx.strokeStyle = rgba(o.band || '#000000', o.bandA ?? 0.12); ctx.lineWidth = 0.5; ctx.stroke();
  if (o.spots) {
    const r = rng(o.seed || 3);
    ctx.beginPath();
    for (let i = 0; i < m * 2; i++) {
      const j = Math.floor(r() * (m - 1)), p = pts[j], rr = 0.3 + r() * 0.4;
      const off = (r() - 0.5) * lerp(w0, w1, j / (m - 1)) * 1.6;
      ctx.moveTo(p[0] + rr, p[1] + off); ctx.arc(p[0], p[1] + off, rr, 0, TAU);
    }
    ctx.fillStyle = rgba(o.spots, 0.4); ctx.fill();
  }
  ctx.restore();
  ribbon(ctx, pts, (t) => lerp(w0, w1, t));
  ctx.strokeStyle = rgba(dk(top, 0.4), 0.4); ctx.lineWidth = 0.4; ctx.stroke();
}

S.plesiosaurus = (ctx, ph) => {
  const w = TAU * ph;
  const top = '#5a5a3c', bot = '#c8bc96';
  const cols = [[-1, '#30301e'], [-0.7, '#4a4a30'], [-0.35, '#6e6a48'], [-0.15, '#86805a'], [0.2, '#7a7452'], [0.5, '#bcb08a'], [0.85, '#d2c8a4'], [1, '#9a9070']];
  const B = makeBody({ x1: 14, x0: -30, y: 8, amp: 1.6, k: 0.7, head: 0.2, nose: 0.2, prof: [[0, 7, 7], [0.18, 11, 11], [0.45, 12, 11], [0.72, 6, 5], [1, 0.6, 0.6]], n: 30 }, ph);
  // far flippers
  const f1 = B.P(0.2, 0.6), f2 = B.P(0.62, 0.6);
  paddle(ctx, f1[0] + 2, f1[1] - 2, 2.2 + 0.45 * sin(w + 1.4), 17, 5.5, '#3a3a26');
  paddle(ctx, f2[0] + 2, f2[1] - 2, 2.3 + 0.45 * sin(w + 3.0), 14, 5, '#3a3a26');
  // neck
  const nb = B.P(0.06, -0.2);
  const sway = (k) => 1.6 * sin(w - k * 2.5);
  const NP = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = nb[0] + t * 26 + 4 * t * t, y = nb[1] - t * 22 - 6 * sin(PI * t) * 0.3;
    NP.push([x, y + sway(t) * t]);
  }
  neck(ctx, NP, 6.2, 2.7, top, bot, { spots: '#2a2a18', band: '#2a2a18' });
  // body
  bodyFill(ctx, B, ph, {
    cols,
    pattern: (c) => {
      spots(c, B, 45, 90, 0, 1, -1, 0.3, 0.3, 0.8, '#2a2a18', 0.35);
      spots(c, B, 46, 60, 0, 1, -0.6, 0.8, 0.2, 0.5, '#d8d0a8', 0.25);
    },
    scales: { s: 1.8, a: 0.18, col: '#2a2a18', u0: 0 },
  });
  // head at the neck tip
  const e = NP[NP.length - 1], e0 = NP[NP.length - 3];
  const ha = Math.atan2(e[1] - e0[1], e[0] - e0[0]) * 0.35 + 0.1;
  reptileHead(ctx, e[0] - 1, e[1], ha, 11, 3.6, { top, bot, jaw: 0.12 + 0.1 * sin(w), teethN: 6, iris: '#c8a040', scales: '#2a2a18' });
  // near flippers
  paddle(ctx, f1[0], f1[1], 2.0 + 0.45 * sin(w + 0.5), 19, 6, '#5e5c40');
  paddle(ctx, f2[0], f2[1], 2.15 + 0.45 * sin(w + 2.1), 15, 5.4, '#5e5c40');
};

// 46 · Mosasaurus ----------------------------------------------------------
S.mosasaurus = fish({
  body: { x1: 46, x0: -38, prof: [[0, 1.2, 1.4], [0.03, 3.2, 3.2], [0.1, 5.4, 5], [0.17, 6.2, 6.2], [0.28, 7.4, 8.2], [0.45, 8.6, 9.6], [0.66, 6.4, 6.2], [0.86, 3.6, 3.4], [1, 1.8, 1.8]], amp: 4, k: 1.0, head: 0.1, pow: 1.6, nose: 0.02, n: 44 },
  cols: [[-1, '#1c2218'], [-0.75, '#2e3626'], [-0.45, '#4c5640'], [-0.22, '#6a7258'], [0.1, '#5c6450'], [0.4, '#b4ae8c'], [0.8, '#d8d2b4'], [1, '#9a967a']],
  fin: { col: '#2e3626', a: 0.92, tip: '#3a4430', edgeA: 0.3 },
  caudal: { type: 'hypo', len: 15, up: 0.75, dn: 0.95, n: 12, ub: 0.98, h: 0.7, sharp: true },
  fins: [{ u0: 0.72, u1: 0.98, len: LEN.round(3, 0.4), ang: [1.0, 0.6], n: 8, rip: 0.15 }],
  mid: (ctx, B, ph) => {
    const a = B.P(0.28, 0.6), b = B.P(0.6, 0.6);
    paddle(ctx, a[0] + 1, a[1] - 1, B.ang(0.28) - 0.6 + 0.35 * sin(TAU * ph + 2), 12, 4.5, '#262e20');
    paddle(ctx, b[0] + 1, b[1] - 1, B.ang(0.6) - 0.6 + 0.35 * sin(TAU * ph + 3.5), 10, 4, '#262e20');
  },
  over: (ctx, B, ph) => {
    const a = B.P(0.28, 0.7), b = B.P(0.6, 0.7);
    paddle(ctx, a[0], a[1], B.ang(0.28) - 0.8 + 0.35 * sin(TAU * ph + 0.8), 13, 5, '#3e4834');
    paddle(ctx, b[0], b[1], B.ang(0.6) - 0.75 + 0.35 * sin(TAU * ph + 2.3), 11, 4.5, '#3e4834');
  },
  scales: { s: 1.5, a: 0.22, col: '#141a10', u0: 0.02 },
  pattern: (ctx, B) => {
    spots(ctx, B, 46, 60, 0.15, 1, -1, -0.1, 0.4, 1.0, '#1a2012', 0.35);
    for (let i = 0; i < 16; i++) bar(ctx, B, 0.2 + i * 0.05, 0.012, '#141a10', 0.25, { v0: -1.1, v1: -0.3 });
  },
  head: (ctx, B, ph) => {
    if (SIL) return;
    const open = 0.5 + 0.5 * sin(TAU * ph);
    const a = B.P(0.0, 0.1), b = B.P(0.16, 0.2), c = B.P(0.03, 0.4 + 0.6 * open);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath();
    ctx.fillStyle = '#2a0e0a'; ctx.fill();
    teeth(ctx, [a, B.P(0.08, 0.12), b], 9, 1.5, 1, '#f0ead4', { vary: true, rake: -0.3 });
    teeth(ctx, [c, B.P(0.09, 0.3 + 0.2 * open), b], 8, 1.3, -1, '#f0ead4', { vary: true, rake: -0.3 });
    const n = B.P(0.012, -0.4); dot(ctx, n[0], n[1], 0.35, 'rgba(0,0,0,0.7)');
    bodyLine(ctx, B, 0.05, 0.12, -0.75, '#141a10', 0.5, 0.5, 6);
  },
  eye: { u: 0.1, v: -0.55, r: 1.6, iris: '#d8b040', slit: true, ring: 0.6 },
});

// 47 · Megalodon -----------------------------------------------------------
S.megalodon = fish(sharkSpec({
  body: { x1: 47, x0: -21, prof: [[0, 3.2, 2.2], [0.07, 9.5, 6.5], [0.27, 17, 14.5], [0.5, 15, 12], [0.85, 5, 4], [1, 3, 2.6]], amp: 1.6, k: 0.8, nose: 0.06 },
  cols: [[-1, '#1e262e'], [-0.75, '#323e48'], [-0.4, '#4e5a64'], [-0.2, '#6a7680'], [0.1, '#5e6a74'], [0.24, '#d4d6d2'], [0.7, '#e8e8e2'], [1, '#a8aaa4']],
  finCol: '#3a4650', d1h: 16, tail: 25, pec: 19,
  pattern: (ctx, B) => {
    const pts = [];
    for (let i = 0; i <= 30; i++) pts.push(B.P(0.04 + i * 0.03, 0.2 + 0.08 * sin(i * 2.3)));
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts) ctx.lineTo(p[0], p[1]);
    for (let i = 30; i >= 0; i--) { const p = B.P(0.04 + i * 0.03, 1.3); ctx.lineTo(p[0], p[1]); }
    ctx.closePath(); ctx.fillStyle = 'rgba(226,228,222,0.88)'; ctx.fill();
    // old battle scars
    const scar = (u, v, len, a) => {
      const p = B.P(u, v), q = [p[0] + cos(a) * len, p[1] + sin(a) * len];
      line(ctx, [p, q], 'rgba(220,210,200,0.55)', 0.7);
      line(ctx, [[p[0] + 0.4, p[1] + 0.4], [q[0] + 0.4, q[1] + 0.4]], 'rgba(30,20,20,0.3)', 0.4);
    };
    scar(0.3, -0.5, 7, 0.4); scar(0.33, -0.4, 6, 0.45); scar(0.55, -0.6, 5, -0.3); scar(0.15, -0.6, 4, 0.9); scar(0.45, 0.0, 5, 0.2);
  },
  mouth: null,
  head: (ctx, B, ph) => {
    if (SIL) return;
    const open = 0.5 + 0.5 * sin(TAU * ph);
    const a = B.P(0.03, 0.45), b = B.P(0.16, 0.5), c = B.P(0.06, 0.8 + 0.25 * open);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(B.P(0.1, 0.6)[0], B.P(0.1, 0.6)[1], b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath();
    ctx.fillStyle = '#2a0c0c'; ctx.fill();
    teeth(ctx, [a, B.P(0.1, 0.6), b], 7, 2.2, 1, '#f4efe0', { taper: true });
    teeth(ctx, [c, B.P(0.11, 0.68 + 0.1 * open), b], 6, 1.8, -1, '#f4efe0', { taper: true });
  },
  eye: { u: 0.1, v: -0.15, r: 1.7, iris: '#101418', ring: 0.2 },
}));

// --- Mythic ---------------------------------------------------------------

// 48 · Kraken --------------------------------------------------------------
S.kraken = (ctx, ph) => {
  const w = TAU * ph, pulse = sin(w);
  const col = '#7a1a34', far = '#4a0e22', suck = '#e8a0b0';
  aura(ctx, 8, -4, 46, '#6a2aa0', 0.25, 38);
  const ax = 4, ay = 4;
  octoArm(ctx, ax, ay - 2, PI - 0.6, 44, ph, 0.5, 2.0, 4.2, far, null);
  octoArm(ctx, ax, ay, PI + 0.4, 44, ph, 2.2, -1.6, 4.2, far, null);
  octoArm(ctx, ax + 4, ay + 2, 1.2, 30, ph, 3.4, 2.4, 4, far, null);
  octoArm(ctx, ax + 6, ay, -0.3, 38, ph, 1.8, -2.6, 3.8, far, null, { wave: 0.8 });
  ctx.beginPath();
  ctx.moveTo(14, -6);
  ctx.quadraticCurveTo(-10, -8 + pulse, -16, 4);
  ctx.quadraticCurveTo(-8, 18 - pulse, 10, 16);
  ctx.quadraticCurveTo(20, 8, 14, -6);
  ctx.fillStyle = SIL ? '#000' : rgba(far, 0.9);
  ctx.fill();
  octoArm(ctx, ax, ay + 2, PI - 0.9, 46, ph, 1.2, 2.4, 4.6, col, suck);
  octoArm(ctx, ax, ay + 4, PI + 0.1, 48, ph, 3.0, -2.0, 4.6, col, suck, { side: -1 });
  octoArm(ctx, ax + 4, ay + 5, PI - 1.6, 34, ph, 4.4, 2.0, 4.4, col, suck);
  octoArm(ctx, ax + 8, ay + 3, 0.35, 34, ph, 5.4, 2.4, 4.4, col, suck, { side: -1, wave: 0.8 });
  // mantle
  ctx.save();
  ctx.translate(18, -14);
  ctx.rotate(-0.75);
  const ml = 22 + pulse, mw = 14 - 0.6 * pulse;
  const mantle = () => {
    ctx.beginPath();
    ctx.moveTo(-14, -mw * 0.75);
    ctx.bezierCurveTo(-2, -mw * 1.2, ml * 0.95, -mw * 0.95, ml, 0);
    ctx.bezierCurveTo(ml * 0.95, mw * 0.95, -2, mw * 1.15, -14, mw * 0.8);
    ctx.closePath();
  };
  mantle();
  if (!SIL) {
    glowOn(ctx, '#a040ff', 5);
    ctx.fillStyle = radg(ctx, 4, -5, 1, 26, [[0, '#b8405c'], [0.5, col], [1, '#3a0818']], 2, -8);
    ctx.fill();
    glowOff(ctx);
    ctx.save(); ctx.clip();
    const M = { P: (u, v) => [-14 + u * (ml + 14), v * mw] };
    spots(ctx, M, 4, 70, 0, 1, -1, 1, 0.4, 1.4, '#2a0410', 0.35);
    ctx.globalCompositeOperation = 'lighter';
    const r = rng(48);
    for (let i = 0; i < 16; i++) {
      const x = -12 + r() * (ml + 8), y = (r() - 0.5) * mw * 1.6, g = 0.5 + 0.5 * sin(w * 2 + i);
      dot(ctx, x, y, 1.3, `rgba(120,200,255,${0.15 * g})`);
      dot(ctx, x, y, 0.45, `rgba(170,230,255,${0.7 * g})`);
    }
    ctx.restore();
    mantle();
    ctx.strokeStyle = 'rgba(40,6,20,0.5)'; ctx.lineWidth = 0.5; ctx.stroke();
  } else { ctx.fillStyle = '#000'; ctx.fill(); }
  ctx.restore();
  ell(ctx, 9, 0, 10, 9, -0.3);
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return; }
  ctx.fillStyle = radg(ctx, 9, -2, 1, 12, [[0, '#9a2a44'], [1, '#4a0c20']]);
  ctx.fill();
  ell(ctx, 11, -3.5, 4.8, 4);
  ctx.fillStyle = 'rgba(140,40,60,0.9)'; ctx.fill();
  eye(ctx, 11.3, -3.4, 3, '#ffc030', { slit: true, glow: '#ffb020', ring: 0.4 });
};

// 49 · Sea serpent ---------------------------------------------------------
function serpentHead(ctx, B, ph, o) {
  const f = B.fr(0.0), p = B.P(0.0, 0);
  const ang = Math.atan2(-f.ty, -f.tx);
  reptileHead(ctx, p[0] - cos(ang) * 2, p[1] - sin(ang) * 2, ang + (o.tilt || 0), o.L, o.H, o);
}
S.sea_serpent = (ctx, ph) => {
  const w = TAU * ph;
  const B = makeBody({ x1: 34, x0: -46, y: 2, amp: 9, k: 1.15, head: 0.35, pow: 1.0, nose: 0, n: 56, prof: [[0, 5, 5], [0.08, 5.6, 5.6], [0.35, 6.4, 6.2], [0.7, 4.6, 4.4], [1, 0.5, 0.5]] }, ph);
  const top = '#145a54', bot = '#d8cc90';
  aura(ctx, 0, 0, 48, '#30e0c0', 0.12, 36);
  finAlong(ctx, B, ph, { u0: 0.06, u1: 0.96, side: -1, len: (t) => 7 * (1 - 0.6 * t) * (0.7 + 0.3 * sin(t * 40)), ang: [1.1, 0.8], n: 36, rip: 0.25, wk: 4, w: 1, col: '#1e8a80', tip: '#e0408a', a: 0.75, tipA: 0.7, ray: '#0a3a36', rayA: 0.5, notch: 0.25 });
  caudal(ctx, B, ph, { type: 'fan', len: 9, up: 0.9, n: 10, ub: 0.97, col: '#1e8a80', tip: '#e0408a', a: 0.8, ray: '#0a3a36' });
  bodyFill(ctx, B, ph, {
    cols: [[-1, '#08302c'], [-0.7, '#0f4a44'], [-0.4, '#1a7068'], [-0.2, '#3aa898'], [0.1, '#24807a'], [0.45, '#c8be84'], [0.8, '#e0d6a0'], [1, '#9a9060']],
    glow: ['#40ffd8', 3],
    scales: { s: 2.0, a: 0.3, col: '#03201c', hi: '#8affe8', hiA: 0.2, u0: 0, v1: 0.4 },
    pattern: (c) => {
      // belly scutes
      c.beginPath();
      for (let u = 0.02; u < 0.98; u += 0.018) { const a = B.P(u, 0.45), b = B.P(u + 0.004, 1.1); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); }
      c.strokeStyle = 'rgba(90,80,40,0.45)'; c.lineWidth = 0.4; c.stroke();
      c.save(); c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 10; i++) { const p = B.P(0.08 + i * 0.09, -0.25); dot(c, p[0], p[1], 0.9, `rgba(120,255,230,${0.3 + 0.25 * sin(w * 2 - i)})`); }
      c.restore();
    },
  });
  serpentHead(ctx, B, ph, {
    L: 15, H: 5.4, top, bot, jaw: 0.18 + 0.12 * sin(w), iris: '#ffd040', eyeO: { slit: true, glow: '#ffe060' }, scales: '#03201c', glow: '#40ffd8',
    extra: (c, L, H) => {
      // frill fins behind the jaw
      for (const [y0, a, l] of [[-H * 0.6, -2.4, 9], [-H * 0.1, -2.75, 10], [H * 0.3, 2.9, 7]]) {
        const R = [];
        for (let i = 0; i <= 5; i++) {
          const t = i / 5, aa = a + (t - 0.5) * 0.7 + 0.15 * sin(w * 2 + i);
          const bx = L * 0.05, by = y0 + (t - 0.5) * 2;
          R.push({ bx, by, cx: bx + cos(aa) * l * 0.5, cy: by + sin(aa) * l * 0.5, ex: bx + cos(aa) * l * (0.8 + 0.2 * sin(PI * t)), ey: by + sin(aa) * l * (0.8 + 0.2 * sin(PI * t)) });
        }
        drawFin(c, R, { col: '#1e8a80', tip: '#e0408a', a: 0.8, ray: '#0a3a36', notch: 0.3 });
      }
      // horn
      c.beginPath(); c.moveTo(L * 0.3, -H * 0.9); c.quadraticCurveTo(L * 0.1, -H * 1.8, -L * 0.2, -H * 2.0); c.quadraticCurveTo(L * 0.05, -H * 1.4, L * 0.15, -H * 0.8);
      c.fillStyle = SIL ? '#000' : '#d8cca0'; c.fill();
    },
  });
};

// 50 · Hydra ---------------------------------------------------------------
S.hydra = (ctx, ph) => {
  const w = TAU * ph;
  const top = '#1e3a30', bot = '#c4b47c';
  const cols = [[-1, '#0c1c16'], [-0.7, '#183228'], [-0.4, '#2a5040'], [-0.2, '#3e6a56'], [0.15, '#30584a'], [0.45, '#b4a670'], [0.8, '#cfc290'], [1, '#8a7e54']];
  const B = makeBody({ x1: 10, x0: -44, y: 14, amp: 4, k: 1.0, head: 0.1, pow: 1.4, nose: 0.25, prof: [[0, 8, 8], [0.2, 11, 10], [0.5, 9, 8.5], [0.8, 4.5, 4], [1, 0.5, 0.5]], n: 34 }, ph);
  aura(ctx, 4, -4, 46, '#40ff90', 0.12, 38);
  // far flipper
  const fp = B.P(0.18, 0.7);
  paddle(ctx, fp[0] + 2, fp[1] - 2, 2.1 + 0.4 * sin(w + 1), 13, 5, '#12261e');
  // dorsal spines along the back
  finAlong(ctx, B, ph, { u0: 0.08, u1: 0.95, side: -1, len: (t) => 4.5 * (1 - 0.6 * t), ang: 1.0, n: 18, notch: 0.75, rip: 0.1, col: '#5a2a2a', a: 0.9, tip: '#b04030' });
  // three necks
  const necks = [
    { root: B.P(0.04, -0.7), end: [26, -30], off: 0, w0: 5.2 },
    { root: B.P(0.0, 0.2), end: [38, 18], off: 2.1, w0: 5.2 },
    { root: B.P(0.02, -0.2), end: [37, -8], off: 4.2, w0: 5.6 },
  ];
  for (const n of necks) {
    const P = [];
    const [x0, y0] = n.root, [x1, y1] = [n.end[0] + 1.5 * sin(w + n.off), n.end[1] + 2 * cos(w + n.off)];
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l;
    for (let i = 0; i <= 18; i++) {
      const t = i / 18, s = 3.2 * sin(PI * t) * sin(w * 1 - t * 4 + n.off);
      P.push([x0 + dx * t + nx * s, y0 + dy * t + ny * s]);
    }
    n.P = P;
  }
  const drawNeck = (n, i) => {
    neck(ctx, n.P, n.w0, 2.8, top, bot, { band: '#0a1a12', bandA: 0.2, spots: '#081410', seed: i + 2, glow: '#40ff90' });
    const e = n.P[n.P.length - 1], e0 = n.P[n.P.length - 4];
    const ha = Math.atan2(e[1] - e0[1], e[0] - e0[0]) * 0.4;
    reptileHead(ctx, e[0] - 1, e[1], ha, 11, 3.8, {
      top, bot, jaw: 0.15 + 0.2 * (0.5 + 0.5 * sin(w + n.off * 1.3)), iris: '#ffb020', eyeO: { slit: true, glow: '#ffa020' }, scales: '#0a1a12', teethN: 6,
      extra: (c, L, H) => {
        // swept-back horns
        for (const k of [0, 1]) {
          c.beginPath(); c.moveTo(L * (0.25 + k * 0.1), -H * 0.85); c.quadraticCurveTo(-L * 0.1, -H * (1.6 + k * 0.2), -L * (0.3 + k * 0.1), -H * (1.1 + k * 0.5));
          c.quadraticCurveTo(L * 0.05, -H * 1.1, L * (0.15 + k * 0.1), -H * 0.6);
          c.fillStyle = SIL ? '#000' : '#cfc4a0'; c.fill();
        }
      },
    });
  };
  drawNeck(necks[0], 0);
  bodyFill(ctx, B, ph, {
    cols,
    scales: { s: 1.9, a: 0.3, col: '#06120c', hi: '#9affc0', hiA: 0.14, u0: 0 },
    pattern: (c) => spots(c, B, 50, 40, 0, 1, -1, 0.2, 0.4, 1, '#06120c', 0.35),
  });
  caudal(ctx, B, ph, { type: 'fan', len: 6, up: 0.8, n: 8, ub: 0.98, col: '#5a2a2a', tip: '#b04030', a: 0.8 });
  drawNeck(necks[2], 2);
  drawNeck(necks[1], 1);
  const np = B.P(0.2, 0.75);
  paddle(ctx, np[0], np[1], 1.9 + 0.4 * sin(w), 14, 5.4, '#2e5040');
  const np2 = B.P(0.6, 0.7);
  paddle(ctx, np2[0], np2[1], 2.1 + 0.4 * sin(w + 1.5), 10, 4.2, '#2e5040');
};

// 51 · Phoenix fish --------------------------------------------------------
function flame(ctx, x, y, ang, len, wid, ph, off, hot = 1) {
  const w = TAU * ph;
  const s1 = sin(w * 2 + off), s2 = sin(w * 3 + off * 1.7);
  const L = len * (0.9 + 0.1 * s1);
  const dx = cos(ang), dy = sin(ang), nx = -dy, ny = dx;
  const p = (a, b) => [x + dx * a + nx * b, y + dy * a + ny * b];
  const sway = wid * 0.9 * s2;
  const t1 = p(L, sway * 1.4), m1 = p(L * 0.5, wid * 0.9 + sway * 0.4), m2 = p(L * 0.55, -wid * 0.7 + sway * 0.6);
  const b1 = p(0, wid * 0.5), b2 = p(0, -wid * 0.5);
  ctx.beginPath();
  ctx.moveTo(b1[0], b1[1]);
  ctx.quadraticCurveTo(m1[0], m1[1], t1[0], t1[1]);
  ctx.quadraticCurveTo(m2[0], m2[1], b2[0], b2[1]);
  ctx.closePath();
  if (SIL) { ctx.fillStyle = '#000'; ctx.fill(); return; }
  ctx.fillStyle = lin(ctx, x, y, t1[0], t1[1], [[0, `rgba(255,240,170,${0.9 * hot})`], [0.35, `rgba(255,170,40,${0.85 * hot})`], [0.75, `rgba(240,70,20,${0.6 * hot})`], [1, 'rgba(200,30,10,0)']]);
  ctx.fill();
}
function flameFin(ctx, R, ph, k = 1) {
  for (let i = 0; i < R.length; i += 1) {
    const r = R[i], a = Math.atan2(r.ey - r.by, r.ex - r.bx), l = Math.hypot(r.ex - r.bx, r.ey - r.by);
    flame(ctx, r.bx, r.by, a, l * 1.15, 2.2 * k, ph, i * 1.9, 0.85);
  }
}
S.phoenix_fish = (ctx, ph) => {
  const w = TAU * ph;
  const sp = {
    body: { x1: 40, x0: -14, prof: [[0, 5, 4.5], [0.1, 9, 8], [0.34, 12, 11], [0.64, 9.5, 8.4], [0.88, 5, 4.4], [1, 4.2, 3.8]], amp: 2, k: 0.85, nose: 0.08 },
    cols: [[-1, '#5a0a04'], [-0.75, '#9a1a08'], [-0.45, '#d84a14'], [-0.25, '#ff9a3a'], [0, '#f07020'], [0.4, '#ffb040'], [0.8, '#ffe08a'], [1, '#c87020']],
    glow: ['#ff6a10', 8],
  };
  const B = makeBody(sp.body, ph);
  aura(ctx, 0, 0, 50, '#ff6a20', 0.22, 38);
  ctx.save();
  if (!SIL) ctx.globalCompositeOperation = 'lighter';
  // flame caudal
  const R = caudal(ctx, B, ph, { type: 'fan', len: 26, up: 1.0, n: 9, ub: 0.9, flow: 0.8, col: '#ff6a10', a: 0, tipA: 0, edgeA: 0 });
  flameFin(ctx, R, ph, 1.6);
  const D = finAlong(ctx, B, ph, { u0: 0.3, u1: 0.75, len: LEN.round(14, 0.5), ang: [1.2, 0.5], n: 7, rip: 0.2, col: '#ff6a10', a: 0, tipA: 0, edgeA: 0 });
  flameFin(ctx, D, ph, 1.2);
  const A = finAlong(ctx, B, ph, { u0: 0.62, u1: 0.84, side: 1, len: LEN.round(9, 0.5), ang: [1.0, 0.5], n: 4, rip: 0.2, col: '#ff6a10', a: 0, tipA: 0, edgeA: 0 });
  flameFin(ctx, A, ph, 1.0);
  ctx.restore();
  bodyFill(ctx, B, ph, {
    ...sp,
    scales: { s: 2.8, a: 0.4, col: '#7a1004', hi: '#fff0a0', hiA: 0.45, w: 0.4 },
    post: (c) => {
      c.save(); c.globalCompositeOperation = 'lighter';
      B.region(c, 0.1, 0.9, -0.5, 0.2);
      const a = B.P(0.1, 0), b = B.P(0.9, 0), s = 0.5 + 0.5 * sin(w);
      c.fillStyle = lin(c, a[0], 0, b[0], 0, [[0, 'rgba(255,200,80,0)'], [0.2 + 0.6 * s, 'rgba(255,220,120,0.35)'], [1, 'rgba(255,200,80,0)']]);
      c.fill(); c.restore();
    },
  });
  gillLine(ctx, B, 0.21, { col: '#5a0a04', a: 0.4 });
  const e = B.P(0.1, -0.25);
  eye(ctx, e[0], e[1], 2.4, '#ffd040', { glow: '#ffcf40' });
  ctx.save();
  if (!SIL) ctx.globalCompositeOperation = 'lighter';
  const pf = fanFin(ctx, B, ph, { u: 0.26, v: 0.5, len: 11, ang: 0.6, n: 5, col: '#ff6a10', a: 0, tipA: 0, edgeA: 0 });
  flameFin(ctx, pf, ph, 0.9);
  ctx.restore();
  // rising embers (seamless: each loops once per cycle)
  if (!SIL) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const r = rng(51);
    for (let i = 0; i < 18; i++) {
      const x0 = -40 + r() * 70, y0 = 10 + r() * 20, t = (ph + r()) % 1;
      const x = x0 - t * 12 + 2 * sin(TAU * t * 2 + i), y = y0 - t * 44;
      const a = sin(PI * t);
      if (!inBox(x, y, 2)) continue;
      dot(ctx, x, y, 1.4 * a + 0.2, `rgba(255,140,40,${0.25 * a})`);
      dot(ctx, x, y, 0.5 * a + 0.1, `rgba(255,230,150,${0.9 * a})`);
    }
    ctx.restore();
  }
};

// 52 · Cosmic manta --------------------------------------------------------
S.cosmic_manta = (ctx, ph) => {
  const w = TAU * ph;
  aura(ctx, 0, 0, 50, '#7a5aff', 0.25, 40);
  mantaDraw(ctx, ph, {
    top: ['#3a2a8a', '#1e1650', '#0a0a24'],
    glow: '#8a7aff',
    edge: 'rgba(160,200,255,0.7)',
    deco: (c, D) => {
      // nebula clouds
      c.globalCompositeOperation = 'lighter';
      for (const [x, y, r, col] of [[-4, -16, 14, '#ff4ab0'], [2, 18, 13, '#40c8ff'], [8, 0, 10, '#9a6aff']]) {
        const p = D.map([x, Math.abs(y)], Math.sign(y));
        c.fillStyle = radg(c, p[0], p[1], 0, r, [[0, rgba(col, 0.35)], [1, rgba(col, 0)]]);
        c.fillRect(p[0] - r, p[1] - r, r * 2, r * 2);
      }
      // stars ride the wing surface
      const r = rng(52);
      for (let i = 0; i < 70; i++) {
        const x = -16 + r() * 36, y = (r() - 0.5) * 70, s = r();
        const p = D.map([x, Math.abs(y)], Math.sign(y) || 1);
        const tw = 0.55 + 0.45 * sin(w * 2 + i * 1.7);
        dot(c, p[0], p[1], 0.25 + s * 0.45, `rgba(255,255,255,${tw * (0.5 + s * 0.5)})`);
        if (s > 0.85) {
          c.strokeStyle = `rgba(200,220,255,${tw * 0.7})`; c.lineWidth = 0.25;
          c.beginPath(); c.moveTo(p[0] - 1.6, p[1]); c.lineTo(p[0] + 1.6, p[1]); c.moveTo(p[0], p[1] - 1.6); c.lineTo(p[0], p[1] + 1.6); c.stroke();
        }
      }
      c.globalCompositeOperation = 'source-over';
    },
  });
};

// 53 · Dragon King ---------------------------------------------------------
S.sea_dragon = (ctx, ph) => {
  const w = TAU * ph;
  const B = makeBody({ x1: 22, x0: -46, y: 4, amp: 10.5, k: 1.1, head: 0.4, pow: 0.7, nose: 0, n: 58, prof: [[0, 5.4, 5.4], [0.08, 6.4, 6.4], [0.3, 6.8, 6.8], [0.7, 5, 5], [1, 1.2, 1.2]] }, ph);
  const gold = '#d8a030', jade = '#1f8a5a';
  aura(ctx, 4, 0, 50, '#ffd060', 0.2, 38);
  // far legs
  const leg = (u, near, off) => {
    const p = B.P(u, 0.8);
    const a = B.ang(u) - 1.15 + 0.4 * sin(w + off);
    const L = 5.5;
    const k = [p[0] + cos(a) * L, p[1] + sin(a) * L];
    const a2 = a + 0.9;
    const f = [k[0] + cos(a2) * 3.6, k[1] + sin(a2) * 3.6];
    ctx.lineCap = 'round';
    line(ctx, [p, k, f], SIL ? '#000' : (near ? '#c08a28' : '#8a6018'), 2.6);
    line(ctx, [p, k], SIL ? '#000' : (near ? '#e0b048' : '#8a6018'), 1.2);
    // claws
    for (let i = -1; i <= 1; i++) {
      const ca = a2 + i * 0.5;
      line(ctx, [f, [f[0] + cos(ca) * 2.2, f[1] + sin(ca) * 2.2]], SIL ? '#000' : '#f4ecd0', 0.6);
    }
  };
  leg(0.22, false, 1.2);
  leg(0.62, false, 3.0);
  // dorsal flame-crest (jade)
  finAlong(ctx, B, ph, { u0: 0.04, u1: 0.97, side: -1, len: (t) => 5 * (1 - 0.5 * t) * (0.6 + 0.4 * Math.abs(sin(t * 50))), ang: [0.9, 0.7], n: 40, rip: 0.2, wk: 4, notch: 0.55, col: jade, tip: '#7af0b0', a: 0.9, tipA: 0.8 });
  // tail tuft
  caudal(ctx, B, ph, { type: 'fan', len: 10, up: 1.0, n: 9, ub: 0.97, flow: 1, col: jade, tip: '#9affc8', a: 0.85, notch: 0.4, sharp: true });
  bodyFill(ctx, B, ph, {
    cols: [[-1, '#6a4008'], [-0.7, '#a06a14'], [-0.4, '#d8a030'], [-0.2, '#ffd870'], [0.1, '#e0aa38'], [0.42, '#f2e2a8'], [0.8, '#f6ecc4'], [1, '#b89a5a']],
    glow: ['#ffc040', 4],
    scales: { s: 2.0, a: 0.4, col: '#6a3a04', hi: '#fff4c0', hiA: 0.35, u0: 0, v1: 0.4, w: 0.35 },
    pattern: (c) => {
      // belly plates
      c.beginPath();
      for (let u = 0.02; u < 0.98; u += 0.02) { const a = B.P(u, 0.42), m = B.P(u - 0.006, 0.75), b = B.P(u, 1.1); c.moveTo(a[0], a[1]); c.quadraticCurveTo(m[0], m[1], b[0], b[1]); }
      c.strokeStyle = 'rgba(140,100,40,0.5)'; c.lineWidth = 0.4; c.stroke();
    },
  });
  leg(0.25, true, 0);
  leg(0.66, true, 2.0);
  // head
  const f = B.fr(0.0), p = B.P(0.0, 0);
  const ang = Math.atan2(-f.ty, -f.tx) * 0.5;
  const hx = p[0] - 2, hy = p[1];
  // flowing mane behind the head
  if (!SIL) ctx.save();
  for (let i = 0; i < 9; i++) {
    const a0 = PI - 0.9 + i * 0.22;
    const P = chain(hx + 2, hy - 2 + i * 0.6, 9 + (i % 3) * 3, 8, (t) => a0 + 0.5 * t * sin(w - t * 3 + i));
    ribbon(ctx, P, (t) => 1.6 * (1 - t));
    ctx.fillStyle = SIL ? '#000' : (i % 2 ? 'rgba(220,60,40,0.85)' : 'rgba(250,140,50,0.85)');
    ctx.fill();
  }
  if (!SIL) ctx.restore();
  reptileHead(ctx, hx, hy, ang, 20, 6.6, {
    top: '#e0a838', bot: '#f4e2a8', jaw: 0.14 + 0.1 * sin(w), iris: '#ff5a20', eyeO: { glow: '#ffb040' }, teethN: 7, scales: '#7a4a08', glow: '#ffc040',
    extra: (c, L, H) => {
      // antlers
      const ant = (bx, by, s) => {
        const P = [[bx, by], [bx - L * 0.15, by - H * 1.0 * s], [bx - L * 0.45, by - H * 1.7 * s], [bx - L * 0.75, by - H * 1.9 * s]];
        c.lineCap = 'round';
        line(c, P, SIL ? '#000' : '#8a6a3a', 1.3);
        line(c, [P[1], [P[1][0] + L * 0.08, P[1][1] - H * 0.8 * s]], SIL ? '#000' : '#8a6a3a', 0.9);
        line(c, [P[2], [P[2][0] + L * 0.02, P[2][1] - H * 0.75 * s]], SIL ? '#000' : '#8a6a3a', 0.8);
        if (!SIL) line(c, P, 'rgba(255,230,180,0.4)', 0.4);
      };
      ant(L * 0.35, -H * 0.85, 1);
      // whiskers
      for (const [y0, k] of [[-H * 0.05, 1], [H * 0.1, -1]]) {
        const P = chain(L * 0.92, y0, L * 1.4, 14, (t) => PI * (0.15 * k) + (PI * 0.85) * Math.min(1, t * 1.6) * 0.95 + 0.35 * t * sin(w - t * 4 + k));
        c.beginPath(); c.moveTo(P[0][0], P[0][1]);
        for (const q of P) c.lineTo(q[0], q[1]);
        c.strokeStyle = SIL ? '#000' : 'rgba(250,230,170,0.9)'; c.lineWidth = 0.55; c.stroke();
      }
      // beard tufts
      for (let i = 0; i < 4; i++) {
        const P = chain(L * (0.35 + i * 0.1), H * 0.55, 5, 5, (t) => PI * 0.6 + 0.3 * t + 0.25 * sin(w + i));
        ribbon(c, P, (t) => 0.9 * (1 - t));
        c.fillStyle = SIL ? '#000' : 'rgba(240,120,50,0.8)'; c.fill();
      }
    },
  });
};

// 54 · Leviathan -----------------------------------------------------------
S.leviathan = fish({
  body: { x1: 45, x0: -30, prof: [[0, 8, 7], [0.06, 13, 12], [0.26, 17.5, 15.5], [0.55, 14.5, 12.5], [0.86, 5.4, 4.6], [1, 3.2, 2.8]], amp: 1.8, k: 0.8, nose: 0.06 },
  cols: [[-1, '#081216'], [-0.75, '#14262c'], [-0.45, '#24404a'], [-0.25, '#3a5c66'], [0.05, '#2c4a54'], [0.4, '#6a8a8c'], [0.8, '#8aa4a2'], [1, '#4a6062']],
  fin: { col: '#1e3640', a: 0.95, tip: '#2a4c58', edgeA: 0.4, tipA: 0.95 },
  caudal: { type: 'lunate', len: 22, up: 1.0, n: 14, ub: 0.97, h: 0.75, sharp: true },
  fins: [{ u0: 0.08, u1: 0.92, side: -1, len: (t) => 6 * (1 - 0.6 * t) * (0.5 + 0.5 * Math.abs(sin(t * PI * 9))), ang: [1.0, 0.6], n: 36, sharp: true, col: '#2a3c44', tip: '#8aa8b0', a: 0.97 }],
  front: [{ u: 0.3, v: 0.7, len: 17, ang: 0.85, spread: 0.35, lenF: (t) => 1 - 0.7 * t, w: 1, flut: 0.15, sharp: true, col: '#22404a' }],
  glow: ['#30d0ff', 5],
  pattern: (ctx, B, ph) => {
    // big overlapping armour scutes
    scutes(ctx, B, 0.12, 0.9, 12, [-1.08, -0.62, -0.18, 0.26], '#3a5a64', '#02080a', '#9ad8e4');
    // glowing rune seams
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = 0.6 + 0.4 * sin(TAU * ph);
    bodyLine(ctx, B, 0.15, 0.92, (u) => -0.3 + 0.12 * sin(u * 30), '#30d0ff', 0.35 * g, 0.7, 30);
    for (let i = 0; i < 9; i++) {
      const p = B.P(0.18 + i * 0.085, -0.3 + 0.12 * sin((0.18 + i * 0.085) * 30));
      dot(ctx, p[0], p[1], 1.2, `rgba(60,200,255,${0.22 * g})`);
      dot(ctx, p[0], p[1], 0.45, `rgba(170,240,255,${0.8 * g})`);
    }
    ctx.restore();
    // ribbed pale belly
    ctx.beginPath();
    for (let u = 0.04; u < 0.9; u += 0.025) { const a = B.P(u, 0.55), b = B.P(u + 0.01, 1.1); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.strokeStyle = 'rgba(20,40,44,0.5)'; ctx.lineWidth = 0.5; ctx.stroke();
  },
  head: (ctx, B, ph) => {
    if (SIL) return;
    const open = 0.5 + 0.5 * sin(TAU * ph);
    const a = B.P(0.0, 0.25), b = B.P(0.17, 0.3), c = B.P(0.04, 0.6 + 0.4 * open);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath();
    ctx.fillStyle = '#04080a'; ctx.fill();
    aura(ctx, lerp(a[0], b[0], 0.5), a[1] + 2, 6, '#30d0ff', 0.35);
    teeth(ctx, [a, B.P(0.09, 0.27), b], 9, 2.0, 1, '#e8f0ee', { vary: true });
    teeth(ctx, [c, B.P(0.1, 0.45 + 0.2 * open), b], 8, 1.8, -1, '#e8f0ee', { vary: true });
    // brow horns
    const h = B.P(0.1, -0.85);
    ctx.beginPath(); ctx.moveTo(h[0] + 2, h[1] + 1); ctx.quadraticCurveTo(h[0] - 1, h[1] - 3, h[0] - 6, h[1] - 4.5); ctx.quadraticCurveTo(h[0] - 2, h[1] - 1, h[0] - 2, h[1] + 1);
    ctx.fillStyle = '#9ab0b0'; ctx.fill();
  },
  eye: { u: 0.1, v: -0.4, r: 1.9, iris: '#40e8ff', glow: '#30d0ff', slit: true },
});

// Overlapping armour plates (posterior rows drawn first so anterior overlap).
function scutes(ctx, B, u0, u1, n, rows, col, dark, hi) {
  const du = (u1 - u0) / n;
  for (let i = n - 1; i >= 0; i--) {
    const u = u0 + i * du;
    for (let j = 0; j < rows.length - 1; j++) {
      const va = rows[j], vb = rows[j + 1] + 0.06, o = (j % 2) * du * 0.5;
      const pts = [B.P(u + o - du * 0.05, va), B.P(u + o + du * 0.55, va - 0.02), B.P(u + o + du * 1.12, (va + vb) / 2), B.P(u + o + du * 0.55, vb), B.P(u + o - du * 0.05, vb)];
      smoothClosed(ctx, pts);
      const a = pts[0], b = pts[2];
      ctx.fillStyle = lin(ctx, a[0], a[1], b[0], b[1], [[0, rgba(lt(col, 0.15), 0.55)], [0.7, rgba(col, 0.3)], [1, rgba(dark, 0.45)]]);
      ctx.fill();
      ctx.strokeStyle = rgba(dark, 0.6); ctx.lineWidth = 0.55; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[4][0], pts[4][1]);
      ctx.strokeStyle = rgba(hi, 0.3); ctx.lineWidth = 0.5; ctx.stroke();
    }
  }
}

// 55 · Legendary golden koi ------------------------------------------------
S.golden_koi = (ctx, ph) => {
  const w = TAU * ph;
  // radiant aura with slowly turning rays (seamless: rotates one ray spacing per loop)
  if (!SIL) {
    aura(ctx, 0, 0, 50, '#ffd040', 0.35, 40);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const n = 12;
    for (let i = 0; i < n; i++) {
      const a = (i + ph) * TAU / n;
      const hw = 0.05 + 0.02 * (i % 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const rl = Math.min(46, 47 / FS - Math.abs(FCX)), rh = Math.min(38, 37 / FS - Math.abs(FCY));
      ctx.lineTo(cos(a - hw) * rl, sin(a - hw) * rh);
      ctx.lineTo(cos(a + hw) * rl, sin(a + hw) * rh);
      ctx.closePath();
      ctx.fillStyle = radg(ctx, 0, 0, 4, 44, [[0, 'rgba(255,230,140,0.16)'], [0.6, 'rgba(255,230,140,0.06)'], [1, 'rgba(255,230,140,0)']]);
      ctx.fill();
    }
    ctx.restore();
  }
  const fin = { col: '#ffcc50', a: 0.6, tip: '#fff2c0', tipA: 0.35, ray: '#c08a20', rayA: 0.5 };
  drawFishSpec(ctx, ph, koiSpec({
    fin,
    caudal: { type: 'fork', len: 28, up: 0.9, n: 18, flow: 0.7, ub: 0.92, ...fin },
    fins: [
      { u0: 0.32, u1: 0.72, len: LEN.round(12, 0.5), ang: [1.2, 0.5], n: 13, rip: 0.2, wk: 1.2, ...fin },
      { u0: 0.7, u1: 0.86, side: 1, len: LEN.tri(9, 0.2), ang: [0.9, 0.45], n: 7, rip: 0.2, ...fin },
    ],
    front: [{ u: 0.26, v: 0.6, len: 15, ang: 0.65, spread: 0.8, ...fin }, { u: 0.52, v: 0.92, len: 11, ang: 0.55, n: 6, w: 1, off: 2, ...fin }],
    far: [{ u: 0.26, v: 0.55, len: 13, col: '#c89a30' }],
    cols: [[-1, '#7a4a06'], [-0.75, '#b8800e'], [-0.45, '#e8b028'], [-0.25, '#fff0a0'], [0.05, '#f4c848'], [0.45, '#ffe08a'], [0.8, '#fff2c8'], [1, '#c8a050']],
    glow: ['#ffd040', 6],
    barbel: '#ffe8a0',
    scales: { s: 3.4, a: 0.45, col: '#8a5a04', hi: '#fffbe0', hiA: 0.6, w: 0.45 },
    post: (c, B) => {
      c.save(); c.globalCompositeOperation = 'lighter';
      B.region(c, 0.05, 0.95, -0.7, 0.3);
      const a = B.P(0.05, 0), b = B.P(0.95, 0), s = ph * 1.2 - 0.1;
      c.fillStyle = lin(c, a[0], 0, b[0], 0, [[0, 'rgba(255,255,200,0)'], [clamp(s, 0, 1), 'rgba(255,255,220,0.0)'], [clamp(s + 0.1, 0, 1), `rgba(255,255,220,${0.45 * Math.pow(sin(PI * ph), 2)})`], [clamp(s + 0.2, 0, 1), 'rgba(255,255,220,0)'], [1, 'rgba(255,255,200,0)']]);
      c.fill(); c.restore();
    },
    eye: { u: 0.1, v: -0.28, r: 2.3, iris: '#8a3a10' },
    over: (c) => {
      if (SIL) return;
      // twinkles
      c.save(); c.globalCompositeOperation = 'lighter';
      const r = rng(55);
      for (let i = 0; i < 8; i++) {
        const x = -40 + r() * 80, y = -30 + r() * 60, t = (ph + r()) % 1, a = Math.pow(sin(PI * t), 3);
        if (a < 0.05 || !inBox(x, y, 3)) continue;
        const s = 2.6 * a;
        c.beginPath();
        c.moveTo(x, y - s); c.quadraticCurveTo(x, y, x + s, y); c.quadraticCurveTo(x, y, x, y + s); c.quadraticCurveTo(x, y, x - s, y); c.quadraticCurveTo(x, y, x, y - s);
        c.fillStyle = `rgba(255,250,220,${a})`; c.fill();
      }
      c.restore();
    },
  }));
  void w;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// Each species is authored at its own natural size. On first use we measure
// its silhouette over a swim cycle and derive a scale + offset that fills the
// 100x80 box with a small margin (so a guppy reads as well as a whale shark).
const DRAW = FISH.map((f) => S[f.id] || S.minnow);
const FITS = new Map();
const FIT_W = 93, FIT_H = 73, FIT_MAX = 1.6;

function fitFor(i) {
  let f = FITS.get(i);
  if (f) return f;
  const R = 2, CW = 180, CH = 150;
  const c = document.createElement('canvas');
  c.width = CW * R; c.height = CH * R;
  const g = c.getContext('2d', { willReadFrequently: true });
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const prev = [SIL, FS, FCX, FCY];
  SIL = true; FS = 1; FCX = 0; FCY = 0;
  try {
    for (let k = 0; k < 8; k++) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.setTransform(R, 0, 0, R, CW * R / 2, CH * R / 2);
      DRAW[i](g, k / 8);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      for (let y = 0; y < c.height; y++) {
        const row = y * c.width * 4;
        for (let x = 0; x < c.width; x++) {
          if (d[row + x * 4 + 3] > 24) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
    }
  } finally {
    [SIL, FS, FCX, FCY] = prev;
  }
  if (x1 < x0) f = { s: 1, cx: 0, cy: 0 };
  else {
    const bw = (x1 - x0 + 1) / R, bh = (y1 - y0 + 1) / R;
    f = {
      s: Math.min(FIT_W / bw, FIT_H / bh, FIT_MAX),
      cx: (x0 + x1 + 1) / 2 / R - CW / 2,
      cy: (y0 + y1 + 1) / 2 / R - CH / 2,
    };
  }
  FITS.set(i, f);
  return f;
}

function drawSpecies(ctx, level, phase) {
  const i = Math.max(1, Math.min(DRAW.length, Math.round(level) || 1)) - 1;
  let ph = phase % 1;
  if (ph < 0) ph += 1;
  const F = fitFor(i);
  const prev = [FS, FCX, FCY];
  FS = F.s; FCX = F.cx; FCY = F.cy;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.scale(F.s, F.s);
  ctx.translate(-F.cx, -F.cy);
  try { DRAW[i](ctx, ph); } finally {
    ctx.restore();
    [FS, FCX, FCY] = prev;
  }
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
 * @param {number} level 1..MAX_LEVEL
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
