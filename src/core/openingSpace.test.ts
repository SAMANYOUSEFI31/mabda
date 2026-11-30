import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openingSpace } from './openingSpace.ts';
import type { Workspace } from '../types';

const ws = (id: string, extra: Partial<Workspace> = {}) => ({ id, name: id, ...extra }) as Workspace;

test('reload after making her own space opens hers, not the sample made before it', () => {
  assert.equal(openingSpace([ws('demo', { isDemo: true }), ws('mine')]), 'mine');
});
test('the space she was last in wins while it is still there', () => {
  assert.equal(openingSpace([ws('demo', { isDemo: true }), ws('a'), ws('b')], 'a'), 'a');
  assert.equal(openingSpace([ws('demo', { isDemo: true }), ws('a'), ws('b')], 'demo'), 'demo');
});
test('a remembered space that was archived or deleted falls back to her newest own space', () => {
  assert.equal(openingSpace([ws('a'), ws('b', { archivedAt: '2026-11-30' })], 'b'), 'a');
  assert.equal(openingSpace([ws('a'), ws('b')], 'gone'), 'b');
});
test('only the sample, or nothing', () => {
  assert.equal(openingSpace([ws('demo', { isDemo: true })]), 'demo');
  assert.equal(openingSpace([]), '');
});
