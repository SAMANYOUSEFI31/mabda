import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conflictPartners, displayState, rivalsPhrase } from './displayState';
import type { ContextObject } from '../types';

const obj = (id: string, content: string, extra: Partial<ContextObject> = {}): ContextObject => ({
  id, workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'اجارهٔ ماهانه', content, nodeId: 'n',
  version: 1, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', ...extra,
} as ContextObject);

test('the contradiction engine overrides the stored status, everywhere the same', () => {
  const a = obj('a', 'تخفیف می‌دهیم.', { title: 'نوروز' }), b = obj('b', 'تخفیف نمی‌دهیم.', { type: 'Constraint', title: 'تخفیف' });
  const p = conflictPartners([a, b]);
  assert.equal(displayState(a, p), 'conflict');
  assert.equal(p.get('b')?.[0]?.id, 'a');
  assert.equal(displayState(a), 'truth', 'without the engine it is the stored status');
});

test('stored statuses map to the dot names; past wins over a conflict', () => {
  assert.equal(displayState({ id: 'x', status: 'Confirmed', reviewMark: true }), 'stale');
  assert.equal(displayState({ id: 'x', status: 'Proposed' }), 'proposed');
  assert.equal(displayState({ id: 'x', status: 'Archived' }, new Map([['x', 1]])), 'past');
  assert.equal(conflictPartners([obj('s', 'اجاره ۱', { sample: true }), obj('t', 'اجاره ۲', { sample: true })]).size, 0);
});

test('three claims that differ: each one names BOTH others, not only the first found', () => {
  // a red line broken twice: the red line names both; each break names the red line
  const a = obj('a', 'شب‌ها کار نمی‌کنم.', { type: 'Constraint' }), b = obj('b', 'شب‌ها کار می‌کنم.'), c = obj('c', 'شب‌ها کار می‌کنم.');
  const p = conflictPartners([a, b, c]);
  assert.deepEqual(p.get('a')?.map((o) => o.id).sort(), ['b', 'c']);
  assert.deepEqual(p.get('c')?.map((o) => o.id).sort(), ['a']);
  assert.equal(rivalsPhrase(p.get('a')!), 'با «اجارهٔ ماهانه» و ۱ مورد دیگر');
  assert.equal(rivalsPhrase(p.get('a')!, 'اجارهٔ ماهانه'), 'با ۲ «اجارهٔ ماهانه» دیگر', 'the same title: not a name that points at itself');
  assert.equal(rivalsPhrase([b], 'اجارهٔ ماهانه'), 'با یک «اجارهٔ ماهانه» دیگر');
});

test('«N مورد یک نگاه می‌خواهد» says what it is made of, in the words the items wear, and nothing it does not hold (§۱۰۹)', async () => {
  const { lookParts } = await import('./displayState');
  assert.equal(lookParts([{ state: 'stale' }, { state: 'proposed' }, { state: 'stale' }, { state: 'conflict' }, { state: 'truth' }]), '۱ تناقض، ۱ پیش‌نویس، ۱ پیشنهاد، ۲ قدیمی');
  assert.equal(lookParts([]), '');
});
