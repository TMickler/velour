import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as plan from '../workouts.js';

test('every workout warms up, cools down and fits in 20 minutes', () => {
  for (const w of plan.WORKOUTS) {
    assert.equal(w.steps[0].label, 'Warm up');
    assert.equal(w.steps.at(-1).label, 'Cool down');
    assert.ok(plan.totalSeconds(w.steps) <= 20 * 60);
  }
});

test('the clock carries over between steps and finishes', () => {
  const run = plan.createRun(plan.WORKOUTS[0]);
  plan.advanceRun(run, 185);
  assert.equal(run.index, 1);
  assert.equal(run.left, 25);
  assert.equal(plan.secondsRemaining(run), plan.totalSeconds(run.steps) - 185);
  plan.advanceRun(run, 5000);
  assert.ok(run.done);
  assert.equal(plan.secondsRemaining(run), 0);
});

test('targets scale with FTP and intensity, within limits', () => {
  assert.equal(plan.targetWatts(130, 200, 100), 260);
  assert.equal(plan.targetWatts(130, 200, 105), 273);
  assert.equal(plan.targetWatts(150, 500, 130), 800);
});
