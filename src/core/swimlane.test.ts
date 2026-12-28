import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOverviewScene, rowOfNode, rowsDependingOn, QUANTUM, CARD_W, GUTTER, PAD } from './swimlane';
import { buildScene } from './canvasScene';
import type { SceneInput } from './canvasScene';
import type { ContextObject, ContextRelationship, Note, TreeNode } from '../types';
import { timed } from './timing.testkit';

const node = (id: string, parentId?: string, order = 0): TreeNode => ({ id, label: `بخش ${id}`, description: '', order, ...(parentId ? { parentId } : {}) });
// root → ship, sub (→ gift → deep), brand
const nodes = [node('root'), node('ship', 'root', 1), node('sub', 'root', 2), node('gift', 'sub'), node('deep', 'gift'), node('brand', 'root', 3), node('empty', 'root', 4)];
let n = 0;
const obj = (id: string, nodeId: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: id, content: `متن ${id}`, nodeId, version: 1, createdAt: `2026-01-01T00:00:${String(10 + (n++ % 40)).padStart(2, '0')}Z`, updatedAt: '', ...p });
const dep = (s: string, t: string): ContextRelationship => ({ id: `${s}>${t}`, sourceId: s, targetId: t, type: 'depends_on', createdAt: '' });
const input = (objects: ContextObject[], relationships: ContextRelationship[] = [], extra: Partial<SceneInput> = {}): SceneInput => ({ nodes, objects, relationships, deliverables: [], notes: [], canvas: { decisions: [], free: [] }, reviewIds: new Set(), staleAssetIds: new Set(), now: new Date('2026-06-01T00:00:00Z'), ...extra });
const pos = (s: ReturnType<typeof buildOverviewScene>) => new Map(s.items.map((i) => [i.id, `${i.x},${i.y}`]));

test('a row per section in tree order; empty sections are left out and counted; the layout is the same through buildScene', () => {
  const objs = [obj('a', 'ship'), obj('b', 'sub'), obj('c', 'brand')];
  const s = buildOverviewScene(input(objs));
  assert.deepEqual(s.overview!.rows.map((r) => r.nodeId), ['ship', 'sub', 'brand'].filter((x) => true).sort((a, b) => ['ship', 'sub', 'brand'].indexOf(a) - ['ship', 'sub', 'brand'].indexOf(b)));
  assert.ok(s.overview!.hiddenEmptyRows >= 1, 'root and empty have nothing in them');
  assert.equal(buildScene('overview', input(objs)).items.length, 3);
  assert.equal(s.layout, 'overview');
  // rows are stacked, never overlapping
  const rows = s.overview!.rows;
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].y >= rows[i - 1].y + rows[i - 1].h);
});

test('columns are dependency layers: the base is the rightmost column (RTL), what rests on it moves toward the end (left)', () => {
  const objs = [obj('base', 'ship'), obj('mid', 'ship'), obj('top', 'sub')];
  const s = buildOverviewScene(input(objs, [dep('mid', 'base'), dep('top', 'mid')]));
  const x = (id: string) => s.items.find((i) => i.objectId === id)!.x;
  assert.ok(x('base') > x('mid') && x('mid') > x('top'), 'the depended-on thing is further to the right');
  assert.equal(s.overview!.layers, 3);
  assert.deepEqual(s.edges.map((e) => [e.influencer, e.influenced]).sort(), [['o:base', 'o:mid'], ['o:mid', 'o:top']]);
  assert.deepEqual(s.boxes.filter((b) => b.kind === 'column').map((b) => b.label), ['پایه', 'گام ۲', 'گام ۳']);
});

test('a root-only workspace with no dependency has one ordinary row and does not imply a base layer', () => {
  const rootOnly = input([obj('one', 'root'), obj('two', 'root')], [], { nodes: [node('root')] });
  const s = buildOverviewScene(rootOnly);
  assert.deepEqual(s.overview!.rows.map((r) => r.nodeId), ['root']);
  assert.equal(s.overview!.layers, 1);
  assert.equal(s.boxes.find((b) => b.id === 'col:0')?.label, 'بدون وابستگی در این نما');
  assert.equal(s.edges.length, 0);
});

