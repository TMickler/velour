import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST_M, gearOf, lineOf, rockOf } from '../wander.js';

const riders = [0, 1, 2, 3, 4, 5, 99];
const metres = Array.from({ length: 4000 }, (_, i) => i * 0.5);

test('riders wander, each their own way, and never into the next lane', () => {
  for (const r of riders) {
    const line = metres.map((d) => lineOf(r, d));
    assert.ok(Math.max(...line.map(Math.abs)) < MOST_M);
    assert.ok(Math.max(...line) - Math.min(...line) > 0.08, 'it shows');
    for (let i = 1; i < line.length; i += 1) assert.ok(Math.abs(line[i] - line[i - 1]) < 0.05, 'no jumps');
  }
  assert.ok(new Set(riders.map((r) => gearOf(r).toFixed(2))).size > 4, 'different gears');
});

test('a sprint throws the bike about more than cruising', () => {
  for (const r of riders) {
    const most = (effort) => Math.max(...metres.map((d) => Math.abs(rockOf(r, d, effort))));
    assert.ok(most(0.7) < 0.035);
    assert.ok(most(2) > 3 * most(0.7) && most(2) < 0.17);
  }
});
