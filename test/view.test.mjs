import { test } from 'node:test';
import assert from 'node:assert/strict';

// The app versions its imports (sim.js?v=N); Node resolves those as ordinary files.
const { bankAt, surfacePoint } = await import('../view3d.js');

test('the top of the banking rises and falls gently, with no kinks', () => {
  let previous = null;
  let steepest = 0;
  let sharpest = 0;
  for (let d = 0; d <= 500; d += 0.5) {
    const slope = (surfacePoint(d + 0.5, 5.5).z - surfacePoint(d, 5.5).z) / 0.5;
    steepest = Math.max(steepest, Math.abs(slope));
    if (previous !== null) sharpest = Math.max(sharpest, Math.abs(slope - previous));
    previous = slope;
  }
  assert.ok(steepest < 0.1, `slope ${steepest}`);
  assert.ok(sharpest < 0.015, `change of slope ${sharpest}`);
});

test('banking is shallow mid-straight and full mid-bend', () => {
  const deg = (d) => Math.round((bankAt(d) * 180) / Math.PI);
  assert.equal(deg(0), 13);
  assert.equal(deg(62.5), 30);
});