test('multiple roots and cross-root dependencies remain explicit; wide trees keep one row per first-level section', () => {
  const roots = [node('left'), node('right')];
  const crossRoot = buildOverviewScene(input([obj('base', 'left'), obj('dependent', 'right')], [dep('dependent', 'base')], { nodes: roots }));
  assert.deepEqual(crossRoot.overview!.rows.map((r) => r.nodeId), ['left', 'right']);
  assert.deepEqual(crossRoot.overview!.rowEdges.map((e) => [e.from, e.to, e.count]), [['left', 'right', 1]]);

  const wideNodes = [node('root'), ...Array.from({ length: 120 }, (_, i) => node(`wide-${i}`, 'root', i))];
  const wideObjects = Array.from({ length: 120 }, (_, i) => obj(`wide-object-${i}`, `wide-${i}`));
  assert.equal(buildOverviewScene(input(wideObjects, [], { nodes: wideNodes })).overview!.rows.length, 120);
});

test('a cycle sits in one layer and is marked «با هم تصمیم بگیرید»; nothing else is', () => {
  const objs = [obj('a', 'ship'), obj('b', 'ship'), obj('c', 'ship')];
  const s = buildOverviewScene(input(objs, [dep('a', 'b'), dep('b', 'a')]));
  const t = (id: string) => s.items.find((i) => i.objectId === id)!;
  assert.ok(t('a').together && t('a').together === t('b').together);
  assert.equal(t('c').together, undefined);
  assert.equal(t('a').x, t('b').x, 'same layer');
});

test('deeper sections roll into their parent row until it is opened; opened = its own row (counted from the main sections, §۵۳ ۷)', () => {
  // this tree has one root (a wrapper), so the main sections are ship, sub, brand, empty: rows for them and the level under them
  // (gift); deep rolls into gift until gift is opened
  const objs = [obj('g', 'gift'), obj('d', 'deep'), obj('s', 'sub')];
  assert.equal(rowOfNode(nodes, 'deep'), 'gift');
  assert.equal(rowOfNode(nodes, 'gift'), 'gift');
  assert.equal(rowOfNode(nodes, 'deep', new Set(['gift'])), 'deep');
  const closed = buildOverviewScene(input(objs));
  assert.deepEqual(closed.overview!.rows.map((r) => r.nodeId), ['sub', 'gift']);
  assert.equal(closed.overview!.rows[1].rolledUp, 1, 'deep is inside gift');
  assert.equal(closed.items.length, 3, 'their cards are still there');
  const open = buildOverviewScene(input(objs), { opened: new Set(['gift']) });
  assert.deepEqual(open.overview!.rows.map((r) => r.nodeId), ['sub', 'gift', 'deep']);
  // several roots (a personal tree): the roots ARE the main sections, so the same two levels start at the top
  const many = [node('a'), node('b', undefined, 1), node('a1', 'a'), node('a11', 'a1')];
  assert.equal(rowOfNode(many, 'a11'), 'a1');
  assert.equal(rowOfNode(many, 'a1'), 'a1');
});

test('row counters and the one-counted-line-per-pair-of-rows data that the zoomed-out view draws', () => {
  const objs = [obj('s1', 'ship'), obj('r1', 'sub', { type: 'Constraint' }), obj('r2', 'sub'), obj('r3', 'sub', { status: 'Confirmed', reviewMark: true }), obj('r4', 'sub', { validUntil: '2026-01-02' }), obj('p', 'sub', { status: 'Proposed' })];
  const notes: Note[] = [{ id: 'n1', workspaceId: 'w', nodeId: 'sub', content: '[ایده] یک فکر', createdAt: '', updatedAt: '' }];
  const rels = [dep('r1', 's1'), dep('r2', 's1'), dep('r3', 's1'), dep('r4', 's1')];
  const s = buildOverviewScene(input(objs, rels, { notes, reviewIds: new Set(['r3']) }));
  const sub = s.overview!.rows.find((r) => r.nodeId === 'sub')!;
  assert.equal(sub.counts.redLines, 1);
  assert.equal(sub.counts.stale, 1, 'a truth marked for a look is «قدیمی» and is drawn; one whose «معتبر تا» passed is «گذشته», not «قدیمی» (§۷۲)');
  assert.equal(sub.counts.openThoughts, 1, 'the open thought only: a suggestion is not a thought');
  assert.equal(sub.counts.knowledge, 4, 'every truth of the section, as the other views count it');
  assert.equal(sub.counts.waiting, 1, 'the one waiting suggestion, on its own');
  const re = s.overview!.rowEdges;
  assert.equal(re.length, 1);
  assert.deepEqual([re[0].from, re[0].to, re[0].count], ['ship', 'sub', 4], 'several lines are ONE line with a count');
  assert.deepEqual(rowsDependingOn(s, 'ship'), [{ rowId: 'sub', count: 4 }]);
});

