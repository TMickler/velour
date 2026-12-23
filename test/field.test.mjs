import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sim from '../sim.js';
import { draftFactor, createField, advanceField, position, results, ordinal, BIKE_M } from '../field.js';

const settings = sim.DEFAULT_SETTINGS;

// A test rider who goes hard off the line, then holds the wheel in front, like a person would.
const follower = (field) => () => {
  const you = field.you;
  if (field.t < 6) return 320;
  const front = field.riders
    .filter((r) => r.pos > you.pos && Math.abs(r.laneNow - you.laneNow) < 0.6)
    .sort((a, b) => a.pos - b.pos)[0];
  if (!front) return 250;
  const gap = front.pos - BIKE_M - you.pos;
  const target = front.ride.v + Math.max(-1, Math.min(1.5, (gap - 0.6) * 0.5));
  return Math.max(80, Math.min(330, sim.powerFor(you.ride.v, target, 2, settings, you.draft)));
};

test('drafting saves most close up and fades with distance', () => {
  assert.ok(draftFactor(0.5) < 0.75);
  assert.ok(draftFactor(2) > draftFactor(0.5));
  assert.ok(draftFactor(10) > 0.98);
  assert.equal(draftFactor(-1), 1, 'side by side');
  assert.ok(draftFactor(0.5, 3) < draftFactor(0.5, 1));
});

test('the same seed gives the same race', () => {
  const run = () => {
    const field = createField({ watts: 250, settings, seed: 7 });
    advanceField(field, 120, () => 250);
    return field.riders.map((r) => r.pos.toFixed(3)).join();
  };
  assert.equal(run(), run());
});

test('a field race finishes, keeps together, and nobody rides through anybody', () => {
  const field = createField({ watts: 250, settings, seed: 3 });
  let drafted = 0;
  const follow = follower(field);
  for (let t = 1; !field.you.ride.finished && t < 400; t += 1) {
    advanceField(field, t, follow);
    if (field.you.draft < 0.85) drafted += 1;
    for (const a of field.riders) {
      for (const b of field.riders) {
        if (a !== b && Math.abs(a.pos - b.pos) < BIKE_M && !a.ride.finished && !b.ride.finished) {
          assert.ok(Math.abs(a.laneNow - b.laneNow) > 0.3 || t < 15, `${a.name} and ${b.name} overlap at ${t} s`);
        }
      }
    }
  }
  assert.ok(field.you.ride.finished);
  assert.ok(drafted > 20, `you sat on a wheel for ${drafted} s`);
  const order = results(field);
  assert.ok(order.every((r) => r.ride.finished));
  assert.equal(order.length, 7);
  const spread = order.at(-1).ride.t - order[0].ride.t;
  assert.ok(spread < 40, `field spread over ${spread.toFixed(1)} s`);
  assert.ok(order[0].ride.t < 200 && order[0].ride.t > 130, `winner took ${order[0].ride.t}`);
});

test('holding a wheel is faster than the same average power alone', () => {
  const field = createField({ watts: 250, settings, seed: 52 });
  const follow = follower(field);
  for (let t = 1; !field.you.ride.finished && t < 400; t += 1) advanceField(field, t, follow);
  const avg = field.you.ride.joules / field.you.ride.t;
  const alone = sim.advance(sim.createRide(settings), 400, () => avg);
  assert.ok(field.you.ride.t < alone.t - 3, `${field.you.ride.t.toFixed(1)} s at ${avg.toFixed(0)} W vs ${alone.t.toFixed(1)} s alone`);
});

test('a much stronger rider wins', () => {
  const field = createField({ watts: 200, settings, seed: 5 });
  advanceField(field, 400, () => 360);
  assert.equal(position(field), 1);
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
});
