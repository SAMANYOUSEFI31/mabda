import test from 'node:test';
import assert from 'node:assert/strict';
import { sameTitled, proposalContext } from './proposalContext';
import type { ContextObject } from '../types';

const o = (id: string, p: Partial<ContextObject> = {}): ContextObject => ({
  id, workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: id, content: id, nodeId: 'offer', version: 1, createdAt: '', updatedAt: '', ...p,
});

test('same slot → the proposal replaces that live object', () => {
  const r = proposalContext(o('p', { status: 'Proposed', slotKey: 'audience', title: 'مخاطب جدید' }), [o('a', { slotKey: 'audience', title: 'مخاطب' }), o('b')]);
  assert.equal(r.replaces?.id, 'a');
});

test('same title is not yet the same thing: said as `sameTitle`, never `replaces` (bench B4: 4 of 6 wrong); a different type is not even that', () => {
  const p = o('p', { status: 'Proposed', title: 'قیمت  پایه' });
  const r0 = proposalContext(p, [o('a', { title: 'قیمت پایه' })]);
  assert.deepEqual([r0.replaces, r0.sameTitle?.id], [undefined, 'a']);
  const r = proposalContext(p, [o('c', { type: 'Fact', title: 'قیمت پایه' })]);
  assert.deepEqual([r.replaces, r.sameTitle], [undefined, undefined]);
  assert.deepEqual(r.related.map((x) => x.id), []);
});

test('the same sentence with another amount is NOT a default «جایگزینی»: it is named, replacing stays one tap (1405/09/13, §۷۳)', () => {
  const p = o('p', { status: 'Proposed', type: 'Fact', title: 'اجارهٔ دفتر', content: 'ماهی ۲۲ میلیون' });
  const c = proposalContext(p, [o('a', { type: 'Fact', title: 'اجاره دفتر', content: 'ماهی ۱۸ میلیون' })]);
  assert.deepEqual([c.replaces, c.sameTitle?.id], [undefined, 'a']);
  // two events, not one value renewed (B10 round 5)
  const e = proposalContext(o('e', { status: 'Proposed', type: 'Fact', title: 'کرایه', content: 'کرایه ۳ میلیون تومان شد' }), [o('f', { type: 'Fact', title: 'کرایه', content: 'کرایه ۲ میلیون تومان شد' })]);
  assert.deepEqual([e.replaces, e.sameTitle?.id], [undefined, 'f']);
  const q = o('q', { status: 'Proposed', type: 'Fact', title: 'تخفیف', content: '۲۰٪ برای خرید عمده' });
  const r = proposalContext(q, [o('b', { type: 'Fact', title: 'تخفیف', content: '۱۰٪ برای دانشجوها' })]);
  assert.deepEqual([r.replaces, r.sameTitle?.id], [undefined, 'b']);
});

test('shared title words are never «related» (1405/09/12: «نزدیک به این…؛ با هم می‌خوانند؟» removed, gates 2, 7, 10)', () => {
  const p = o('p', { status: 'Proposed', title: 'قیمت پایه ماهانه محصول' });
  const objs = [o('near1', { title: 'قیمت پایه محصول' }), o('near2', { title: 'قیمت ماهانه' }), o('far', { title: 'لحن برند' })];
  const r = proposalContext(p, objs);
  assert.deepEqual([r.replaces, r.sameTitle, r.related], [undefined, undefined, []]);
});

test('a slot with two answers: no replace, both are listed as related; with one answer, that one', () => {
  const r = proposalContext(o('p', { status: 'Proposed', slotKey: 's' }), [o('a', { slotKey: 's' }), o('b', { slotKey: 's' })]);
  assert.deepEqual([r.replaces?.id, r.related.map((x) => x.id)], [undefined, ['a', 'b']], 'which of two answers it edits is not known (1405/09/13: it replaced the first)');
  const one = proposalContext(o('p', { status: 'Proposed', slotKey: 's' }), [o('a', { slotKey: 's' })]);
  assert.equal(one.replaces?.id, 'a', 'the one answer of the slot');
  const claim = proposalContext(o('p', { status: 'Proposed', slotKey: 's', title: 'اجاره دفتر', content: 'ماهی ۲۲ میلیون تومان' }), [o('a', { slotKey: 's', title: 'اجاره دفتر', content: 'ماهی ۱۸ میلیون تومان' }), o('b', { slotKey: 's', title: 'اجاره انبار', content: 'ماهی ۵ میلیون تومان' })]);
  assert.deepEqual([claim.replaces?.id, claim.sameTitle?.id, claim.related.map((x) => x.id)], [undefined, 'a', ['b']], 'the same sentence with a new number proves no edit: named, one tap away');
});

test('a proposal says its PROVABLE contradictions on its card; a model verdict and a pair it replaces are not said there', async () => {
  const { unresolvedContradictions } = await import('./contradictionCandidates');
  const { proposalConflicts } = await import('./proposalContext');
  const yes = o('yes', { type: 'Constraint', title: 'ارسال', content: 'ارسال رایگان نیست.' });
  const no = o('no', { status: 'Proposed', title: 'ارسال', content: 'ارسال رایگان است.' });
  const other = o('other', { title: 'قهوه', content: 'قهوه نمی‌فروشیم.' });
  const list = unresolvedContradictions([yes, no, other], []);
  const got = proposalConflicts(no, list);
  assert.deepEqual(got.map((c) => c.other.id), ['yes']);
  assert.match(got[0].reason, /رایگان/, 'the evidence is the rule\'s own words');
  assert.deepEqual(proposalConflicts(no, list.map((c) => ({ ...c, source: 'semantic' as const }))), [], 'a model verdict is not proof');
  assert.deepEqual(proposalConflicts(other, list), [], 'none is just nothing said');
});

test('the item\'s page names the live items under the same title in any section, its own first; never another type or a past one (§۹۴)', () => {
  const me = o('me', { title: 'اجارهٔ ماهانه', nodeId: 'money', type: 'Decision' });
  const list = [me,
    o('far', { title: 'اجارهٔ ماهانه؟', nodeId: 'home', type: 'Decision' }), o('near', { title: 'اجارهٔ ماهانه.', nodeId: 'money', type: 'Decision' }),
    o('fact', { title: 'اجارهٔ ماهانه', nodeId: 'money', type: 'Fact' }), o('old', { title: 'اجارهٔ ماهانه', nodeId: 'money', type: 'Decision', status: 'Superseded' }),
    o('else', { title: 'اجارهٔ سالانه', nodeId: 'money', type: 'Decision' })];
  assert.deepEqual(sameTitled(me, list).map((x) => x.id), ['near', 'far']);
  assert.deepEqual(sameTitled({ ...me, title: ' ' }, list), []);
});
