import test from 'node:test';
import assert from 'node:assert/strict';
import { proposalContext } from './proposalContext';
import type { ContextObject } from '../types';

const o = (id: string, p: Partial<ContextObject> = {}): ContextObject => ({
  id, workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: id, content: id, nodeId: 'offer', version: 1, createdAt: '', updatedAt: '', ...p,
});

test('same slot → the proposal replaces that live object', () => {
  const r = proposalContext(o('p', { status: 'Proposed', slotKey: 'audience', title: 'مخاطب جدید' }), [o('a', { slotKey: 'audience', title: 'مخاطب' }), o('b')]);
  assert.equal(r.replaces?.id, 'a');
});

test('same title is not yet the same thing: said as `sameTitle`, never `replaces` (bench B4: 4 of 6 wrong); a different type is only «related»', () => {
  const p = o('p', { status: 'Proposed', title: 'قیمت  پایه' });
  const r0 = proposalContext(p, [o('a', { title: 'قیمت پایه' })]);
  assert.deepEqual([r0.replaces, r0.sameTitle?.id], [undefined, 'a']);
  const r = proposalContext(p, [o('c', { type: 'Fact', title: 'قیمت پایه' })]);
  assert.deepEqual([r.replaces, r.sameTitle], [undefined, undefined]);
  assert.deepEqual(r.related.map((x) => x.id), ['c']);
});

test('the same claim with another amount → replaces (the rule of «به‌روزرسانی» in answerMapping, #178)', () => {
  const p = o('p', { status: 'Proposed', type: 'Fact', title: 'اجارهٔ دفتر', content: 'ماهی ۲۲ میلیون' });
  assert.equal(proposalContext(p, [o('a', { type: 'Fact', title: 'اجاره دفتر', content: 'ماهی ۱۸ میلیون' })]).replaces?.id, 'a');
  const q = o('q', { status: 'Proposed', type: 'Fact', title: 'تخفیف', content: '۲۰٪ برای خرید عمده' });
  const r = proposalContext(q, [o('b', { type: 'Fact', title: 'تخفیف', content: '۱۰٪ برای دانشجوها' })]);
  assert.deepEqual([r.replaces, r.sameTitle?.id], [undefined, 'b']);
});

test('no match → related = same-node objects sharing two claim words, best first, max 3; other nodes, proposals and superseded ones are ignored', () => {
  const p = o('p', { status: 'Proposed', title: 'قیمت پایه ماهانه محصول' });
  const objs = [
    o('near1', { title: 'قیمت پایه محصول' }), o('near2', { title: 'قیمت ماهانه' }), o('far', { title: 'لحن برند' }),
    o('other', { title: 'قیمت پایه ماهانه محصول', nodeId: 'brand' }), o('prop', { title: 'قیمت پایه محصول', status: 'Proposed' }), o('old', { title: 'قیمت پایه محصول', status: 'Superseded' }),
  ];
  const r = proposalContext(p, objs);
  assert.equal(r.replaces, undefined);
  assert.deepEqual(r.related.map((x) => x.id), ['near1', 'near2']);
  assert.ok(proposalContext(p, [1, 2, 3, 4, 5].map((i) => o(`n${i}`, { title: 'قیمت پایه ماهانه' }))).related.length <= 3);
});

test('same-slot objects other than the replaced one are listed as related', () => {
  const r = proposalContext(o('p', { status: 'Proposed', slotKey: 's' }), [o('a', { slotKey: 's' }), o('b', { slotKey: 's' })]);
  assert.deepEqual([r.replaces?.id, r.related.map((x) => x.id)], ['a', ['b']]);
});
