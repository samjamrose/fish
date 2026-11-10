// Naturalistic environment painting: ground textures, water caustics, stones, reeds,
// lily pads, a wooden dock and a fishing rod. Static parts are painted once into the
// background; animated parts (caustics, reeds) are cheap per-frame draws.
const TAU = Math.PI * 2;

export function rng(seed) {
  let a = seed | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function mix(a, b, k) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * k)},${Math.round(A[1] + (B[1] - A[1]) * k)},${Math.round(A[2] + (B[2] - A[2]) * k)})`;
}

/** Tileable caustic light pattern (bright web lines like sunlight through ripples). */
export function makeCausticTile(size = 160, seed = 5) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const r = rng(seed);
  const pts = [];
  for (let i = 0; i < 34; i++) pts.push([r() * size, r() * size]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let d1 = 1e9, d2 = 1e9;
      for (const [px, py] of pts) {
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
          const dx = x - (px + ox * size), dy = y - (py + oy * size);
          const d = dx * dx + dy * dy;
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      const v = Math.max(0, 1 - edge / 4.5);
      const a = Math.pow(v, 3) * 200;
      const i = (y * size + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Paint a natural ground texture (grass, sand, moss, snow, rock) over a rect. */
export function paintGround(ctx, x, y, w, h, E, seed = 1) {
  const r = rng(seed);
  const g = ctx.createLinearGradient(x, y, x + w * 0.3, y + h);
  g.addColorStop(0, E.ground[0]);
  g.addColorStop(0.5, E.ground[1]);
  g.addColorStop(1, E.ground[0]);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // soft mottling
  for (let i = 0; i < 60; i++) {
    const cx = x + r() * w, cy = y + r() * h, rad = 20 + r() * 70;
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    const col = r() < 0.5 ? E.ground[2] : E.ground[3];
    rg.addColorStop(0, col.replace('rgb', 'rgba').replace(')', ',0.35)'));
    rg.addColorStop(1, col.replace('rgb', 'rgba').replace(')', ',0)'));
    ctx.fillStyle = rg;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  // fine detail
  const n = Math.floor((w * h) / 70);
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const px = x + r() * w, py = y + r() * h;
    const k = r();
    if (E.texture === 'grass') {
      const len = 2.5 + r() * 4.5;
      const ang = -Math.PI / 2 + (r() - 0.5) * 0.9;
      ctx.strokeStyle = k < 0.33 ? E.ground[2] : k < 0.66 ? E.ground[3] : E.ground[4];
      ctx.globalAlpha = 0.35 + r() * 0.4;
      ctx.lineWidth = 0.7 + r() * 0.6;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); ctx.stroke();
    } else {
      ctx.fillStyle = k < 0.5 ? E.ground[2] : k < 0.8 ? E.ground[3] : E.ground[4];
      ctx.globalAlpha = 0.25 + r() * 0.35;
      const s = E.texture === 'rock' ? 0.6 + r() * 2.2 : 0.4 + r() * 1.1;
      ctx.beginPath(); ctx.ellipse(px, py, s, s * (0.6 + r() * 0.4), r() * 3, 0, TAU); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

/** Small natural stone with soft lighting. */
export function stone(ctx, x, y, rx, ry, base, rot = 0) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(rx * 0.15, ry * 0.35, rx, ry, 0, 0, TAU); ctx.fill();
  const g = ctx.createRadialGradient(-rx * 0.35, -ry * 0.45, rx * 0.1, 0, 0, rx * 1.1);
  g.addColorStop(0, mix(base, '#ffffff', 0.35));
  g.addColorStop(0.6, base);
  g.addColorStop(1, mix(base, '#000000', 0.45));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU); ctx.fill();
  ctx.restore();
}

/** Stones along a polyline of points [{x,y}] (e.g. a shore edge). */
export function stoneRim(ctx, points, E, seed = 3, size = 4) {
  const r = rng(seed);
  for (const p of points) {
    if (r() < 0.22) continue; // gaps look natural
    const s = size * (0.45 + r() * r() * 1.3);
    stone(ctx, p.x + (r() - 0.5) * 5, p.y + (r() - 0.5) * 5, s * (1 + r() * 0.5), s * (0.65 + r() * 0.25), r() < 0.5 ? E.stone[0] : E.stone[1], r() * 3);
  }
}

/** Reed / cattail clump. `t` animates sway. */
export function reeds(ctx, x, y, s, t, seed = 1, color = '#5f7f35') {
  const r = rng(seed);
  const n = 5 + Math.floor(r() * 4);
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const ox = (r() - 0.5) * 14 * s;
    const h = (22 + r() * 18) * s;
    const sway = Math.sin(t * 1.3 + i * 0.9 + seed) * 2.5 * s;
    ctx.strokeStyle = r() < 0.5 ? color : mix(color, '#2a3a14', 0.35);
    ctx.lineWidth = (1.4 + r() * 1.2) * s;
    ctx.beginPath(); ctx.moveTo(x + ox, y);
    ctx.quadraticCurveTo(x + ox + sway * 0.4, y - h * 0.6, x + ox + sway, y - h); ctx.stroke();
    if (r() < 0.45) {
      ctx.strokeStyle = '#6b4424'; ctx.lineWidth = 3.2 * s;
      ctx.beginPath(); ctx.moveTo(x + ox + sway * 0.85, y - h * 0.86); ctx.lineTo(x + ox + sway * 0.97, y - h * 0.97); ctx.stroke();
    }
  }
  ctx.restore();
}

/** Lily pad with a notch, veins and optional flower. */
export function lilyPad(ctx, x, y, rad, rot, flower) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = 'rgba(0,20,10,0.25)';
  ctx.beginPath(); ctx.ellipse(1.5, 2, rad, rad * 0.92, 0, 0, TAU); ctx.fill();
  const g = ctx.createRadialGradient(-rad * 0.3, -rad * 0.3, 1, 0, 0, rad);
  g.addColorStop(0, '#7fae4a'); g.addColorStop(1, '#3e6b25');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, rad, 0.25, TAU - 0.05); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(30,60,15,0.45)'; ctx.lineWidth = 0.6;
  for (let a = 0.6; a < TAU - 0.2; a += 0.7) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * rad * 0.9, Math.sin(a) * rad * 0.9); ctx.stroke(); }
  if (flower) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      ctx.fillStyle = i % 2 ? '#f6d4e1' : '#eab3c9';
      ctx.beginPath(); ctx.ellipse(-rad * 0.25 + Math.cos(a) * 2.6, -rad * 0.2 + Math.sin(a) * 2.6, 2.6, 1.3, a, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#f3c943'; ctx.beginPath(); ctx.arc(-rad * 0.25, -rad * 0.2, 1.5, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/** Weathered wooden dock planks. */
export function dock(ctx, x, y, w, h, seed = 9) {
  const r = rng(seed);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(x + 2, y + 3, w, h);
  const planks = Math.max(3, Math.round(w / 9));
  const pw = w / planks;
  for (let i = 0; i < planks; i++) {
    const px = x + i * pw;
    const base = ['#8a6644', '#7b5a3b', '#94704c'][Math.floor(r() * 3)];
    const g = ctx.createLinearGradient(px, y, px + pw, y);
    g.addColorStop(0, mix(base, '#000000', 0.15)); g.addColorStop(0.5, base); g.addColorStop(1, mix(base, '#000000', 0.25));
    ctx.fillStyle = g;
    ctx.fillRect(px + 0.5, y, pw - 1, h);
    ctx.strokeStyle = 'rgba(50,30,15,0.35)'; ctx.lineWidth = 0.6;
    for (let k = 0; k < 3; k++) {
      const gx = px + pw * (0.2 + r() * 0.6);
      ctx.beginPath(); ctx.moveTo(gx, y + 1); ctx.bezierCurveTo(gx + 1, y + h * 0.3, gx - 1, y + h * 0.7, gx + 0.5, y + h - 1); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(30,30,30,0.6)';
    ctx.beginPath(); ctx.arc(px + pw / 2, y + 2.5, 0.8, 0, TAU); ctx.arc(px + pw / 2, y + h - 2.5, 0.8, 0, TAU); ctx.fill();
  }
  // posts
  ctx.fillStyle = '#5a3e26';
  ctx.fillRect(x + w - 4, y + h - 1, 3.5, 7);
  ctx.fillRect(x + 2, y + h - 1, 3.5, 7);
}

/** Small tackle box + bait bucket props on the dock. */
export function tackle(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-9, 1, 20, 4);
  let g = ctx.createLinearGradient(0, -9, 0, 2);
  g.addColorStop(0, '#3f6e5c'); g.addColorStop(1, '#244638');
  ctx.fillStyle = g; ctx.fillRect(-10, -9, 18, 10);
  ctx.fillStyle = '#c9c4b5'; ctx.fillRect(-3, -11, 4, 2);
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(-10, -9, 18, 2);
  // bucket
  g = ctx.createLinearGradient(12, 0, 22, 0);
  g.addColorStop(0, '#7d8790'); g.addColorStop(0.5, '#b8c1c8'); g.addColorStop(1, '#6c757d');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(11, -10); ctx.lineTo(23, -10); ctx.lineTo(21.5, 2); ctx.lineTo(12.5, 2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3d4a52'; ctx.beginPath(); ctx.ellipse(17, -10, 6, 1.6, 0, 0, TAU); ctx.fill();
  ctx.restore();
}

/** Carbon fishing rod with reel, from base (butt) to tip. bend 0..1 curves the blank. */
export function drawRod(ctx, base, tip, bend, tier, spin) {
  const colors = [
    ['#8b6b3e', '#c9a46b'], // bamboo
    ['#2d5d80', '#5d9cc8'], // fiberglass
    ['#1d2228', '#4a525c'], // carbon
    ['#6f7a84', '#c7d0d8'], // titanium
    ['#9a7420', '#f2cf63'], // gold
  ][tier];
  const mx = (base.x + tip.x) / 2, my = (base.y + tip.y) / 2;
  const len = Math.hypot(tip.x - base.x, tip.y - base.y);
  const nx = -(tip.y - base.y) / len, ny = (tip.x - base.x) / len;
  const cx = mx - nx * bend * len * 0.25, cy = my - ny * bend * len * 0.25;
  ctx.save();
  ctx.lineCap = 'round';
  // shadow
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(base.x + 3, base.y + 4); ctx.quadraticCurveTo(cx + 3, cy + 4, tip.x + 3, tip.y + 4); ctx.stroke();
  // blank: thick at butt, thin at tip (two passes)
  ctx.strokeStyle = colors[0]; ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.quadraticCurveTo(cx, cy, (cx + tip.x) / 2, (cy + tip.y) / 2); ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.quadraticCurveTo(cx, cy, tip.x, tip.y); ctx.stroke();
  ctx.strokeStyle = colors[1]; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.quadraticCurveTo(cx, cy, tip.x, tip.y); ctx.stroke();
  // cork handle
  const hx = base.x + (cx - base.x) * 0.22, hy = base.y + (cy - base.y) * 0.22;
  ctx.strokeStyle = '#b48a5a'; ctx.lineWidth = 4.2;
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(hx, hy); ctx.stroke();
  // reel
  const rx = base.x + (cx - base.x) * 0.3 + nx * 4, ry = base.y + (cy - base.y) * 0.3 + ny * 4;
  const rg = ctx.createRadialGradient(rx - 1.5, ry - 1.5, 0.5, rx, ry, 5);
  rg.addColorStop(0, '#e6eaee'); rg.addColorStop(1, '#5e666e');
  ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(rx, ry, 4.4, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#2b3036'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + Math.cos(spin) * 5.5, ry + Math.sin(spin) * 5.5); ctx.stroke();
  // line guides
  ctx.fillStyle = '#c9ced3';
  for (const k of [0.45, 0.65, 0.82]) {
    const a = 1 - k;
    const gx = a * a * base.x + 2 * a * k * cx + k * k * tip.x, gy = a * a * base.y + 2 * a * k * cy + k * k * tip.y;
    ctx.beginPath(); ctx.arc(gx, gy, 1, 0, TAU); ctx.fill();
  }
  ctx.restore();
  return { cx, cy };
}

/** Rod holder post stuck into the dock. */
export function rodHolder(ctx, x, y) {
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x - 1, y + 2, 5, 4);
  const g = ctx.createLinearGradient(x - 2, 0, x + 3, 0);
  g.addColorStop(0, '#3a3f45'); g.addColorStop(0.5, '#8a929a'); g.addColorStop(1, '#3a3f45');
  ctx.fillStyle = g; ctx.fillRect(x - 2, y - 10, 4, 14);
}
