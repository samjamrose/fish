// Lightweight particle + floating text system drawn on the game canvas.
const TAU = Math.PI * 2;

export class Effects {
  constructor() {
    this.parts = [];
    this.texts = [];
    this.rings = [];
    this.flash = 0;
    this.shake = 0;
  }

  bubble(x, y, size = 3) {
    if (this.parts.length > 400) return;
    this.parts.push({ kind: 'bubble', x, y, vx: (Math.random() - 0.5) * 8, vy: -10 - Math.random() * 14, r: size * (0.6 + Math.random() * 0.6), life: 0, max: 0.8 + Math.random() * 0.6 });
  }

  splash(x, y, color = '#ffffff', n = 10, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const v = (60 + Math.random() * 90) * power;
      this.parts.push({ kind: 'drop', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 1.5 + Math.random() * 2.5, g: 260, life: 0, max: 0.5 + Math.random() * 0.4, color });
    }
    this.ring(x, y, color, 26 * power, 0.5);
  }

  sparkle(x, y, color = '#fff6a0', n = 14, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = (50 + Math.random() * 120) * power;
      this.parts.push({ kind: 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 2 + Math.random() * 3.5, g: 40, life: 0, max: 0.6 + Math.random() * 0.5, color, rot: Math.random() * TAU });
    }
  }

  confetti(x, y, n = 40) {
    const cols = ['#ff5d73', '#ffd23f', '#3ee0a1', '#4fc3f7', '#b07cff', '#ff9f43'];
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6;
      const v = 160 + Math.random() * 220;
      this.parts.push({ kind: 'confetti', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 3 + Math.random() * 3, g: 380, life: 0, max: 1.3 + Math.random() * 0.8, color: cols[i % cols.length], rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 14 });
    }
  }

  coins(x, y, tx, ty, n = 6) {
    for (let i = 0; i < n; i++) {
      this.parts.push({ kind: 'coin', x: x + (Math.random() - 0.5) * 20, y: y + (Math.random() - 0.5) * 20, sx: x, sy: y, tx, ty, life: -i * 0.04, max: 0.7, r: 6 });
    }
  }

  ring(x, y, color = '#fff', radius = 30, max = 0.5, width = 3) {
    this.rings.push({ x, y, color, radius, life: 0, max, width });
  }

  text(x, y, str, { color = '#fff', size = 16, stroke = '#1b2a3a', life = 1.0, vy = -40, bold = true, icon = null } = {}) {
    if (this.texts.length > 60) this.texts.shift();
    this.texts.push({ x, y, str, color, size, stroke, life: 0, max: life, vy, bold, icon });
  }

  update(dt) {
    for (const p of this.parts) {
      p.life += dt;
      if (p.life < 0) continue;
      if (p.kind === 'coin') continue;
      p.vy += (p.g || 0) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.vr) p.rot += p.vr * dt;
      if (p.kind === 'bubble') p.vx *= 0.96;
    }
    this.parts = this.parts.filter((p) => p.life < p.max);
    for (const t of this.texts) { t.life += dt; t.y += t.vy * dt * (1 - t.life / t.max); }
    this.texts = this.texts.filter((t) => t.life < t.max);
    for (const r of this.rings) r.life += dt;
    this.rings = this.rings.filter((r) => r.life < r.max);
    this.flash = Math.max(0, this.flash - dt * 2);
    this.shake = Math.max(0, this.shake - dt * 3);
  }

  draw(ctx, coinImg) {
    for (const r of this.rings) {
      const k = r.life / r.max;
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - k) + 0.5;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.radius * (0.3 + k), 0, TAU); ctx.stroke();
    }
    for (const p of this.parts) {
      if (p.life < 0) continue;
      const k = p.life / p.max;
      if (p.kind === 'bubble') {
        ctx.globalAlpha = 0.7 * (1 - k);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath(); ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.35, 0, TAU); ctx.fill();
      } else if (p.kind === 'drop') {
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 - k * 0.5), 0, TAU); ctx.fill();
      } else if (p.kind === 'star') {
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = p.color;
        drawStar(ctx, p.x, p.y, p.r * (1 - k * 0.3), p.rot + k * 3);
      } else if (p.kind === 'confetti') {
        ctx.globalAlpha = Math.min(1, 2 * (1 - k));
        ctx.fillStyle = p.color;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r); ctx.restore();
      } else if (p.kind === 'coin') {
        const e = k * k * (3 - 2 * k);
        const x = p.x + (p.tx - p.x) * e;
        const y = p.y + (p.ty - p.y) * e - Math.sin(k * Math.PI) * 40;
        ctx.globalAlpha = 1;
        if (coinImg) ctx.drawImage(coinImg, x - 8, y - 8, 16, 16);
      }
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      const k = t.life / t.max;
      const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.5 : k < 0.25 ? 1.1 - ((k - 0.15) / 0.1) * 0.1 : 1;
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      ctx.font = `${t.bold ? '900' : '700'} ${Math.round(t.size * pop)}px "Baloo 2", "Nunito", system-ui, sans-serif`;
      ctx.lineWidth = Math.max(3, t.size * 0.22);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = t.stroke;
      let x = t.x;
      if (t.icon) {
        const w = ctx.measureText(t.str).width;
        const s = t.size * pop * 1.05;
        ctx.drawImage(t.icon, x - w / 2 - s * 0.6 - 2, t.y - s / 2, s, s);
        x += s * 0.35;
      }
      ctx.strokeText(t.str, x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, x, t.y);
    }
    ctx.globalAlpha = 1;
  }
}

export function drawStar(ctx, x, y, r, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}
