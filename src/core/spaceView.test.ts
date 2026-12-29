import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorkspaceState } from '../types/state';
import { KINDS_KEPT, putRows, SpaceView, type RowsChanged, type SpaceChanged } from './spaceView';

type Row = { id: string; title: string };
const row = (id: string, title = id): Row => ({ id, title });
/** a page with a few items; only what these tests look at */
const page = (objects: Row[], id = 'w') => ({ workspace: { id }, objects, ...Object.fromEntries(['nodes', 'samples', 'relationships', 'notes', 'thoughts', 'deliverables', 'files', 'sessions', 'measurements', 'ledger'].map((k) => [k, []])), canvas: { decisions: [], free: [] } }) as unknown as WorkspaceState;
const act = (seq: number, objects: RowsChanged<Row>, whole: SpaceChanged['whole'] = {}, workspaceId = 'w'): SpaceChanged => ({ workspaceId, seq, kinds: { objects }, whole });
const said = (d: unknown) => (d as { objects: Row[] }).objects.map((o) => `${o.id}:${o.title}`).join(' ');
const opened = (rows: Row[], seq = 10) => { const v = new SpaceView(); return { v, d: v.read(page(rows), seq) }; };

test('a row comes to its own place, one that was here keeps the place its day gives it, and one that is gone leaves', () => {
  const day = (id: string, createdAt: string, title = id) => ({ id, title, createdAt });
  const list = [day('c', '3'), day('b', '2'), day('a', '1')];
  assert.equal(said({ objects: putRows(list, { rows: [day('b', '2', 'new'), day('d', '4'), day('back', '2')], gone: ['a', 'never here'] }, KINDS_KEPT.objects) }), 'd:d c:c b:new back:back');
  assert.equal(said({ objects: putRows([...list].reverse(), { rows: [day('d', '4')] }, KINDS_KEPT.thoughts) }), 'a:a b:b c:c d:d');
  assert.equal(said({ objects: putRows(list, { all: [day('x', '9')] }, KINDS_KEPT.specs) }), 'x:x');
});
test('two answers that cross: the older act does not put its row over the newer one, and what only it did is still put in', () => {
  const { v, d } = opened([row('a'), row('b')]);
  const first = act(11, { rows: [row('a', 'first'), row('b', 'first')] }, { judgments: 'old' as never }), second = act(12, { rows: [row('a', 'second')] }, { judgments: 'new' as never });
  const now = [second, first].reduce((p, c) => { v.add(c); return v.withAct(p, c)!; }, d);
  assert.equal(said(now), 'a:second b:first');
  assert.equal(now.judgments as never, 'new');
});
test('a row taken away by a newer act does not come back with an older answer', () => {
  const { v, d } = opened([row('a')]);
  const now = [act(12, { rows: [], gone: ['n'] }), act(11, { rows: [row('n')] })].reduce((p, c) => v.withAct(p, c)!, d);
  assert.equal(said(now), 'a:a');
});
test('a whole reading that was made before an act gets the act back; one made after it is taken as it is', () => {
  const { v, d } = opened([row('a')]);
  const c = act(20, { rows: [row('a', 'saved')] });
  v.add(c); v.withAct(d, c);
  assert.equal(said(v.read(page([row('a')]), 15)), 'a:saved');
  assert.equal(said(v.read(page([row('a', 'from the phone')]), 25)), 'a:from the phone');
  // the same answer again (a repeated request) is older than what is on the page now
  assert.equal(said(v.withAct(page([row('a', 'from the phone')]), c)), 'a:from the phone');
});
test('an act of another space changes nothing on the page, and is there when that space is opened by an older reading', () => {
  const { v, d } = opened([row('a')]);
  const c = act(20, { rows: [row('x', 'saved')] }, {}, 'other');
  v.add(c);
  assert.equal(v.withAct(d, c), d);
  assert.equal(said(v.read(page([row('x')], 'other'), 15)), 'x:saved');
});
test('an older server gives no number: its reading is taken as it is', () => {
  const v = new SpaceView();
  v.add(act(20, { rows: [row('a', 'saved')] }));
  assert.equal(said(v.read(page([row('a', 'read')]))), 'a:read');
});
