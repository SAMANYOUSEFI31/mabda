import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockScroll, holdInert } from './pageLock';

/** a window whose bar takes `lane` px; an engine that holds no place for it gets wider when the bar goes */
const doc = (lane = 0) => { const body = { style: { overflow: '' }, children: [] as Element[] }; return { body, documentElement: { get clientWidth() { return 1000 - (body.style.overflow === 'hidden' ? 0 : lane); }, style: { paddingInlineStart: '' } } }; };

test('nested lock released parent-first leaves the page scrollable', () => {
  const d = doc();
  const parent = lockScroll(d);
  const child = lockScroll(d);
  parent(); assert.equal(d.body.style.overflow, 'hidden');
  child(); assert.equal(d.body.style.overflow, '');
});

test('nested lock released child-first and double release are safe', () => {
  const d = doc();
  const a = lockScroll(d); const b = lockScroll(d);
  b(); b(); assert.equal(d.body.style.overflow, 'hidden');
  a(); assert.equal(d.body.style.overflow, '');
});

test('where the engine holds no place for the window\'s bar, an open dialog keeps the page as wide as it was, and gives the place back', () => {
  const d = doc(12), text = () => d.documentElement.clientWidth - (parseFloat(d.documentElement.style.paddingInlineStart) || 0);
  const before = text(); const a = lockScroll(d); const b = lockScroll(d);
  assert.equal(text(), before); a(); assert.equal(text(), before); b(); assert.equal(text(), before); assert.equal(d.documentElement.style.paddingInlineStart, '');
});

test('inert stays until the last holder releases, in any order', () => {
  const attrs = new Set<string>();
  const el = { setAttribute: (k: string) => attrs.add(k), removeAttribute: (k: string) => attrs.delete(k), hasAttribute: (k: string) => attrs.has(k) } as unknown as Element;
  const a = holdInert([el]); const b = holdInert([el]);
  a(); assert.ok(attrs.has('inert'));
  b(); assert.ok(!attrs.has('inert'));
});

test('what was inert before a dialog opened stays inert after it closes (the copy that plays the last dialog\'s exit)', () => {
  const attrs = new Set(['inert']);
  const el = { setAttribute: (k: string) => attrs.add(k), removeAttribute: (k: string) => attrs.delete(k), hasAttribute: (k: string) => attrs.has(k) } as unknown as Element;
  const a = holdInert([el]); const b = holdInert([el]);
  a(); b(); assert.ok(attrs.has('inert'));
});

test('three boxes closed in any order: the page is locked until the last one, then free, and no leaving copy is ever made reachable', () => {
  const el = (inert = false) => { const a = new Set(inert ? ['inert'] : []); return { setAttribute: (k: string) => a.add(k), removeAttribute: (k: string) => a.delete(k), hasAttribute: (k: string) => a.has(k) } as unknown as Element; };
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    // as Dialog does it: a box locks everything on the page but itself; closing takes it off the page, puts an inert copy there, then unlocks
    const d = doc(); const app = el(); const body = [app]; const copies = [el(true)]; body.push(copies[0]);
    const boxes = [0, 1, 2].map(() => { const layer = el(); body.push(layer); const inert = holdInert(body.filter((n) => n !== layer)); const scroll = lockScroll(d); return { layer, inert, scroll }; });
    order.forEach((n, i) => {
      const b = boxes[n]; body.splice(body.indexOf(b.layer), 1); const copy = el(true); body.push(copy); copies.push(copy); b.inert(); b.scroll();
      const open = i < 2;
      assert.equal(app.hasAttribute('inert'), open, `${order}: the page after ${i + 1} closed`);
      assert.equal(d.body.style.overflow, open ? 'hidden' : '', `${order}: the scroll after ${i + 1} closed`);
      assert.ok(copies.every((c) => c.hasAttribute('inert')), `${order}: a leaving copy can be reached`);
      const top = [2, 1, 0].find((x) => !order.slice(0, i + 1).includes(x)); if (top !== undefined) assert.ok(!boxes[top].layer.hasAttribute('inert'), `${order}: the box on top is locked`);
    });
  }
});
