import assert from 'node:assert/strict';
import test from 'node:test';
import type { ContextObject, ContextRelationship } from '../types';
import { planDecisions, waitingDecisions } from './decisionGraph';
import { arrangeQueue, keepQueue, nothingNew, slotsOf, tallyOf, waitItems } from './waitingQueue';
import type { WaitItem } from './waitingQueue';
import { waitingSet } from './waitingSet';
import type { UpkeepItem } from './upkeep';

/** «منتظر تو» on Home as one queue (docs/decisions §۱۸۱, §۱۸۲) */
const nodes = [{ id: 'n', label: 'فروش', parentId: null }] as never;
const o = (id: string, at: string, over: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Decision', status: 'Proposed', provenance: 'User Input', title: id, content: id, nodeId: 'n', version: 1, createdAt: `2026-01-${at}T00:00:00Z`, updatedAt: `2026-01-${at}T00:00:00Z`, ...over }) as ContextObject;
const on = (sourceId: string, targetId: string): ContextRelationship => ({ id: `${sourceId}>${targetId}`, workspaceId: 'w', sourceId, targetId, type: 'depends_on' }) as never;
const number = (id: string, day: string): UpkeepItem => ({ kind: 'numbers', id, title: id, nodeId: 'n', day, metricId: `m-${id}` });
const items = (objects: ContextObject[], more: { rel?: ContextRelationship[]; upkeep?: UpkeepItem[]; contradictions?: Array<[string, string]>; reviews?: Record<string, 'change' | 'hand'>; outputs?: string[] } = {}): WaitItem[] => {
  const order = waitingDecisions(planDecisions(objects, more.rel ?? []));
  const by = (id: string) => objects.find((x) => x.id === id)!;
  const reviews = new Map(Object.entries(more.reviews ?? {}).map(([id, how]) => [id, { changedDependencies: how === 'change' ? [{ id: 'x', at: '2026-01-05' }] : [], since: '2026-01-05' }]));
  const set = waitingSet({
    objects, notes: [], nodes, relationships: more.rel, order, upkeep: more.upkeep, reviews: reviews as never,
    contradictions: (more.contradictions ?? []).map(([a, b]) => ({ id: `${a}|${b}`, itemA: by(a), itemB: by(b), reason: '' })) as never,
    outputs: (more.outputs ?? []).map((id) => ({ id, title: id })) as never, stale: (more.outputs ?? []).map((deliverableId) => ({ deliverableId, reasons: [] })) as never,
  });
  const list = waitItems(set, { reviews: reviews as never, order });
  assert.equal(list.length, set.count, 'every thing that is counted is an item of the queue, and the other way round');
  return list;
};
const ids = (rows: ReturnType<typeof arrangeQueue>) => rows.map((r) => r.items.map((i) => i.id.split(':').slice(1).join(':')).join('+'));
const truth = (id: string, at = '01', over: Partial<ContextObject> = {}) => o(id, at, { status: 'Confirmed', type: 'Fact', ...over });

test('four steps: a contradiction, a day that came (the oldest first), what a change remains, then the rest', () => {
  const list = items([truth('a'), truth('b'), truth('remains'), truth('hand'), o('new', '20'), o('old', '02'), truth('late')], {
    contradictions: [['a', 'b']], reviews: { remains: 'change', hand: 'hand' }, outputs: ['out'],
    upkeep: [{ kind: 'expired', id: 'late', title: 'late', nodeId: 'n', day: '2026-01-10' }, { kind: 'outcomes', id: 'dec', title: 'dec', nodeId: 'n', day: '2026-01-03' }, { kind: 'unlinked', id: 'loose', title: 'loose', since: '2026-01-04' }],
  });
  assert.deepEqual(ids(arrangeQueue(list)), ['a|b', 'dec', 'late', 'remains', 'out', 'old', 'loose', 'hand', 'new']);
});

test('a suggestion that comes later goes to the end: it never hides the first three', () => {
  const three = [o('a', '01'), o('b', '02'), o('c', '03')];
  assert.deepEqual(ids(arrangeQueue(items([o('d', '04'), ...three]))), ['a', 'b', 'c', 'd']);
});

test('what waits for another answer comes after all that can be answered now, however old it is', () => {
  const rel = [on('top', 'mid'), on('mid', 'base')];
  assert.deepEqual(ids(arrangeQueue(items([o('top', '01'), o('mid', '02'), o('base', '09'), o('free', '20')], { rel }))), ['base', 'free', 'mid', 'top']);
});

test('what is decided together is one row, so no cut at three goes through it', () => {
  const rel = [on('x', 'y'), on('y', 'x')];
  const rows = arrangeQueue(items([o('a', '01'), o('b', '02'), o('x', '03'), o('c', '04'), o('y', '09')], { rel }));
  assert.deepEqual(ids(rows), ['a', 'b', 'x+y', 'c']);
  assert.equal(rows[2].kind, 'together');
  assert.deepEqual(tallyOf(rows), { count: 5, kinds: [{ group: 'proposals', count: 5 }] }, 'the row is one, the things are two');
});

test('two numbers or more are one row, where the oldest of them stands; one number is a row of its own; a suggested one is never in it', () => {
  const up = [number('n1', '2026-01-08'), number('n2', '2026-01-02')];
  const mid: UpkeepItem = { kind: 'expired', id: 'e', title: 'e', nodeId: 'n', day: '2026-01-05' };
  const rows = arrangeQueue(items([], { upkeep: [...up, mid, { kind: 'suggested', id: 's', title: 's', nodeId: 'n', since: '2026-01-01' }] }));
  assert.deepEqual(ids(rows), ['n2+n1', 'e', 's']);
  assert.deepEqual(rows.map((r) => r.kind), ['numbers', 'one', 'one']);
  assert.equal(arrangeQueue(items([], { upkeep: [up[0]] }))[0].kind, 'one');
  assert.equal(tallyOf(rows).count, 4, 'the count is of things, not of rows');
});

test('while she is here nothing moves: gone leaves, undone comes back to its place, new goes to the end', () => {
  const [a, b, c, d] = [o('a', '02'), o('b', '03'), o('c', '04'), o('d', '05')];
  const first = slotsOf(arrangeQueue(items([a, b, c])));
  const less = keepQueue(first, items([a, c]));
  assert.deepEqual(ids(less.rows), ['a', 'c']);
  const more = keepQueue(less.slots, items([o('older', '01'), a, c, d]));
  assert.deepEqual(ids(more.rows), ['a', 'c', 'older', 'd'], 'even one that would rank first');
  assert.deepEqual(ids(keepQueue(more.slots, items([a, b, c, d, o('older', '01')])).rows), ['a', 'b', 'c', 'older', 'd'], 'the undone one is where it was');
});

test('a row of numbers stays that row when one is remains, and is a plain one the next time she comes', () => {
  const up = [number('n1', '2026-01-02'), number('n2', '2026-01-03')];
  const slots = slotsOf(arrangeQueue(items([o('a', '01')], { upkeep: up })));
  const kept = keepQueue(slots, items([o('a', '01')], { upkeep: [up[1]] }));
  assert.deepEqual(kept.rows.map((r) => r.kind), ['numbers', 'one']);
  assert.equal(arrangeQueue(items([], { upkeep: [up[1]] }))[0].kind, 'one');
});

test('a contradiction whose first pair was settled is still the same row', () => {
  const all = [truth('a'), truth('b'), truth('c')];
  const slots = slotsOf(arrangeQueue(items([...all, o('p', '01')], { contradictions: [['a', 'b'], ['b', 'c']] })));
  const kept = keepQueue(slots, items([...all, o('p', '01')], { contradictions: [['b', 'c']] }));
  assert.equal(kept.rows[0].key, slots[0].key);
  assert.equal(kept.rows.length, 2);
});

test('parts of one decision come together even when they were two rows', () => {
  const list = [o('a', '01'), o('m', '02'), o('b', '03')];
  const slots = slotsOf(arrangeQueue(items(list)));
  assert.deepEqual(ids(keepQueue(slots, items(list, { rel: [on('a', 'b'), on('b', 'a')] })).rows), ['a+b', 'm']);
});

test('coming back: her place holds unless something new waits', () => {
  const slots = slotsOf(arrangeQueue(items([o('a', '01'), o('b', '02')])));
  assert.equal(nothingNew(slots, items([o('b', '02')])), true);
  assert.equal(nothingNew(slots, items([o('b', '02'), o('c', '03')])), false);
});

test('the things on the page and the things behind the way to the rest make the count, at any size', () => {
  for (const n of [0, 1, 3, 4, 18, 64]) {
    const list = items(Array.from({ length: n }, (_, i) => o(`p${i}`, String((i % 28) + 1).padStart(2, '0'))), { upkeep: n > 4 ? [number('n1', '2026-01-02'), number('n2', '2026-01-03')] : [] });
    const rows = arrangeQueue(list);
    assert.equal(tallyOf(rows.slice(0, 3)).count + tallyOf(rows.slice(3)).count, list.length);
  }
});
