import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHeartRate, zoneRange, zoneOf, createSession, trackSession } from '../heart.js';

const view = (...bytes) => new DataView(Uint8Array.from(bytes).buffer);

test('reads 8 and 16 bit heart rates and ignores lost contact', () => {
  assert.equal(parseHeartRate(view(0x00, 142)), 142);
  assert.equal(parseHeartRate(view(0x01, 0x2c, 0x01)), 300);
  assert.equal(parseHeartRate(view(0x00, 0)), null);
  assert.equal(parseHeartRate(view(0x01, 5)), null);
});

test('zones meet without gaps or overlaps', () => {
  assert.deepEqual(zoneRange(2, 180), [108, 125]);
  assert.equal(zoneRange(3, 180)[0], 126);
  assert.equal(zoneOf(125, 180), 2);
  assert.equal(zoneOf(126, 180), 3);
  assert.equal(zoneOf(80, 180), 0);
  assert.equal(zoneOf(200, 180), 5);
});

test('only time in the zone counts toward the target', () => {
  const session = createSession(2, 10);
  assert.equal(trackSession(session, 5, 90, 180), 'below');
  assert.equal(trackSession(session, 6, 115, 180), 'in');
  assert.equal(trackSession(session, 5, 150, 180), 'above');
  assert.equal(session.inZone, 6);
  assert.equal(session.total, 16);
  trackSession(session, 9, 115, 180);
  assert.ok(session.done);
  assert.equal(session.inZone, 10);
});
