import assert from 'node:assert/strict';
import test from 'node:test';
import { besideEachOther, newestWritten, partsInView } from './thinkingParts.ts';

test('side by side only with room and with both to show', () => {
  const both = { room: true, thoughts: 1, notes: 1, files: 0 };
  assert.equal(besideEachOther(both), true);
  assert.equal(besideEachOther({ ...both, notes: 0, files: 1 }), true, 'a file is kept as a note is');
  assert.equal(besideEachOther({ ...both, room: false }), false);
  assert.equal(besideEachOther({ ...both, thoughts: 0 }), false);
  assert.equal(besideEachOther({ ...both, notes: 0 }), false);
});

test('a view shows its own part alone, and both where they stand beside each other', () => {
  assert.deepEqual(partsInView('list', false), { thoughts: true, notes: false });
  assert.deepEqual(partsInView('notes', false), { thoughts: false, notes: true });
  for (const v of ['list', 'notes'] as const) assert.deepEqual(partsInView(v, true), { thoughts: true, notes: true });
  for (const b of [true, false]) assert.deepEqual(partsInView('canvas', b), { thoughts: true, notes: false });
});

test('newest first; one with no day yet is the newest; the given list is not changed', () => {
  const given = [{ id: 'old', createdAt: '2026-01-01' }, { id: 'none' }, { id: 'new', createdAt: '2026-02-01' }];
  assert.deepEqual(newestWritten(given).map((x) => x.id), ['none', 'new', 'old']);
  assert.equal(given[0].id, 'old');
});
