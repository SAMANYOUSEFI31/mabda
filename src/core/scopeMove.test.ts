import test from 'node:test';
import assert from 'node:assert/strict';
import { itemsMoveEffect, scopeEffect } from './scopeMove.ts';
import { saidText } from './said.ts';
import type { ContextObject, TreeNode } from '../types';

const nodes = [{ id: 'brand', label: 'برند' }, { id: 'support', label: 'پشتیبانی', parentId: 'brand' }, { id: 'sales', label: 'فروش', parentId: 'brand' }, { id: 'hr', label: 'استخدام' }] as unknown as TreeNode[];
const o = { id: 'c1', type: 'Constraint', status: 'Confirmed', title: 'لحن', content: 'x', nodeId: 'support', reach: 'position', version: 1 } as unknown as ContextObject;
const NOW = '2026-01-01';

test('بردن به والد: بخش‌های هم‌سطح و والد می‌گیرند، چیزی از دست نمی‌رود', () => {
  const r = scopeEffect(nodes, [], o, { kind: 'node', nodeId: 'brand' }, NOW);
  assert.deepEqual(r.gained.sort(), ['برند', 'فروش']);
  assert.deepEqual(r.lost, []);
});

test('همه‌جا: بخش بی‌ربط هم می‌گیرد', () => {
  assert.ok(scopeEffect(nodes, [], o, { kind: 'global' }, NOW).gained.includes('استخدام'));
});

test('جابه‌جایی به شاخهٔ دیگر: یکی از دست می‌دهد و یکی می‌گیرد', () => {
  const r = scopeEffect(nodes, [], o, { kind: 'node', nodeId: 'sales' }, NOW);
  assert.deepEqual(r.lost, ['پشتیبانی']);
  assert.deepEqual(r.gained, ['فروش']);
});

test('بدون تغییر', () => {
  assert.equal(scopeEffect(nodes, [], o, { kind: 'node', nodeId: 'support' }, NOW).sentence, 'دامنهٔ اثر عوض نمی‌شود.');
});

test('جابه‌جایی چند مورد: خط قرمزی که حاکم می‌شود یا نمی‌ماند گفته می‌شود، برای یکی و چندتا', () => {
  const fact = (id: string, nodeId: string) => ({ ...o, id, type: 'Fact', title: id, nodeId, reach: undefined, createdAt: NOW, updatedAt: NOW }) as ContextObject;
  const a = fact('a', 'support'), b = fact('b', 'hr'), rule = { ...o, title: 'تلفن نه', createdAt: NOW, updatedAt: NOW };
  const all = [a, b, rule];
  const text = (items: ContextObject[], to: string) => { const e = itemsMoveEffect(items, to, all, nodes, [], NOW); return [...e.redLines, ...e.reach].map(saidText); };
  assert.deepEqual(text([a], 'hr'), ['خط قرمز «تلفن نه» دیگر بر این حاکم نیست.']);
  assert.deepEqual(text([b], 'support'), ['خط قرمز «تلفن نه» از این پس بر این هم حاکم است.']);
  assert.deepEqual(text([a, b], 'sales'), ['خط قرمز «تلفن نه» دیگر بر «a» حاکم نیست.']);
  assert.deepEqual(text([b], 'sales'), []); // nothing but the place: no sentence
  assert.deepEqual(text([a, b], 'brand').filter((x) => x.includes('می‌رسد')).length > 0, true); // a higher section: others get them too
  // moved together with the red line that holds for it: it still holds
  assert.deepEqual(text([a, rule], 'hr'), []);
  assert.deepEqual(text([a], 'support'), []); // already there
});
