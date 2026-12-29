import test from 'node:test';
import assert from 'node:assert/strict';
import { beside, frameAt, freeFrames, outlineOf, shiftFrame, FRAME_HEAD, FRAME_PAD } from './canvasFrames';
import { buildScene } from './canvasScene';
import type { ContextObject, Note, TreeNode } from '../types';

const nodes: TreeNode[] = [{ id: 'ship', label: 'ارسال', description: '' }, { id: 'sub', label: 'اشتراک', description: '' }];
const it = (id: string, nodeId: string, x: number, y: number, unplaced = false) => ({ id, nodeId, x, y, w: 220, h: 120, ...(unplaced ? { unplaced } : {}) });

test('one frame per section with placed cards: the room around them, a head on the top member, nothing for the tray', async () => {
  const { FRAME_MERGE } = await import('./canvasFrames');
  const fr = freeFrames([it('a', 'ship', 100, 100), it('b', 'ship', 400, 300), it('c', 'sub', 900, 50), it('t', 'sub', 0, 0, true)], nodes);
  assert.deepEqual(fr.map((f) => f.nodeId), ['ship', 'sub']);
  const ship = fr[0];
  const m = FRAME_MERGE / 2;
  assert.deepEqual([ship.x, ship.y], [100 - FRAME_PAD - m, 100 - FRAME_HEAD - m]);
  assert.equal(ship.parts.length, 2, 'one outline piece per member');
  assert.deepEqual([ship.head.x, ship.head.y], [100 - FRAME_PAD - m, 100 - FRAME_HEAD - m], 'the name sits on the top member');
  assert.deepEqual(ship.ids, ['a', 'b']);
  assert.deepEqual(fr[1].ids, ['c'], 'the unplaced card is not in a frame');
});

test('frameAt: the section under a point (not the card’s own); dragging a card in another frame changes ITS section', () => {
  const fr = freeFrames([it('a', 'ship', 100, 100), it('c', 'sub', 900, 50)], nodes);
  assert.equal(frameAt(fr, 950, 100)?.nodeId, 'sub');
  assert.equal(frameAt(fr, 950, 100, 'sub'), undefined, 'its own section: only a move inside it');
  assert.equal(frameAt(fr, 600, 600), undefined, 'empty canvas');
});

test('moving a frame keeps the group’s shape; nothing leaves the canvas; the menu alternative puts it beside another', () => {
  const items = [it('a', 'ship', 100, 100), it('b', 'ship', 400, 300), it('c', 'sub', 900, 50)];
  const fr = freeFrames(items, nodes);
  assert.deepEqual(shiftFrame(fr[0], items, 50, -20), [{ id: 'a', x: 150, y: 80 }, { id: 'b', x: 450, y: 280 }]);
  assert.deepEqual(shiftFrame(fr[0], items, -500, -500), [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 300, y: 200 }], 'clamped by the member nearest the edge, the shape is kept');
  const { dx, dy } = beside(fr[0], fr[1]);
  const moved = shiftFrame(fr[0], items, dx, dy);
  assert.ok(moved[0].x > fr[1].x + fr[1].w, 'to the right of the other frame');
});

test('a free canvas scene carries nothing new in its data: frames are derived from the cards', () => {
  const o = (id: string, nodeId: string): ContextObject => ({ id, workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: id, content: id, nodeId, version: 1, createdAt: '', updatedAt: '' });
  const note: Note = { id: 'n1', workspaceId: 'w', nodeId: 'sub', content: 'یادداشت', createdAt: '', updatedAt: '' };
  const s = buildScene('free', { nodes, objects: [o('x', 'ship')], relationships: [], deliverables: [], notes: [note], canvas: { decisions: [], free: [{ itemRef: 'obj:x', x: 40, y: 80 }, { itemRef: 'note:n1', x: 500, y: 80 }] }, reviewIds: new Set(), staleAssetIds: new Set() });
  const fr = freeFrames(s.items, nodes);
  assert.deepEqual(fr.map((f) => f.nodeId).sort(), ['ship', 'sub']);
});

test('a section’s cards far apart get a frame each, with the same name; near ones share one', async () => {
  const { FRAME_MERGE } = await import('./canvasFrames');
  const fr = freeFrames([it('a', 'ship', 100, 100), it('b', 'ship', 100 + 220 + 2 * FRAME_PAD + FRAME_MERGE - 1, 100), it('far', 'ship', 2000, 100)], nodes);
  assert.equal(fr.length, 2);
  assert.deepEqual(fr.map((f) => f.ids), [['a', 'b'], ['far']]);
  assert.deepEqual(fr.map((f) => f.label), ['ارسال', 'ارسال']);
  assert.notEqual(fr[0].key, fr[1].key);
});

