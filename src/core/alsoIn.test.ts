/**
 * «بخش‌های دیگر» (decisions §۸۷): an item has ONE home section and may also belong to others. The real case that failed before: a
 * pricing decision written under «فروش» that is also marketing's. A red line of «بازاریابی», a request for «بازاریابی» and the
 * marketing section itself did not see it (the cases marked «before» fail on main without `alsoIn`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectContradictions } from './contextEngine';
import { pairKey } from './contradictionCandidates';
import { effectiveFor, placesOf } from './effectiveContext';
import { contextDoc } from './contextMarkdown';
import { fromText, reachSaid, scopeSeeds, standingOver } from './packScope';
import { saidText } from './said';
import { groupPairs } from './pairBlocking';
import type { ContextObject, TreeNode } from '../types';

const NODES: TreeNode[] = [
  { id: 'sales', label: 'فروش', description: '' },
  { id: 'mkt', label: 'بازاریابی', description: '' },
  { id: 'mkt_ig', label: 'اینستاگرام', description: '', parentId: 'mkt' },
];
const NOW = new Date('2026-12-24T09:00:00Z');
const o = (id: string, p: Partial<ContextObject>): ContextObject => ({ id, workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'تخفیف', content: '', nodeId: 'sales', version: 1, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...p });
const price = (p: Partial<ContextObject> = {}) => o('price', { content: 'تخفیف می‌دهیم', ...p });
const redLine = o('rl', { type: 'Constraint', content: 'تخفیف نمی‌دهیم', nodeId: 'mkt', reach: 'position' });
const keys = (cs: Array<{ itemA: ContextObject; itemB: ContextObject }>) => cs.map((c) => pairKey(c.itemA.id, c.itemB.id));
const ctx = { nodes: NODES, relationships: [], now: NOW };

test('a storage move does not change a contradiction that follows the kept effect', () => {
  const fact = price({ nodeId: 'mkt', effectNodeIds: ['sales'], content: 'تخفیف می‌دهیم' });
  const line = o('line', { type: 'Constraint', content: 'تخفیف نمی‌دهیم', nodeId: 'sales', reach: 'position' });
  assert.deepEqual(keys(detectContradictions([line, price({ content: 'تخفیف می‌دهیم' })], ctx)), [pairKey('price', 'line')]);
  assert.deepEqual(keys(detectContradictions([line, fact], ctx)), [pairKey('price', 'line')], 'effect stayed in sales');
  assert.deepEqual(keys(detectContradictions([line, price({ nodeId: 'mkt', content: 'تخفیف می‌دهیم' })], ctx)), [], 'without a kept effect the old places follow storage');
  const scope = scopeSeeds(NODES, ['sales'], true);
  assert.equal(standingOver(scope, [fact], NODES, [], NOW).has('price'), true, 'the pack still reads the kept effect');
  assert.equal(standingOver(scope, [price({ nodeId: 'mkt', content: 'تخفیف می‌دهیم' })], NODES, [], NOW).has('price'), false);
});

test('placesOf: the home first, then the other sections, never the home twice', () => {
  assert.deepEqual(placesOf(price()), ['sales']);
  assert.deepEqual(placesOf(price({ alsoIn: ['mkt', 'sales'] })), ['sales', 'mkt']);
});

test('a red line of the second section reaches the item (before: a sibling section never met it)', () => {
  assert.deepEqual(keys(detectContradictions([redLine, price()], ctx)), []);
  assert.deepEqual(keys(detectContradictions([redLine, price({ alsoIn: ['mkt'] })], ctx)), [pairKey('price', 'rl')]);
});

test('a red line ABOVE the second section reaches it too; one in a sub-section of it does not reach up', () => {
  const below = { ...redLine, nodeId: 'mkt_ig' };
  assert.deepEqual(keys(detectContradictions([below, price({ alsoIn: ['mkt'] })], ctx)), [pairKey('price', 'rl')], 'mkt_ig sits under mkt: the item governs there');
  assert.deepEqual(keys(detectContradictions([redLine, price({ alsoIn: ['mkt_ig'] })], ctx)), [pairKey('price', 'rl')]);
});

test('what holds in the second section and below it: the item, once, from its nearest place (before: missing)', () => {
  const objects = [price({ alsoIn: ['mkt'] })];
  assert.deepEqual(effectiveFor('mkt', [price()], NODES, [], NOW).map((i) => i.object.id), []);
  const here = effectiveFor('mkt', objects, NODES, [], NOW);
  assert.deepEqual(here.map((i) => [i.object.id, i.origin, i.fromNodeId]), [['price', 'own', 'mkt']]);
  const sub = effectiveFor('mkt_ig', objects, NODES, [], NOW);
  assert.deepEqual(sub.map((i) => [i.object.id, i.origin, i.fromNodeId]), [['price', 'inherited', 'mkt']]);
  assert.deepEqual(effectiveFor('sales', objects, NODES, [], NOW).map((i) => i.origin), ['own']);
});

test('where it is kept and where it applies are two facts: the name beside it is the section it is registered in (§۱۹۰)', () => {
  const kept = price({ nodeId: 'sales', reach: 'position', effectNodeIds: ['mkt'] });
  const at = (id: string) => effectiveFor(id, [kept], NODES, [], NOW).map((i) => [i.origin, i.fromNodeId]);
  assert.deepEqual(at('mkt'), [['own', 'sales']], 'it applies to «بازاریابی» itself and is kept in «فروش»');
  assert.deepEqual(at('mkt_ig'), [['inherited', 'sales']]);
  assert.deepEqual(at('sales'), [], 'keeping it there does not make it apply there');
});

test('a request for the second section takes the item, and says it is that section\'s', () => {
  const item = price({ alsoIn: ['mkt'] });
  const scope = scopeSeeds(NODES, ['mkt'], false);
  assert.equal(standingOver(scope, [item], NODES, [], NOW).get('price')?.origin, 'own');
  assert.equal(fromText(item, scope, NODES), 'مال «بازاریابی»');
});

test('the whole document prints the item once, under its home, and names it in the other section', () => {
  const md = contextDoc({ nodes: NODES, objects: [price({ alsoIn: ['mkt'] })], title: 'همه', now: NOW }).markdown;
  assert.equal(md.split('تخفیف می‌دهیم').length - 1, 1, 'the text is printed once');
  assert.match(md, /از بخش‌های دیگر: «تخفیف» \(جای اصلی: «فروش»\)/);
});

test('the second section\'s own document prints the item, with its home', () => {
  const md = contextDoc({ nodes: NODES, objects: [price({ alsoIn: ['mkt'] })], nodeId: 'mkt', now: NOW }).markdown;
  assert.match(md, /تخفیف می‌دهیم/);
  assert.match(md, /جای اصلی: «فروش»/);
  assert.doesNotMatch(md.split('## اینستاگرام')[0], /هنوز چیزی در این بخش ثبت نشده/, 'the section is not called empty');
});

test('blocking: an item with two keys joins both groups, and a pair is listed once', () => {
  assert.deepEqual(groupPairs([['a', 'b'], ['a', 'b'], 'b']), [[0, 1], [0, 2], [1, 2]]);
});

test('a red line «only here» in two sections says both: it applies in each (its sentence stays true)', () => {
  const rl = { ...redLine, alsoIn: ['sales'] };
  const s = saidText(reachSaid(rl, NODES));
  assert.match(s, /«بازاریابی»/); assert.match(s, /«فروش»/);
  assert.match(saidText(reachSaid(redLine, NODES)), /«بازاریابی»/);
  assert.doesNotMatch(saidText(reachSaid(redLine, NODES)), /«فروش»/);
  assert.deepEqual(effectiveFor('sales', [rl], NODES, [], NOW).map((i) => i.origin), ['own']);
});