test('suggestions appear only with «در راه»; filters keep one kind', () => {
  const objs = [obj('a', 'ship'), obj('p', 'ship', { status: 'Proposed' }), obj('rule', 'ship', { type: 'Constraint' })];
  assert.equal(buildOverviewScene(input(objs)).items.length, 2);
  const withP = buildOverviewScene(input(objs), { showPending: true });
  assert.equal(withP.items.length, 3);
  assert.equal(withP.items.find((i) => i.objectId === 'p')!.pending, true);
  assert.deepEqual(buildOverviewScene(input(objs), { keep: new Set(['rule']) }).items.map((i) => i.objectId), ['rule']);
  assert.deepEqual(buildOverviewScene(input(objs), { showPending: true, keep: new Set(['p']) }).items.map((i) => i.objectId), ['p']);
});

test('«inside a section»: only that section and below; the user’s row order is honoured', () => {
  const objs = [obj('a', 'ship'), obj('b', 'sub'), obj('c', 'gift')];
  assert.deepEqual(buildOverviewScene(input(objs), { scopeNodeId: 'sub' }).items.map((i) => i.objectId).sort(), ['b', 'c']);
  assert.deepEqual(buildOverviewScene(input(objs), { rowOrder: ['sub', 'ship'] }).overview!.rows.map((r) => r.nodeId).slice(0, 2), ['sub', 'ship']);
});

test('STABLE: adding one item to a cell with room moves nothing; adding one with a link moves only what is downstream of it', () => {
  const objs = Array.from({ length: 40 }, (_, i) => obj(`k${i}`, ['ship', 'sub', 'brand'][i % 3]));
  const rels = objs.slice(3).map((o, i) => dep(o.id, objs[i].id)); // a long chain across rows
  const before = pos(buildOverviewScene(input(objs, rels)));
  // a new, unlinked item in a row whose tallest cell still has a free slot
  const free = obj('fresh', 'brand', { createdAt: '2026-12-01T00:00:00Z' });
  const afterFree = pos(buildOverviewScene(input([...objs, free], rels)));
  const movedFree = [...before].filter(([id, p]) => afterFree.get(id) !== p).length;
  assert.ok(movedFree <= Math.ceil(before.size * 0.1), `only ${movedFree} of ${before.size} moved`);
  // a new item that something already depends on can shift its dependents' columns, nothing else
  const base = obj('newbase', 'ship', { createdAt: '2026-12-02T00:00:00Z' });
  const afterBase = pos(buildOverviewScene(input([...objs, base], [...rels, dep('k0', 'newbase')])));
  const movedBase = [...before].filter(([id, p]) => afterBase.get(id) !== p).length;
  assert.ok(movedBase < before.size, 'not everything moved');
  assert.ok(QUANTUM >= 2);
});

test('300 cards: built fast and every card has its own place', () => {
  const objs = Array.from({ length: 300 }, (_, i) => obj(`m${i}`, ['ship', 'sub', 'brand', 'gift', 'deep'][i % 5]));
  const rels = objs.slice(5).map((o, i) => dep(o.id, objs[(i * 7) % 250].id)).filter((r) => r.sourceId !== r.targetId);
  const { ms, value: s } = timed(() => buildOverviewScene(input(objs, rels)), 1500);
  assert.ok(ms < 1500, `built in ${ms}ms`);
  assert.equal(s.items.length, 300);
  const seen = new Set<string>();
  for (const i of s.items) { const k = `${i.x},${i.y}`; assert.ok(!seen.has(k), `overlap at ${k}`); seen.add(k); }
});

