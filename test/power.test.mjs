import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePowerMeasurement, parseCrank, createCrankMeter, parseBikeCadence, rollingAverage, toHex } from '../power.js';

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

test('crank data is found after the optional fields', () => {
  assert.equal(parseCrank(view(0x00, 0x00, 0xc8, 0x00)), null);
  // balance + wheel + crank present
  const packet = view(0x31, 0x00, 0xc8, 0x00, 50, 1, 2, 3, 4, 5, 6, 10, 0, 0x00, 0x04);
  assert.deepEqual(parseCrank(packet), { revs: 10, time: 1024 });
});

test('cadence from crank turns, across the counter wrap, and stopping', () => {
  const meter = createCrankMeter();
  assert.equal(meter({ revs: 65535, time: 65000 }, 0), null);
  assert.equal(meter({ revs: 1, time: (65000 + 1365) & 0xffff }, 1000), 90); // 2 turns in 1.333 s
  assert.equal(meter({ revs: 1, time: (65000 + 1365) & 0xffff }, 2000), 90, 'repeats hold the value');
  assert.equal(meter({ revs: 1, time: (65000 + 1365) & 0xffff }, 4000), 0);
});

test('cadence in indoor bike data', () => {
  assert.equal(parseBikeCadence(view(0x04, 0x00, 0x10, 0x0e, 180, 0)), 90); // speed then cadence
  assert.equal(parseBikeCadence(view(0x40, 0x00, 0x10, 0x0e, 200, 0)), null);
});
