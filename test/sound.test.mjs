import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crowdLevel } from '../sound.js';

test('the crowd gets louder when it is close and near the end', () => {
  const far = crowdLevel({ closeM: 80, lapsToGo: 5, toGo: 1200 });
  const close = crowdLevel({ closeM: 1, lapsToGo: 5, toGo: 1200 });
  const bell = crowdLevel({ closeM: 80, lapsToGo: 1, toGo: 240 });
  const line = crowdLevel({ closeM: 1, lapsToGo: 1, toGo: 50 });
  assert.ok(far < close && far < bell && bell < line);
  assert.ok(line <= 1);
  assert.equal(crowdLevel({ closeM: Infinity, lapsToGo: 8, toGo: 2000 }), crowdLevel({ closeM: 500, lapsToGo: 8, toGo: 2000 }));
});
