import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contradictionGroups, decisionPairs, pairsOf, rivalsOf } from './contradictionGroups';
import { detectContradictions } from './contextEngine';
import { spaceCounter } from './thinkingSpace';
import type { ContextObject, Contradiction } from '../types';

const obj = (id: string, content: string, nodeId = 'n'): ContextObject => ({
  id, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'اجارهٔ ماهانه', content, nodeId,
  version: 1, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
} as ContextObject);
const pair = (a: ContextObject, b: ContextObject): Contradiction => ({ id: `contra_${a.id}_${b.id}`, itemA: a, itemB: b, reason: 'r', suggestedResolution: '' });

test('three rents that differ: the engine gives three pairs, and they are ONE group of three', () => {
  const objs = [obj('a', 'اجارهٔ ماهانه ۱۵ میلیون تومان است.'), obj('b', 'اجارهٔ ماهانه ۱۸ میلیون تومان است.'), obj('c', 'اجارهٔ ماهانه ۲۰ میلیون تومان است.')];
  const pairs = detectContradictions(objs);
  assert.equal(pairs.length, 3);
  const groups = contradictionGroups(pairs);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].members.map((o) => o.id).sort(), ['a', 'b', 'c']);
  // keeping one settles exactly its two pairs; the third (b against c) goes with them because both step aside
  assert.equal(pairsOf(groups[0], 'a').length, 2);
});

test('a chain (A–B, B–C, A and C agree): keeping A steps aside only B; C stays', () => {
  const [a, b, c] = [obj('a', '۱'), obj('b', '۲'), obj('c', '۳')];
  const g = contradictionGroups([pair(a, b), pair(b, c)]);
  assert.equal(g.length, 1);
  assert.deepEqual(rivalsOf(g[0], 'a').map((o) => o.id), ['b']);
  assert.deepEqual(rivalsOf(g[0], 'b').map((o) => o.id).sort(), ['a', 'c']);
});

test('two things that disagree separately stay two groups; the section counter counts groups, not pairs', () => {
  const [a, b, c] = [obj('a', '۱'), obj('b', '۲'), obj('c', '۳')];
  const [x, y] = [obj('x', '۱', 'm'), obj('y', '۲', 'm')];
  const list = [pair(a, b), pair(a, c), pair(b, c), pair(x, y)];
  assert.equal(contradictionGroups(list).length, 2);
  const nodes = [{ id: 'n', label: 'خانه', parentId: null, order: 0 }, { id: 'm', label: 'کار', parentId: null, order: 1 }] as never;
  const count = spaceCounter({ objects: [], notes: [], thoughts: [], nodes, contradictions: list });
  assert.equal(count().waiting, 2);
  assert.equal(count('n').waiting, 1);
});

test('decisionPairs: a suggestion that provably replaces the claim it disagrees with is one decision (the suggestion), not two', () => {
  const truth = obj('t', 'اجارهٔ ماهانه ۱۵ میلیون تومان است.');
  const replacing = { ...obj('p', 'اجارهٔ ماهانه ۱۸ میلیون تومان است.'), status: 'Proposed' } as ContextObject;
  const other = { ...obj('q', 'اجارهٔ دفتر دوم ۲۰ میلیون است.'), title: 'اجارهٔ دفتر دوم', status: 'Proposed' } as ContextObject;
  const both = obj('u', 'اجارهٔ ماهانه ۲۰ میلیون تومان است.');
  const list = [pair(truth, replacing), pair(other, truth), pair(truth, both)];
  const kept = decisionPairs(list).map((c) => c.id);
  assert.deepEqual(kept, ['contra_q_t', 'contra_t_u'], 'the replacing suggestion is decided in the inbox; a suggestion with another title and two truths stay');
  // «منتظر تو» counts the same: the replacing pair is not a second thing to decide
  const count = spaceCounter({ objects: [truth, replacing], notes: [], nodes: [], contradictions: [pair(truth, replacing)] })();
  assert.equal(count.waiting, 1, 'one suggestion, nothing else');
});
