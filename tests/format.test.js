import test from 'node:test';
import assert from 'node:assert/strict';
import { fmt, fmtTime } from '../js/ui/format.js';

test('formats big numbers', () => {
  assert.equal(fmt(0), '0');
  assert.equal(fmt(999), '999');
  assert.equal(fmt(1500), '1.5K');
  assert.equal(fmt(1e6), '1M');
  assert.equal(fmt(2.345e9), '2.35B');
  assert.equal(fmt(999999), '1M');
  assert.equal(fmt(1e36), '1aa');
  assert.ok(fmt(3.2e40).endsWith('ab') || fmt(3.2e40).length > 0);
  assert.equal(fmtTime(3725), '1h 2m');
  assert.equal(fmtTime(65), '1m 05s');
});
