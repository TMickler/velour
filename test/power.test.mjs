import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePowerMeasurement, rollingAverage, toHex } from '../power.js';

const view = (...bytes) => new DataView(Uint8Array.from(bytes).buffer);

test('reads power after the flags', () => {
  assert.deepEqual(parsePowerMeasurement(view(0x00, 0x00, 0xfa, 0x00)), { flags: 0, watts: 250 });
});

test('power is signed and extra fields are ignored', () => {
  assert.equal(parsePowerMeasurement(view(0x30, 0x00, 0xff, 0xff, 1, 2, 3, 4)).watts, -1);
});

test('short packets are rejected', () => {
  assert.equal(parsePowerMeasurement(view(0x00, 0x00, 0x01)), null);
});

test('rolling average only counts the window', () => {
  const samples = [{ t: 0, watts: 900 }, { t: 5000, watts: 200 }, { t: 6000, watts: 301 }];
  assert.equal(rollingAverage(samples, 6000, 3000), 251);
  assert.equal(rollingAverage(samples, 20000, 3000), null);
});

test('hex dump', () => {
  assert.equal(toHex(view(0, 255, 16)), '00 ff 10');
});
