import { test } from 'node:test';
import assert from 'node:assert/strict';

// The app versions its imports (sim.js?v=N); Node resolves those as ordinary files.
const { bankAt, roundTo, surfacePoint, turning } = await import('../view3d.js');

test('the top of the banking rises and falls gently, with no kinks', () => {
  let previous = null;
  let steepest = 0;
  let sharpest = 0;
  for (let d = 0; d <= 500; d += 0.5) {
    const slope = (surfacePoint(d + 0.5, 6.5).z - surfacePoint(d, 6.5).z) / 0.5;
    steepest = Math.max(steepest, Math.abs(slope));
    if (previous !== null) sharpest = Math.max(sharpest, Math.abs(slope - previous));
    previous = slope;
  }
  assert.ok(steepest < 0.17, `slope ${steepest}`);
  assert.ok(sharpest < 0.02, `change of slope ${sharpest}`);
});

test('banking is shallow mid-straight and full mid-bend', () => {
  const deg = (d) => Math.round((bankAt(d) * 180) / Math.PI);
  assert.equal(deg(0), 12);
  assert.equal(deg(62.5), 42);
});

test('riders are upright mid-straight and lean in the bend', () => {
  assert.ok(Math.abs(turning(0)) < 0.01);
  assert.ok(Math.abs(turning(62.5) - 1) < 0.01);
});

test('riders a lap up or down are placed where they are on the track', () => {
  assert.ok(Math.abs(roundTo(110, 100) - 110) < 1e-6);
  assert.ok(Math.abs(roundTo(860, 1100) - 1110) < 1e-6, 'a lap down, ten metres ahead');
  assert.ok(Math.abs(roundTo(1360, 1100) - 1110) < 1e-6, 'a lap up');
  assert.ok(Math.abs(roundTo(99.5, 100) - 99.5) < 1e-6, 'alongside');
  assert.ok(roundTo(95, 100) > 300, 'just behind: out of sight');
});
