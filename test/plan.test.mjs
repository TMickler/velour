import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as plan from '../plan.js';
import { WORKOUTS } from '../workouts.js';

test('every session has a name and a reason', () => {
  const list = plan.sessions();
  assert.equal(list.length, 13);
  for (const s of list) {
    assert.ok(plan.sessionName(s).length > 3);
    assert.ok(s.why.length > 10);
  }
  assert.equal(list.at(-2).id, 'ramp');
});

test('marking moves the plan on, and finishing it', () => {
  let state = plan.createState('2026-12-01T10:00:00Z', 200);
  assert.equal(plan.nextIndex(state), 0);
  state = plan.mark(state, 0, 'done', '2026-12-01T18:00:00Z');
  state = plan.mark(state, 1, 'skipped', '2026-12-02T18:00:00Z');
  assert.equal(plan.nextIndex(state), 2);
  assert.ok(plan.rodeToday(state, '2026-12-01T20:00:00Z'));
  assert.ok(!plan.rodeToday(state, '2026-12-02T20:00:00Z'), 'a skip is not a ride');
  for (let i = 2; i < 13; i += 1) state = plan.mark(state, i, 'done', '2026-12-20T18:00:00Z');
  assert.equal(plan.nextIndex(state), -1);
  assert.deepEqual(plan.parseState(JSON.stringify(state)), state);
  assert.equal(plan.parseState('nope'), null);
});

test('only the right ride ticks a session off', () => {
  const [easy, minutes, raceSteady] = plan.sessions();
  const name = WORKOUTS.find((w) => w.id === 'endurance30').name;
  assert.ok(plan.completes(easy, { type: 'workout', name, seconds: 1800 }));
  assert.ok(!plan.completes(easy, { type: 'workout', name, seconds: 600 }), 'most of it must be ridden');
  assert.ok(!plan.completes(minutes, { type: 'workout', name, seconds: 1800 }));
  assert.ok(plan.completes(raceSteady, { type: 'race', name: '2 km vs computer' }));
  const field = plan.sessions().find((s) => s.opponent === 'field');
  assert.ok(!plan.completes(field, { type: 'race', name: '2 km vs computer' }));
  assert.ok(plan.completes(field, { type: 'race', name: '2 km scratch race, 2nd of 7' }));
  const ramp = plan.sessions().find((s) => s.id === 'ramp');
  assert.ok(plan.completes(ramp, { type: 'ftp', ftp: 230 }));
});
