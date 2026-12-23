import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackCommand, FEELS } from '../control.js';

const grade = (bytes) => new DataView(bytes.buffer).getInt16(3, true) / 100;

test('trainer feel sets the climb, and a wheel takes some of it away', () => {
  assert.deepEqual([...trackCommand()], [0x11, 0, 0, 200, 0, 22, 14]);
  assert.equal(grade(trackCommand(1, FEELS.heavy)), 3);
  assert.equal(grade(trackCommand(0.7)), 1.4);
  assert.ok(grade(trackCommand(0.6, FEELS.light)) > 0, 'never downhill');
});
