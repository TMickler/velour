import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBackup, parseBackup, applyBackup } from '../backup.js';

function fakeStorage(start, limit = Infinity) {
  const map = new Map(Object.entries(start));
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i],
    getItem: (k) => map.get(k) ?? null,
    removeItem: (k) => map.delete(k),
    setItem: (k, v) => {
      if (v.length > limit) throw new Error('full');
      map.set(k, v);
    },
    all: () => Object.fromEntries(map),
  };
}

test('backs up and restores only its own keys', () => {
  const source = fakeStorage({ 'velour.ftp': '210', 'velour.history': '[]', 'other.app': 'x' });
  const backup = parseBackup(JSON.stringify(makeBackup(source, '2026-12-23T00:00:00Z')));
  assert.deepEqual(backup.data, { 'velour.ftp': '210', 'velour.history': '[]' });
  const target = fakeStorage({ 'velour.ftp': '150', 'velour.view': 'overhead', 'other.app': 'keep' });
  applyBackup(target, backup);
  assert.deepEqual(target.all(), { 'other.app': 'keep', 'velour.ftp': '210', 'velour.history': '[]' });
});

test('rejects files that are not backups', () => {
  for (const text of ['', 'nope', '{}', '{"app":"velour"}', '{"app":"velour-backup","version":1,"data":{}}',
    '{"app":"velour-backup","version":1,"data":{"other.app":"x"}}']) {
    assert.equal(parseBackup(text), null, text);
  }
});

test('a restore that cannot finish leaves things as they were', () => {
  const target = fakeStorage({ 'velour.ftp': '150' }, 5);
  assert.throws(() => applyBackup(target, { data: { 'velour.ftp': '200', 'velour.history': 'x'.repeat(50) } }));
  assert.deepEqual(target.all(), { 'velour.ftp': '150' });
});
