import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSolo, gapFor, group, ridden } from '../workoutride.js';
import { DEFAULT_SETTINGS } from '../sim.js';

const short = (watts, target) => (target ? 1 - watts / target : 0);
const ride = (solo, watts, target, seconds) => {
  for (let t = 0; t < seconds; t += 1 / 60) solo = ridden(solo, watts, short(watts, target), target / 200, DEFAULT_SETTINGS, 1 / 60);
  return solo;
};

test('holding the target keeps you on the wheel, falling short lets the group go', () => {
  const on = ride(createSolo(), 200, 200, 60);
  assert.ok(Math.abs(on.gap - gapFor(0)) < 0.1 && on.gap < 4);
  assert.ok(on.v * 3.6 > 35 && on.v * 3.6 < 48, `${on.v * 3.6} km/h`);
  const off = ride(on, 150, 200, 30);
  assert.ok(off.gap > 9, `${off.gap} m`);
  assert.ok(ride(off, 205, 200, 30).gap < 4, 'and back again');
  assert.ok(gapFor(-1) >= 3, 'never through them');
  assert.ok(gapFor(1) <= 16, 'never out of sight');
});

test('when the clock is held the group waits, and you roll to a stop', () => {
  const solo = ride(ride(createSolo(), 200, 200, 60), 0, 0, 600);
  assert.ok(solo.gap < 4 && solo.v < 0.5);
});

test('the group takes turns at the front, and nobody rides through anybody', () => {
  let solo = ride(createSolo(), 200, 200, 20);
  const leaders = new Set();
  let before = null;
  for (let i = 0; i < 60 * 60; i += 1) {
    solo = ridden(solo, 200, 0, 1, DEFAULT_SETTINGS, 1 / 60);
    const riders = group(solo);
    leaders.add([...riders].sort((a, b) => b.d - a.d)[0].colour);
    for (const a of riders) {
      assert.ok(a.d - solo.d > 2.5, 'nor through you');
      for (const b of riders) if (a !== b && Math.abs(a.d - b.d) < 1.8) assert.ok(Math.abs(a.offset - b.offset) > 0.6, 'side by side');
    }
    if (before) riders.forEach((r, k) => assert.ok(Math.abs(r.offset - before[k].offset) < 0.05 && Math.abs(r.d - before[k].d) < 0.5, 'no jumps'));
    before = riders;
  }
  assert.equal(leaders.size, 3);
});
