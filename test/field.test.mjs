import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sim from '../sim.js';
import { advice, shownAt, draftFactor, createField, rollUp, advanceField, position, results, ordinal, between, BIKE_M } from '../field.js';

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
  assert.ok(draftFactor(30) > 0.98);
  assert.equal(draftFactor(-1), 1, 'side by side');
  assert.ok(draftFactor(0.5, 3) < draftFactor(0.5, 1));
});

test('a rolling start brings the bunch to the line together and at speed', () => {
  const field = createField({ watts: 185, settings, seed: 2, raceM: 5000 });
  rollUp(field, field.easyS);
  assert.ok(Math.max(...field.riders.map((r) => r.pos)) <= -250);
  assert.equal(field.you.ride.v, 0);
  rollUp(field, 0);
  const front = Math.max(...field.riders.map((r) => r.pos));
  assert.ok(Math.abs(front) < 0.01, `front at ${front}`);
  assert.ok(field.you.ride.v > 6);
  assert.ok(field.riders.every((r) => r.pos > -12));
  advanceField(field, 900, () => 185);
  assert.ok(field.you.ride.finished);
  assert.equal(field.you.ride.splits.length, 20);
});

test('the shelter takes a moment to build', () => {
  const field = createField({ watts: 185, settings, seed: 2 });
  advanceField(field, 0.2, () => 170);
  const early = field.you.draft;
  advanceField(field, 5, () => 170);
  assert.ok(early > 0.9 && field.you.draft < 0.8, `${early} then ${field.you.draft}`);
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

test('easing off on a wheel is faster than the same average power alone', () => {
  for (const seed of [1, 2, 3, 4, 5, 52]) {
    const field = createField({ watts: 250, settings, seed });
    const power = () => (field.t < 6 ? 320 : field.you.draft < 0.9 ? 190 : 260);
    for (let t = 1; !field.you.ride.finished && t < 400; t += 1) advanceField(field, t, power);
    const avg = field.you.ride.joules / field.you.ride.t;
    const alone = sim.advance(sim.createRide(settings), 400, () => avg);
    assert.ok(field.you.ride.t < alone.t - 3, `seed ${seed}: ${field.you.ride.t.toFixed(1)} s at ${avg.toFixed(0)} W vs ${alone.t.toFixed(1)} s alone`);
  }
});

// This rider never reacts to anything. Without help holding a wheel it drafted about 9% of the time.
test('uneven power still holds a wheel, and a clear push comes past it', () => {
  let on = 0;
  let total = 0;
  for (let seed = 1; seed <= 10; seed += 1) {
    const field = createField({ watts: 185, settings, seed });
    for (let t = 1; field.you.ride.d < 1700; t += 1) {
      const watts = t < 8 ? 270 : 165 + 25 * Math.sin(t * 1.7);
      advanceField(field, t, () => watts);
      if (t < 15) continue;
      total += 1;
      if (field.you.draft < 0.9) on += 1;
    }
  }
  assert.ok(on / total > 0.45, `on a wheel ${((100 * on) / total).toFixed(0)}% of the time`);

  const field = createField({ watts: 185, settings, seed: 1 });
  for (let t = 1; t <= 90; t += 1) advanceField(field, t, () => (t < 8 ? 270 : t < 50 ? 165 : 300));
  assert.equal(position(field), 1);
});

test('a much stronger rider wins', () => {
  const field = createField({ watts: 200, settings, seed: 5 });
  advanceField(field, 400, () => 360);
  assert.equal(position(field), 1);
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
});

test('a lapped rider is still there: you go round them, and they give shelter', () => {
  const field = createField({ watts: 200, settings, seed: 5, count: 1, raceM: 10000 });
  const [you, slow] = field.riders;
  slow.cp = 60;
  slow.peak = 70;
  let passes = 0;
  let sheltered = 0;
  for (let t = 0.5; !you.ride.finished && t < 1500; t += 0.5) {
    const before = between(you, slow);
    advanceField(field, t, () => 330);
    const gap = between(you, slow);
    if (you.pos - slow.pos < 125) continue; // not lapped yet
    if (before > 0 && gap <= 0 && before < 20) passes += 1;
    if (Math.abs(gap) < BIKE_M) assert.ok(Math.abs(you.laneNow - slow.laneNow) > 0.5, `through each other at ${t} s`);
    if (gap > BIKE_M && gap < 6 && you.draft < 0.97) sheltered += 1;
  }
  assert.ok(passes >= 2, `lapped ${passes} times`);
  assert.ok(sheltered >= 1);
});

test('what is drawn glides between the steps, sideways too', () => {
  const field = createField({ watts: 200, settings, seed: 4, raceM: 3000 });
  const before = new Map();
  for (let n = 1; n < 60 * 90; n += 1) {
    const t = n / 60;
    advanceField(field, t, () => (t < 8 ? 290 : 185));
    for (const r of field.riders) {
      const at = shownAt(field, r, t);
      const was = before.get(r);
      const side = was ? at.lane - was.lane : 0;
      if (t > 1) {
        assert.ok(at.pos > was.pos, 'never standing still or going back');
        assert.ok(Math.abs(side) < 0.045 && Math.abs(side - was.side) < 0.012, `${r.name} jolts sideways at ${t.toFixed(2)} s`);
      }
      before.set(r, { ...at, side });
    }
  }
});

test('sitting in, you are never left on the front for long, and the advice fits', () => {
  let front = 0;
  let total = 0;
  const kinds = new Set();
  for (let seed = 1; seed <= 8; seed += 1) {
    const field = createField({ watts: 200, settings, seed, raceM: 3000 });
    let run = 0;
    for (let t = 1; field.raceM - field.you.ride.d > 300; t += 1) {
      advanceField(field, t, () => (t < 8 ? 290 : 185 + 20 * Math.sin(t * 1.7)));
      const now = advice(field);
      kinds.add(now.kind);
      if (now.kind === 'wheel') assert.ok(position(field) > 1);
      if (t < 25) continue;
      total += 1;
      run = now.kind === 'hand' || now.kind === 'lead' ? run + 1 : 0;
      if (run) front += 1;
      assert.ok(run < 25, `left in front for ${run} s`);
    }
    advanceField(field, field.t + 5, () => 400);
    assert.equal(advice(field).kind, 'sprint');
  }
  assert.ok(front / total < 0.12, `in front ${((100 * front) / total).toFixed(0)}% of the time`);
  assert.ok(kinds.has('wheel'), [...kinds].join());
});

test('push to lead, ease off, and someone takes over with you on their wheel', () => {
  for (let seed = 1; seed <= 8; seed += 1) {
    const field = createField({ watts: 200, settings, seed, raceM: 5000 });
    const until = (kind, watts, most) => {
      const end = field.t + most;
      while (advice(field)?.kind !== kind && field.t < end) advanceField(field, field.t + 0.5, () => watts);
      assert.equal(advice(field)?.kind, kind, `seed ${seed}`);
    };
    until('wheel', 185, 30);
    until('lead', 290, 40);
    until('through', 180, 25);
    until('wheel', 180, 25);
  }
});
