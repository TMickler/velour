import { test } from 'node:test';
import assert from 'node:assert/strict';

const { kneeAt, legs, placeRider } = await import('../rider.js');

test('knees bend forwards and both leg bones keep their length', () => {
  const hip = [-0.185, 0, 0.985];
  for (let a = 0; a < 6.28; a += 0.2) {
    const ankle = [-0.1 + 0.165 * Math.cos(a), 0, 0.39 + 0.165 * Math.sin(a)];
    const knee = kneeAt(hip, ankle);
    const far = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);
    assert.ok(Math.abs(far(hip, knee) - 0.425) < 0.003 && Math.abs(far(knee, ankle) - 0.425) < 0.003);
    assert.ok(knee[0] > (hip[0] + ankle[0]) / 2, 'in front of the leg');
  }
});

test('every step of the pedal stroke has the same shape of mesh, above the boards', () => {
  const first = legs(0);
  for (const turn of [0.25, 0.5, 0.8]) {
    const m = legs(turn);
    assert.equal(m.data.length, first.data.length);
    assert.ok(m.data.every(Number.isFinite));
    for (let i = 2; i < m.data.length; i += 8) assert.ok(m.data[i] > 0.02, `height ${m.data[i]}`);
  }
});

test('a rider tips to the left, towards the infield', () => {
  const m = placeRider([0, 0, 0], [1, 0, 0], 0.5);
  assert.ok(m[9] < 0 && m[10] > 0.8); // up leans away from the right-hand side
});
