import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as plan from '../workouts.js';

test('every workout warms up and cools down; the short interval sessions fit in 20 minutes', () => {
  for (const w of plan.WORKOUTS) {
    assert.equal(w.steps[0].label, 'Warm up');
    assert.equal(w.steps.at(-1).label, 'Cool down');
    const limit = ['30-30', 'tabata', 'minutes', '2km'].includes(w.id) ? 20 : 50;
    assert.ok(plan.totalSeconds(w.steps) <= limit * 60, w.id);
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

test('the meter finds the best full minute', () => {
  const meter = plan.createMeter();
  for (let i = 0; i < 295; i += 1) meter.add(100, 0.2);
  assert.equal(meter.best, 0, 'under a minute does not count');
  for (let i = 0; i < 300; i += 1) meter.add(240, 0.2);
  for (let i = 0; i < 300; i += 1) meter.add(120, 0.2);
  assert.ok(Math.abs(meter.best - 240) < 0.5, `${meter.best}`);
  assert.equal(plan.ftpFromRamp(meter.best), 180);
});
