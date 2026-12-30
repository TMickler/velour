import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSolo, gapFor, group, ridden } from '../workoutride.js';
import { DEFAULT_SETTINGS } from '../sim.js';

const ride = (solo, watts, target, seconds) => {
  for (let t = 0; t < seconds; t += 1 / 60) solo = ridden(solo, watts, target, 200, DEFAULT_SETTINGS, 1 / 60);
  return solo;
};

test('holding the target keeps you on the wheel, falling short lets the group go', () => {
  const on = ride(createSolo(), 200, 200, 60);
  assert.ok(Math.abs(on.gap - gapFor(200, 200)) < 0.1 && on.gap < 4);
  assert.ok(on.v * 3.6 > 35 && on.v * 3.6 < 48, `${on.v * 3.6} km/h`);
  const off = ride(on, 150, 200, 30);
  assert.ok(off.gap > 9, `${off.gap} m`);
  assert.ok(ride(off, 205, 200, 30).gap < 4, 'and back again');
  assert.ok(gapFor(400, 200) >= 3, 'never through them');
  assert.ok(gapFor(0, 200) <= 16, 'never out of sight');
});

test('when the clock is held the group waits, and you roll to a stop', () => {
  const solo = ride(ride(createSolo(), 200, 200, 60), 0, 0, 600);
  assert.ok(solo.gap < 4 && solo.v < 0.5);
  const line = group(solo).map((r) => r.d - solo.d);
  assert.ok(line[1] - line[0] > 1.8 && line[2] - line[1] > 1.8, 'no wheels overlap');
});
