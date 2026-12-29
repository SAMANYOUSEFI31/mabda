import test from 'node:test';
import assert from 'node:assert/strict';
import { bringTo, closedIn, lineAndRest, movedTo, notesToBring, standing, takenOff } from './boardPlaces.ts';
import { freeFrames } from './canvasFrames.ts';
import { buildScene } from './canvasScene.ts';
import { parseThinking } from './thinkingMarkers.ts';

const row = (id: string, content: string, x = {}) => ({ id, content, nodeId: 'n', createdAt: '2026-01-01T00:00:00Z', ...x }) as any;
const thoughtsOf = (note: any, x: any = {}) => parseThinking(note.content).map((t: any, i: number) => ({ id: `${note.id}-t${i}`, noteId: note.id, sourceNoteId: note.id, sourceLineKey: t.hash, kind: t.kind, text: t.text, nodeId: 'n', status: 'raw', key: `${note.id}-${i}`, hash: t.hash, line: t.line, ...x })) as any[];
const item = (id: string, x = {}) => ({ id, nodeId: 'n', type: 'Fact', status: 'Confirmed', title: id, content: id, version: 1, ...x }) as any;
const scene = (notes: any[], thoughts: any[], objects: any[], free: any[]) => buildScene('free', { nodes: [], objects, relationships: [], deliverables: [], notes, thoughts, canvas: { decisions: [], free }, reviewIds: new Set() } as any, { tray: true });

const Q = row('q', '[سؤال] از کی باز کنیم؟');
const at = [{ itemRef: 'note:q', x: 300, y: 90 }];

test('a closed thought leaves the board; what it became stands in its place; opened again it is back where it was', () => {
  const open = thoughtsOf(Q);
  assert.equal(scene([Q], open, [], at).items[0].thought?.id, 'q-t0');
  const closed = thoughtsOf(Q, { status: 'resolved', resolvedObjectId: 'o1' });
  const [card, ...more] = scene([Q], closed, [item('o1')], at).items;
  assert.equal(more.length, 0);
  assert.deepEqual([card.kind, card.objectId, card.x, card.y, card.standsAt], ['object', 'o1', 300, 90, 'q']);
  // moved while it stands there, the thought comes back to where the card is
  assert.deepEqual(movedTo(card, { x: 5, y: 6 }), { type: 'moveNote', noteId: 'q', x: 5, y: 6 });
  // wrong, set aside, archived or erased: nothing stands there, and never a «یادداشت»
  assert.deepEqual(scene([Q], thoughtsOf(Q, { status: 'resolved' }), [], at).items, []);
  assert.deepEqual(scene([Q], closed, [item('o1', { status: 'Archived' })], at).items, []);
});

test('an item with a place of its own is drawn once, there; taking it off takes every place, and undo gives them back', () => {
  const closed = thoughtsOf(Q, { status: 'resolved', resolvedObjectId: 'o1' });
  const free = [...at, { itemRef: 'obj:o1', x: 7, y: 8 }] as any[];
  const items = scene([Q], closed, [item('o1')], free).items;
  assert.deepEqual(items.map((i) => [i.objectId, i.x, i.standsAt]), [['o1', 7, undefined]]);
  const off = takenOff(items[0], free, standing([Q], closed, [item('o1')], free));
  assert.deepEqual(off.redo.map((a) => a.type).sort(), ['unplaceNote', 'unplaceObject']);
  assert.deepEqual(off.undo.map((a) => a.type).sort(), ['moveNote', 'placeObject']);
});

test('a note of hers never leaves the board because a line of it was closed, nor while one thought of a row is open', () => {
  const mine = row('m', 'یک متن\n[سؤال] چه رنگی؟', { asThought: false });
  assert.equal(closedIn(mine, thoughtsOf(mine, { status: 'resolved' })), undefined);
  const two = row('two', '[سؤال] یک؟\n[سؤال] دو؟');
  const [a, b] = thoughtsOf(two);
  assert.equal(closedIn(two, [{ ...a, status: 'resolved' }, b]), undefined);
  assert.equal(closedIn(two, [{ ...a, status: 'resolved' }, { ...b, status: 'resolved' }])?.length, 2);
});

test('only her notes that are off the board are offered, newest first; one with an open thought waits in the tray', () => {
  const plain = row('p', 'فهرست خرید', { asThought: false });
  const later = row('l', 'نشانی‌ها', { asThought: false, createdAt: '2026-02-01T00:00:00Z' });
  const mixed = row('m', 'یک متن\n[سؤال] چه رنگی؟', { asThought: false });
  const t = [...thoughtsOf(Q), ...thoughtsOf(mixed)];
  assert.deepEqual(notesToBring([plain, later, Q, mixed], t, []).map((n) => n.id), ['l', 'p']);
  assert.deepEqual(notesToBring([plain, later], t, [{ itemRef: 'note:l' }] as any).map((n) => n.id), ['p']);
});

test('new cards cover no card, and a long note is named by its first words with the rest under it', () => {
  const card = (id: string, nodeId: string, x = 0, y = 0) => ({ id, nodeId, x, y, w: 220, h: 120 });
  const nodes = [{ id: 'a', label: 'a', children: [] }, { id: 'b', label: 'b', children: [] }] as any[];
  const three = [card('a1', 'a'), card('b1', 'b'), card('a2', 'a')], looking = { x: 0, y: 0, w: 900 };
  const box = (m: any) => ({ x: m.x, y: m.y, w: 220, h: 120 });
  const apart = (p: any, q: any) => p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
  const free = bringTo(three, [], nodes, looking);
  assert.equal(free.length, 3); free.forEach((m, i) => free.slice(i + 1).forEach((n) => assert.ok(apart(box(m), box(n)))));
  assert.ok(free.every((m) => m.x >= 0 && m.x + 220 <= 900), 'out of sight');
  assert.equal(free.find((m) => m.id === 'a1')!.x, free.find((m) => m.id === 'a2')!.x, 'a section is one column');
  const frames = freeFrames(three.map((c) => ({ ...c, ...free.find((m) => m.id === c.id)! })), nodes);
  assert.equal(frames.length, 2); assert.ok(apart(frames[0], frames[1]), 'one section stands across another');
  // something is already there: all of them go under it
  assert.ok(bringTo(three, [card('old', 'a', 600, 100)], nodes, looking).every((m) => m.y > 220));
  // the same first line as in the notes list, never cut in the middle of a sentence
  assert.deepEqual(lineAndRest('## کوتاه'), { title: 'کوتاه', content: '' });
  const long = 'هر روز صبح پیش از باز کردن در مغازه باید یخچال و چراغ‌ها را ببینیم و بنویسیم و کلید را سر جایش بگذاریم';
  assert.deepEqual(lineAndRest(`\n${long}\nبعد **حساب** شب`), { title: long, content: 'بعد حساب شب' });
});
