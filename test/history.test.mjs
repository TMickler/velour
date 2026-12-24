import test from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
globalThis.window = new EventTarget();
const { addEntry, adoptRides, findRide, keepRide, loadHistory, removeEntry, thin } = await import('../history.js');
const sim = await import('../sim.js');

const ridden = (metres, date) => ({ ...sim.computerRide(250, 'steady', sim.DEFAULT_SETTINGS, metres), app: 'velour', version: 1, date, avgWatts: 250 });

test('a kept ride still has its laps, finish and average power', () => {
  const record = ridden(2000, '2026-01-02T00:00:00.000Z');
  const kept = thin(record);
  assert.ok(kept.trace.length < record.trace.length / 3);
  assert.deepEqual(kept.trace.at(-1).slice(0, 2), record.trace.at(-1).slice(0, 2));
  for (const t of [20, 60.4, 120]) assert.ok(Math.abs(sim.distanceAtTime(kept.trace, t) - sim.distanceAtTime(record.trace, t)) < 0.5);
  keepRide(record);
  assert.equal(findRide(record.date).time, record.time);
  assert.equal(findRide('nope'), null);
});

test('deleting takes the ride out of the list and its record', () => {
  const date = '2026-01-02T00:00:00.000Z';
  addEntry({ type: 'race', date, name: '2 km', seconds: 1, avgWatts: 1 });
  addEntry({ type: 'ftp', date: '2026-01-03T00:00:00.000Z', ftp: 200, bestMinute: 260 });
  removeEntry(loadHistory()[0]);
  assert.deepEqual(loadHistory().map((e) => e.type), ['ftp']);
  assert.equal(findRide(date), null);
});

test('old bests are taken in, and the oldest go when it fills up', () => {
  data.clear();
  data.set('velour.best.2000', JSON.stringify(ridden(2000, '2025-01-01T00:00:00.000Z')));
  adoptRides();
  data.delete('velour.best.2000');
  assert.ok(findRide('2025-01-01T00:00:00.000Z'));
  const long = ridden(10000, '');
  for (let i = 0; i < 120; i += 1) keepRide({ ...long, date: `2026-02-01T00:00:00.${String(i).padStart(3, '0')}Z` });
  assert.ok(data.get('velour.rides').length < 1.3e6);
  assert.equal(findRide('2025-01-01T00:00:00.000Z'), null);
  assert.ok(findRide('2026-02-01T00:00:00.119Z'));
});
