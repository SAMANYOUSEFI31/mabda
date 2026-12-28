import test from 'node:test';
import assert from 'node:assert/strict';
import { itemsMoveEffect, scopeEffect } from './scopeMove.ts';
import { effectiveObjects } from './effectiveContext.ts';
import { saidText } from './said.ts';
import type { Said } from './said.ts';
import type { ContextObject, ContextRelationship, TreeNode } from '../types';

const nodes = [{ id: 'brand', label: 'برند' }, { id: 'support', label: 'پشتیبانی', parentId: 'brand' }, { id: 'sales', label: 'فروش', parentId: 'brand' }, { id: 'hr', label: 'استخدام' }] as unknown as TreeNode[];
const o = { id: 'c1', type: 'Constraint', status: 'Confirmed', title: 'لحن', content: 'x', nodeId: 'support', reach: 'position', version: 1 } as unknown as ContextObject;
const NOW = '2026-01-01';

test('بردن به والد: بخش‌های هم‌سطح و والد می‌گیرند، چیزی از دست نمی‌رود', () => {
  const r = scopeEffect(nodes, [], [o], o, { kind: 'node', nodeId: 'brand' }, NOW);
  assert.deepEqual(r.gained.sort(), ['برند', 'فروش']);
  assert.deepEqual(r.lost, []);
});

test('همه‌جا: بخش بی‌ربط هم می‌گیرد', () => {
  assert.ok(scopeEffect(nodes, [], [o], o, { kind: 'global' }, NOW).gained.includes('استخدام'));
});

test('جابه‌جایی به شاخهٔ دیگر: یکی از دست می‌دهد و یکی می‌گیرد', () => {
  const r = scopeEffect(nodes, [], [o], o, { kind: 'node', nodeId: 'sales' }, NOW);
  assert.deepEqual(r.lost, ['پشتیبانی']);
  assert.deepEqual(r.gained, ['فروش']);
});

test('بدون تغییر', () => {
  assert.equal(scopeEffect(nodes, [], [o], o, { kind: 'node', nodeId: 'support' }, NOW).sentence, 'دامنهٔ اثر عوض نمی‌شود.');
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

// ── the exceptions count (§۱۳۶): what is said before the move is what the text and the tree read after it ──
const at = (id: string, nodeId: string, more: Partial<ContextObject> = {}) => ({ ...o, id, title: id, nodeId, createdAt: NOW, updatedAt: NOW, ...more }) as ContextObject;
const aside = (by: string, target: string) => ({ id: `${by}-${target}`, sourceId: by, targetId: target, type: 'overrides' }) as unknown as ContextRelationship;
const said = (e: { redLines: Said[]; reach: Said[] }) => [...e.redLines, ...e.reach].map(saidText);

test('a section that set the item aside does not «get» it when it goes up or everywhere', () => {
  const line = at('خط', 'support', { reach: 'position' }), by = at('استثنا', 'sales', { type: 'Decision' });
  const all = [line, by], rels = [aside('استثنا', 'خط')];
  assert.deepEqual(scopeEffect(nodes, rels, all, line, { kind: 'node', nodeId: 'brand' }, NOW).gained, ['برند']);
  assert.deepEqual(scopeEffect(nodes, rels, all, line, { kind: 'global' }, NOW).gained.sort(), ['استخدام', 'برند']);
  // an exception that still waits for approval sets nothing aside (§۱۲۸)
  assert.deepEqual(scopeEffect(nodes, rels, [line, { ...by, status: 'Proposed' }], line, { kind: 'node', nodeId: 'brand' }, NOW).gained.sort(), ['برند', 'فروش']);
});

test('the preview of a move and the effective context after it agree, for every section', () => {
  const line = at('خط', 'support', { reach: 'position' }), by = at('استثنا', 'sales', { type: 'Decision' });
  const rels = [aside('استثنا', 'خط')];
  const reads = (all: ContextObject[]) => nodes.filter((n) => effectiveObjects(n.id, all, nodes, rels, NOW).some((x) => x.id === 'خط')).map((n) => n.label);
  const before = reads([line, by]), after = reads([{ ...line, nodeId: 'brand' }, by]);
  const e = scopeEffect(nodes, rels, [line, by], line, { kind: 'node', nodeId: 'brand' }, NOW);
  assert.deepEqual([e.gained, e.lost], [after.filter((x) => !before.includes(x)), before.filter((x) => !after.includes(x))]);
});

test('moving the exception itself: where its red line stops and starts to hold is said', () => {
  const line = at('تخفیف نه', 'brand', { reach: 'position' }), by = at('تخفیف عمده', 'sales', { type: 'Decision' });
  const lines = said(itemsMoveEffect([by], 'support', [line, by], nodes, [aside('تخفیف عمده', 'تخفیف نه')], NOW));
  assert.ok(lines.includes('خط قرمز «تخفیف نه» از این پس در «پشتیبانی» به کار نمی‌رود.'), lines.join('\n'));
  assert.ok(lines.includes('خط قرمز «تخفیف نه» از این پس در «فروش» هم به کار می‌رود.'), lines.join('\n'));
  // it leaves the branch its red line holds in: nothing is set aside any more
  assert.deepEqual(said(itemsMoveEffect([by], 'hr', [line, by], nodes, [aside('تخفیف عمده', 'تخفیف نه')], NOW)).filter((x) => x.includes('به کار')), ['خط قرمز «تخفیف نه» از این پس در «فروش» هم به کار می‌رود.']);
});
