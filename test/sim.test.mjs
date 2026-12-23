import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sim from '../sim.js';

const ridden = (watts) =>
  sim.advance(sim.createRide(sim.DEFAULT_SETTINGS), 3600, () => watts);

test('300 W gives a believable 4 km', () => {
  const ride = ridden(300);
  assert.ok(ride.finished);
  assert.ok(ride.t > 300 && ride.t < 345, `took ${ride.t}`);
  assert.equal(ride.splits.length, 16);
  assert.equal(ride.d, 4000);
  assert.equal(ride.splits.at(-1), ride.t);
  assert.ok(ride.splits[0] > ride.splits[1] - ride.splits[0], 'standing start lap is slowest');
});

test('more power is faster, no power goes nowhere', () => {
  assert.ok(ridden(350).t < ridden(300).t);
  const idle = ridden(0);
  assert.equal(idle.d, 0);
  assert.equal(idle.finished, false);
});

test('result does not depend on how often it is advanced', () => {
  const ride = sim.createRide(sim.DEFAULT_SETTINGS);
  for (let t = 0; t <= 400; t += 0.0167) sim.advance(ride, t, () => 300);
  assert.ok(Math.abs(ride.t - ridden(300).t) < 0.06);
});

test('record round-trips and the ghost interpolates', () => {
  const record = sim.toRecord(ridden(300), '2026-12-23T00:00:00.000Z');
  assert.deepEqual(sim.parseRecord(JSON.stringify(record)), record);
  assert.equal(sim.parseRecord('{"app":"velour"}'), null);
  assert.equal(sim.parseRecord('nonsense'), null);
  assert.equal(sim.parseRecord(null), null);
  assert.equal(record.avgWatts, 300);
  assert.ok(Math.abs(sim.timeAtDistance(record.trace, 2000) - record.splits[7]) < 0.02);
  assert.ok(Math.abs(sim.distanceAtTime(record.trace, record.splits[7]) - 2000) < 0.5);
  assert.equal(sim.toCsv(record).split('\n')[16].split(',')[1], '4000');
});

test('the track is a closed 250 m loop', () => {
  let length = 0;
  for (let d = 0; d < 250; d += 0.1) {
    const a = sim.trackPoint(d);
    const b = sim.trackPoint(d + 0.1);
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    assert.ok(step < 0.11, `jump at ${d}`);
    length += step;
  }
  assert.ok(Math.abs(length - 250) < 0.1);
});

test('time and gap formatting', () => {
  assert.equal(sim.formatTime(71.234), '1:11.23');
  assert.equal(sim.formatTime(59.999), '1:00.00');
  assert.equal(sim.formatGap(-1.5), '−1.50');
});
