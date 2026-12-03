import test from 'node:test';
import assert from 'node:assert/strict';
import { clearDeviceData } from './deviceData';

test('sign-out clears account preferences and drafts, preserving unrelated origin storage', () => {
  const values = new Map([
    ['mabda.wasIn', '1'], ['mabda.quickDraft.w', 'private thought'],
    ['mabda.truthDraft.w', 'private truth'], ['mabda_visit', 'visit'],
    ['mabda.space', 'w'], ['another-app', 'keep'],
  ]);
  clearDeviceData({
    get length() { return values.size; },
    key: (i) => [...values.keys()][i] ?? null,
    removeItem: (key) => { values.delete(key); },
  });
  assert.deepEqual([...values], [['another-app', 'keep']]);
});

test('a blocked browser cleanup propagates the error rather than claiming success', () => {
  assert.throws(() => clearDeviceData({
    length: 1, key: () => 'mabda.quickDraft.w',
    removeItem: () => { throw new Error('storage blocked'); },
  }), /storage blocked/);
});

test('deleting account data does not emit the cross-tab sign-out hint, but still removes drafts', () => {
  const values = new Map([['mabda.wasIn', '1'], ['mabda.truthDraft.w', 'draft']]);
  clearDeviceData({
    get length() { return values.size; },
    key: (i) => [...values.keys()][i] ?? null,
    removeItem: (key) => { values.delete(key); },
  }, true);
  assert.deepEqual([...values], [['mabda.wasIn', '1']]);
});