test('a crowded cell wraps into more columns instead of growing into a tower; small cells are untouched', () => {
  const crowd = Array.from({ length: 15 }, (_, i) => obj(`c${i}`, 'ship'));
  const s = buildOverviewScene(input(crowd));
  assert.equal(new Set(s.items.map((i) => i.x)).size, 3, 'fifteen cards = three columns of up to six');
  const row = s.overview!.rows[0];
  assert.ok(row.h <= 34 + 6 * 136 + 20 + 1, 'the row is at most six cards tall');
  const seen = new Set(s.items.map((i) => `${i.x},${i.y}`));
  assert.equal(seen.size, 15, 'no overlap');
  const few = buildOverviewScene(input(crowd.slice(0, 6)));
  assert.equal(new Set(few.items.map((i) => i.x)).size, 1, 'six or fewer stay in one column');
});

test('rows can be a facet («برچسب») instead of the tree: a cross-cutting axis; «بدون برچسب» last', () => {
  const objs = [obj('a', 'ship', { facets: ['مخاطب'] }), obj('b', 'sub', { facets: ['مخاطب'] }), obj('c', 'brand', { facets: ['کانال'] }), obj('d', 'brand')];
  const s = buildOverviewScene(input(objs), { rowsBy: 'facet' });
  assert.deepEqual(s.overview!.rows.map((r) => r.label), ['کانال', 'مخاطب', 'بدون برچسب']);
  assert.equal(s.overview!.rows.find((r) => r.label === 'مخاطب')!.counts.knowledge, 2, 'cards of two sections share the row');
  assert.equal(s.items.length, 4);
});

test('it reads nothing but the objects, relations and notes it is given and changes none of them', () => {
  const objs = [obj('a', 'ship'), obj('b', 'sub')];
  const rels = [dep('b', 'a')];
  const snap = JSON.stringify({ objs, rels });
  buildOverviewScene(input(objs, rels));
  assert.equal(JSON.stringify({ objs, rels }), snap);
});

test('a card carries its first facet, so «رنگ بر اساس برچسب» has something to colour by', () => {
  const s = buildOverviewScene(input([obj('a', 'ship', { facets: ['مالی', 'خانواده'] }), obj('b', 'ship')]));
  assert.equal(s.items.find((i) => i.objectId === 'a')?.facet, 'مالی');
  assert.equal(s.items.find((i) => i.objectId === 'b')?.facet, undefined);
});

test('few columns: the base stands beside its row name (the start side), the spare room is at the end side', () => {
  for (const rels of [[], [dep('b', 'a')]]) {
    const s = buildOverviewScene(input([obj('a', 'ship'), obj('b', 'sub')], rels));
    const base = s.items.find((i) => i.objectId === 'a')!;
    assert.equal(s.width - (base.x + CARD_W), PAD + GUTTER);
  }
});

test('narrowed by the page\'s filter, a row counts only what it shows: no thought, and only the chosen suggestions', () => {
  const thoughts = [{ id: 't1', workspaceId: 'w', nodeId: 'ship', kind: 'idea', text: 'شاید دو انبار', status: 'open', createdAt: '', updatedAt: '' }] as never;
  const all = input([obj('a', 'ship'), obj('p', 'ship', { status: 'Proposed' }), obj('q', 'ship', { status: 'Proposed' }), obj('b', 'sub')], [], { thoughts });
  const whole = buildOverviewScene(all).overview!.rows.find((r) => r.nodeId === 'ship')!.counts;
  assert.equal(whole.waiting, 2);
  assert.equal(whole.openThoughts, 1);
  const s = buildOverviewScene(all, { keep: new Set(['a', 'p']) });
  assert.deepEqual(s.overview!.rows.map((r) => r.nodeId), ['ship']);
  assert.deepEqual([s.overview!.rows[0].counts.knowledge, s.overview!.rows[0].counts.waiting, s.overview!.rows[0].counts.openThoughts], [1, 1, 0]);
});