test('clearOf: the smallest move off another frame, never past the top or start; clear = no move', async () => {
  const { clearOf } = await import('./canvasFrames');
  const other = { x: 300, y: 0, w: 300, h: 300 };
  assert.deepEqual(clearOf({ x: 560, y: 100, w: 200, h: 100 }, [other], 24), { dx: 64, dy: 0 }, 'just past its end edge');
  assert.deepEqual(clearOf({ x: 0, y: 0, w: 200, h: 100 }, [other], 24), { dx: 0, dy: 0 });
  const m = clearOf({ x: 310, y: 10, w: 100, h: 100 }, [other], 24);
  assert.ok(m.dx >= 0 || 310 + m.dx >= 0);
  const b = { x: 310 + m.dx, y: 10 + m.dy, w: 100, h: 100 };
  assert.ok(b.x >= other.x + other.w + 24 || b.x + b.w <= other.x - 24 || b.y >= other.y + other.h + 24 || b.y + b.h <= other.y - 24);
});

test('an L-shaped group: its outline does not cover the empty corner, so a card set there is not inside it', () => {
  const fr = freeFrames([it('a', 'ship', 0, 100), it('b', 'ship', 0, 300), it('c', 'ship', 300, 300)], nodes);
  assert.equal(fr.length, 1);
  assert.equal(frameAt(fr, 400, 140), undefined, 'the corner beside «a» and above «c» is empty board');
  assert.equal(frameAt(fr, 100, 140)?.nodeId, 'ship');
});

test('«مرتب کن»: one frame per section, sections side by side and never touching, her order kept, the tray untouched', async () => {
  const { tidyFree } = await import('./canvasFrames');
  // «ship» split into two far groups (two frames of one name); «sub» stands higher, so it comes first
  const items = [it('a', 'ship', 100, 300), it('b', 'ship', 1400, 900), it('c', 'sub', 600, 50), it('d', 'gone', 50, 50), it('t', 'sub', 0, 0, true)];
  const moves = tidyFree(items, nodes);
  const at = new Map(items.map((i) => [i.id, { ...i }]));
  for (const m of moves) Object.assign(at.get(m.id)!, { x: m.x, y: m.y });
  assert.ok(!moves.some((m) => m.id === 't'), 'the tray stays as it is');
  const after = [...at.values()];
  const fr = freeFrames(after, nodes);
  assert.deepEqual(fr.map((f) => [f.nodeId, f.ids.length]).sort(), [['ship', 2], ['sub', 1]], 'each section is ONE frame again');
  // reading order in RTL: «sub» (it stood first) at the start edge = the right, then «ship», the item with no section last (left)
  const x = (id: string) => at.get(id)!.x;
  // three groups → rows of two: «sub» then «ship» in the first row (from the right), the item with no section below
  assert.ok(x('c') > x('a'));
  assert.ok(at.get('d')!.y > at.get('b')!.y, 'the third group starts the next row');
  assert.equal(x('a'), x('b'), 'one column');
  assert.ok(at.get('a')!.y < at.get('b')!.y, 'inside a section, her order (a stood above b)');
  const [f1, f2] = [fr.find((f) => f.nodeId === 'sub')!, fr.find((f) => f.nodeId === 'ship')!];
  assert.ok(f2.x + f2.w < f1.x, 'the frames do not touch');
  assert.ok(freeFrames(after, [...nodes, { id: 'gone', label: 'x', description: '' }]).every((f, i, a) => a.every((g, j) => i === j || g.x + g.w < f.x || f.x + f.w < g.x || g.y + g.h < f.y || f.y + f.h < g.y)), 'no two frames overlap');
  assert.ok(Math.min(...after.filter((i) => !i.unplaced).map((i) => i.x)) >= 40 + FRAME_PAD, 'nothing past the board edge');
  assert.deepEqual(tidyFree(after, nodes), [], 'tidy twice = nothing moves');
  const many = Array.from({ length: 8 }, (_, i) => it(`m${i}`, 'ship', 0, i * 200));
  const m2 = tidyFree(many, nodes);
  assert.equal(new Set(m2.map((m) => m.x)).size, 2, 'more than six: two columns');
});

test('one section is one frame: a card a little wider than the notes makes no step, and the outline is one line (§۱۷۳)', () => {
  const wide = { ...it('card', 'ship', 88, 260), w: 232 };
  const [f, ...rest] = freeFrames([it('a', 'ship', 100, 100), wide], nodes);
  assert.equal(rest.length, 0);
  const corners = (d: string) => (d.match(/Q/g) ?? []).length;
  assert.equal(corners(outlineOf(f.parts, f)), 4, 'a step where the wider card joins');
  // far enough apart to be hers, an L keeps its shape, still as one line
  const [l] = freeFrames([it('a', 'ship', 100, 100), it('b', 'ship', 360, 250)], nodes);
  const d = outlineOf(l.parts, l);
  assert.equal(corners(d), 8); assert.equal((d.match(/M/g) ?? []).length, 1);
});
