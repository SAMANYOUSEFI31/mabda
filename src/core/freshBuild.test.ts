import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOf, shouldReload } from './freshBuild';

const quiet = { dialogOpen: false, editing: false, unsavedText: false };

test('buildOf reads the hashed entry script of a page', () => {
  assert.equal(buildOf('<script type="module" crossorigin src="/assets/index-LUCm7Ar-.js"></script>'), 'index-LUCm7Ar-');
  assert.equal(buildOf('<html>no build</html>'), null);
});

test('a new build reloads only when nothing is in hand', () => {
  assert.equal(shouldReload('index-a', 'index-a', quiet), false);
  assert.equal(shouldReload('index-a', 'index-b', quiet), true);
  assert.equal(shouldReload('index-a', 'index-b', { ...quiet, dialogOpen: true }), false);
  assert.equal(shouldReload('index-a', 'index-b', { ...quiet, editing: true }), false);
  assert.equal(shouldReload('index-a', 'index-b', { ...quiet, unsavedText: true }), false);
  // an unknown build (development, a failed fetch) never reloads
  assert.equal(shouldReload(null, 'index-b', quiet), false);
  assert.equal(shouldReload('index-a', null, quiet), false);
});
