import test from 'node:test';
import assert from 'node:assert/strict';
import { TrackPath, computeLayout, slotAt, slotRect } from '../js/render/layout.js';

test('track path is continuous and loops', () => {
  const p = new TrackPath(10, 10, 300, 500, 80);
  let prev = p.at(0);
  const steps = 2000;
  for (let i = 1; i <= steps; i++) {
    const q = p.at((p.length * i) / steps);
    const d = Math.hypot(q.x - prev.x, q.y - prev.y);
    assert.ok(d < (p.length / steps) * 1.01 + 1e-6, `jump at step ${i}: ${d}`);
    prev = q;
  }
  const a = p.at(0), b = p.at(p.length);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6);
});

test('layout fits phone screens and slots map back', () => {
  for (const [W, H] of [[375, 430], [390, 600], [430, 700], [800, 600]]) {
    for (const slots of [12, 16, 20]) {
      const L = computeLayout(W, H, slots);
      assert.ok(L.grid.count >= slots, `count ${L.grid.count} < ${slots}`);
      assert.ok(L.grid.cell >= 36, `cell too small ${L.grid.cell} at ${W}x${H}/${slots}`);
      assert.ok(L.grid.y + L.grid.h <= L.strip.y + 1);
      for (let i = 0; i < slots; i++) {
        const r = slotRect(L, i);
        assert.equal(slotAt(L, r.cx, r.cy), i);
      }
    }
  }
});
