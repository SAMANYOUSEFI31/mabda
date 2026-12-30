import assert from 'node:assert/strict';
import test from 'node:test';
import { newestWritten } from './newestWritten.ts';

test('newest first; one with no day yet is the newest; the given list is not changed', () => {
  const given = [{ id: 'old', createdAt: '2026-01-01' }, { id: 'none' }, { id: 'new', createdAt: '2026-02-01' }];
  assert.deepEqual(newestWritten(given).map((x) => x.id), ['none', 'new', 'old']);
  assert.equal(given[0].id, 'old');
});
