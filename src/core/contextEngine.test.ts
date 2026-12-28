/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sameQuantity,
  getAncestorNodeIds,
  calculateReadinessAndGaps, gapLine,
  detectContradictions,
  findForRequired,
  fillsItem,
  extractQuantities,
  gapOrder,
} from './contextEngine';
import { DEFAULT_TREE_NODES, WORKSTREAM_SPECS } from './specs';
import { ContextObject } from '../types';

test('getAncestorNodeIds traverses parent branches up to root', () => {
  const chain = getAncestorNodeIds('offer', DEFAULT_TREE_NODES);
  assert.deepEqual(chain, ['offer', 'product', 'business']);

  const brandChain = getAncestorNodeIds('content', DEFAULT_TREE_NODES);
  assert.deepEqual(brandChain, ['content', 'brand', 'business']);
});

test('calculateReadinessAndGaps detects missing required items and calculates score', () => {
  const spec = WORKSTREAM_SPECS[0]; // main_positioning
  const emptyResult = calculateReadinessAndGaps(spec, []);
  assert.equal(emptyResult.score, 0);
  assert.equal(emptyResult.status, 'blocked');
  assert.equal(emptyResult.gaps.length > 0, true);

  const mockObjects: ContextObject[] = [
    {
      id: 'c1',
      workspaceId: 'ws_1',
      type: 'Fact',
      status: 'Confirmed',
      provenance: 'User Input',
      title: 'حوزهٔ کسب‌وکار و تخصص',
      content: 'ما به صورت تخصصی مشاوره استراتژی برند و محتوا ارائه می‌دهیم.',
      nodeId: 'business',
      version: 1,
      createdAt: '2026-10-31',
      updatedAt: '2026-10-31',
    },
    {
      id: 'c2',
      workspaceId: 'ws_1',
      type: 'Decision',
      status: 'Confirmed',
      provenance: 'User Input',
      title: 'مخاطب اصلی',
      content: 'مخاطبان هدف ما فریلنسرها، مشاوران سولو و استارتاپ‌های نوپا هستند.',
      nodeId: 'business',
      version: 1,
      createdAt: '2026-10-31',
      updatedAt: '2026-10-31',
    },
  ];

  const partialResult = calculateReadinessAndGaps(spec, mockObjects);
  assert.equal(partialResult.confirmedCount >= 1, true);
  assert.equal(partialResult.score >= 40, true);
});

test('fillsItem: only the same words (or an explicit slot) fill an item; a title that contains the label never does', () => {
  const o = (title: string, extra: Partial<ContextObject> = {}): ContextObject => ({ id: 'x', workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content: 'متن', nodeId: 'n', version: 1, createdAt: '', updatedAt: '', ...extra });
  const budget = { key: 'trip_budget', label: 'بودجه' };
  // adversarial: each title contains the label but is another thing
  for (const t of ['بودجهٔ خرید ماهانه', 'بودجه تبلیغات سال بعد', 'بی‌بودجه', 'سقف بودجه', 'بودجه‌بندی خانه']) assert.equal(fillsItem(budget, o(t)), false, t);
  assert.equal(fillsItem(budget, o('بودجه')), true);
  assert.equal(fillsItem(budget, o(' بودجه ')), true);
  assert.equal(fillsItem({ key: 'aud', label: 'مخاطب اصلی (ICP)' }, o('مخاطب اصلی')), true, 'the parenthesis of a label is not part of what she types');
  assert.equal(fillsItem({ key: 'aud', label: 'مخاطب اصلی' }, o('مخاطب اصلی (ICP)')), true);
  assert.equal(fillsItem(budget, o('هر چیزی', { slotKey: 'trip_budget' })), true, 'an explicit slot fills its item');
  assert.equal(fillsItem(budget, o('بودجه', { slotKey: 'other' })), false, 'and no other');
  assert.equal(fillsItem(budget, o('بودجه', { content: '  ' })), false, 'an empty truth fills nothing');
});

test('a redline contradiction requires both the same sentence and compatible title scope', () => {
  const conflictingObjects: ContextObject[] = [
    {
      id: 'c1',
      workspaceId: 'ws_1',
      type: 'Constraint',
      status: 'Confirmed',
      provenance: 'User Input',
      title: 'مرز قیمت‌گذاری',
      content: 'ما تخفیف نداریم.',
      nodeId: 'offer',
      version: 1,
      createdAt: '2026-10-31',
      updatedAt: '2026-10-31',
    },
    {
      id: 'c2',
      workspaceId: 'ws_1',
      type: 'Decision',
      status: 'Confirmed',
      provenance: 'User Input',
      title: 'کمپین بلک‌فرایدی',
      content: 'برای جشنواره ۵۰٪ تخفیف داریم.',
      nodeId: 'offer',
      version: 1,
      createdAt: '2026-10-31',
      updatedAt: '2026-10-31',
    },
  ];

  // different words around the same «تخفیف داریم» are not the same claim: silent (a model's question, not a rule's)
  assert.equal(detectContradictions(conflictingObjects).length, 0);
  assert.equal(detectContradictions([conflictingObjects[0], { ...conflictingObjects[1], content: 'ما ۵۰٪ تخفیف داریم.' }]).length, 1, 'a first-person red line holds wherever it governs, whatever the titles');
  const same = [conflictingObjects[0], { ...conflictingObjects[1], title: conflictingObjects[0].title, content: 'ما ۵۰٪ تخفیف داریم.' }];
  const contradictions = detectContradictions(same);
  assert.equal(contradictions.length, 1);
  assert.match(contradictions[0].reason, /^خط قرمز می‌گوید «ما تخفیف نداریم»/);
});

const obj = (over: Partial<ContextObject>): ContextObject => ({
  id: 'o', workspaceId: 'ws_1', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 't', content: 'c',
  nodeId: 'business', version: 1, createdAt: '2026-10-31', updatedAt: '2026-10-31', ...over,
});

test('an unrelated fact in the same node does NOT fill required items', () => {
  const spec = WORKSTREAM_SPECS[0];
  const result = calculateReadinessAndGaps(spec, [obj({ id: 'x', title: 'ساعت کاری دفتر', content: 'شنبه تا چهارشنبه ۹ تا ۱۷' })]);
  assert.equal(result.score, 0);
  assert.equal(result.status, 'blocked');
  assert.equal(result.gaps.filter((g) => g.status === 'missing' && g.importance === 'required').length, spec.requiredContext.length);
});

test('title matching is Persian-aware (ZWNJ, hamza, parenthetical in label) and Confirmed beats Proposed', () => {
  const req = { label: 'حوزهٔ کسب‌وکار و تخصص' };
  const proposed = obj({ id: 'p', status: 'Proposed', title: 'حوزه کسب و کار و تخصص', content: 'x' });
  assert.equal(findForRequired(req, [proposed]), undefined); // different words (کسب و کار vs کسب‌وکار) -> not guessed
  const confirmed = obj({ id: 'c', title: 'حوزه کسب‌وکار و تخصص', content: 'مشاوره' });
  assert.equal(findForRequired(req, [proposed, confirmed])?.id, 'c');
  assert.equal(findForRequired({ label: 'مخاطب اصلی' }, [obj({ title: 'مخاطب اصلی', content: 'فریلنسرها' })])?.id, 'o');
});

test('gaps never carry canned suggested answers', () => {
  const r = calculateReadinessAndGaps(WORKSTREAM_SPECS[0], []);
  assert.ok(r.gaps.every((g) => g.suggestedAnswers.length === 0));
});

test('extractQuantities reads Persian digits, multipliers and units', () => {
  const q = extractQuantities('قیمت ۴ میلیون تومان و ۱۰٪ تخفیف برای ۳۰ روز');
  assert.deepEqual(q.map((x) => [x.cls, x.value]), [['money', 4_000_000], ['percent', 10], ['duration', 30 * 24]]); // time is one class, in hours
});

test('two facts are never set against each other, even the same sentence with two prices (1405/09/13, §۷۳: meaning, not form)', () => {
  const a = obj({ id: 'a', title: 'قیمت بسته پایه', content: 'قیمت بسته پایه ۴ میلیون تومان است.' });
  const b = obj({ id: 'b', title: 'قیمت بسته پایه', content: 'قیمت بسته پایه ۲ میلیون تومان است.' });
  assert.equal(detectContradictions([a, b]).length, 0);
});

test('slot binding: an explicit slotKey fills exactly its item; title matching is for legacy objects only', () => {
  const req = { key: 'target_audience', label: 'مخاطب اصلی' };
  const legacy = obj({ id: 'l', title: 'مخاطب اصلی', content: 'فریلنسرها' });
  assert.equal(fillsItem(req, legacy), true, 'no slotKey → title match (old data)');
  // an object with a slotKey is bound to THAT slot: a matching title no longer matters, a different title does not matter either
  const bound = obj({ id: 'b', title: 'هر عنوان دیگری', content: 'مدیران محصول', slotKey: 'target_audience' });
  assert.equal(fillsItem(req, bound), true);
  const other = obj({ id: 'o', title: 'مخاطب اصلی', content: 'x', slotKey: 'core_problem' });
  assert.equal(fillsItem(req, other), false, 'same title but bound to another slot → does not fill this one');
  assert.equal(fillsItem({ label: 'مخاطب اصلی' }, bound), false, 'an item without a key cannot be filled by a slot-bound object');
  // explicit slot beats a legacy title match, even when the legacy one is Confirmed and the bound one only Proposed
  assert.equal(findForRequired(req, [{ ...legacy, status: 'Confirmed' }, { ...bound, status: 'Proposed' }])?.id, 'b');
  assert.equal(findForRequired(req, [{ ...other, status: 'Confirmed' }]), undefined);
});

test('readiness: the answer of a Gap (title = label, slotKey = key) closes the gap; a renamed object keeps filling its slot', () => {
  const spec = WORKSTREAM_SPECS[0];
  const item = spec.requiredContext.find((r) => r.key === 'target_audience')!;
  const gapOf = (objs: ContextObject[]) => calculateReadinessAndGaps(spec, objs).gaps.find((g) => g.key === item.key);
  assert.equal(gapOf([])?.status, 'missing');
  const answered = obj({ id: 'a', title: 'یک عنوان کاملاً دلخواه', content: 'سولوفاندرهای ایرانی', slotKey: item.key });
  assert.equal(gapOf([answered]), undefined);
  assert.equal(gapOf([{ ...answered, slotKey: undefined }])?.status, 'missing', 'without the slot (and without the title) it is a gap again');
});

test('readiness judges validity at the given `now`, not the wall clock (CORE-05)', () => {
  const spec = { ...WORKSTREAM_SPECS[0], requiredContext: [{ key: 'aud', label: 'مخاطب اصلی', description: 'مخاطب' }] } as typeof WORKSTREAM_SPECS[0];
  const item = obj({ id: 'a', title: 'مخاطب اصلی', content: 'فریلنسرها', validUntil: '2030-01-01' });
  // still valid today, but already expired at the `now` this call asks about
  const later = calculateReadinessAndGaps(spec, [item], [], {}, '2031-01-01T00:00:00Z');
  assert.equal(later.gaps.find((g) => g.key === 'aud')?.status, 'missing');
  const before = calculateReadinessAndGaps(spec, [item], [], {}, '2029-01-01T00:00:00Z');
  assert.notEqual(before.gaps.find((g) => g.key === 'aud')?.status, 'missing');
});

test('durations in different units are one class: «۲۴ ساعت» = «۱ روز», «۲۴ ساعت» ≠ «۳ روز»; «۴ هفته» ≈ «یک ماه» (algorithm review #3)', () => {
  const q = (content: string) => extractQuantities(content)[0];
  assert.equal(sameQuantity(q('پاسخ ظرف ۲۴ ساعت'), q('پاسخ ظرف ۳ روز')), false);
  assert.equal(sameQuantity(q('پاسخ ظرف ۲۴ ساعت'), q('پاسخ ظرف ۱ روز')), true);
  assert.equal(sameQuantity(q('تحویل ۴ هفته'), q('تحویل ۱ ماه')), true, 'a month is not exactly four weeks; the same claim');
  assert.equal(sameQuantity(q('تحویل ۳۰ روز'), q('تحویل ۴۵ روز')), false);
});

test('a sentence that refuses the discount does not «define» one: «حتی تخفیف ۱۰٪ هم نمی‌دهیم» agrees with «تخفیف نداریم» (algorithm review #3)', () => {
  const rule = obj({ id: 'r', type: 'Constraint', title: 'تخفیف', content: 'تخفیف نداریم.' });
  assert.equal(detectContradictions([rule, obj({ id: 'x', title: 'سیاست قیمت', content: 'حتی تخفیف ۱۰٪ هم نمی‌دهیم.' })]).length, 0);
  assert.equal(detectContradictions([rule, obj({ id: 'y', title: 'جشنواره', content: 'بقیهٔ سال نداریم. تخفیف ۲۰٪ داریم.' })]).length, 0, 'one sentence of a longer text is not what the item says (§۹۲)');
  assert.equal(detectContradictions([rule, obj({ id: 'w', title: 'جشنواره', content: 'تخفیف ۲۰٪ داریم.' })]).length, 1);
  assert.equal(detectContradictions([rule, obj({ id: 'z', title: 'جشنواره', content: 'برای عید تخفیف ۲۰٪ داریم.' })]).length, 0, '«برای عید»: a scoped yes against an unscoped no needs meaning');
});

test('CORE-12: a high score with a Proposed or ambiguous required item never says «all confirmed»', () => {
  const spec = { id: 's', title: 's', target: '', description: '', suggestedContext: [], optionalContext: [], deliverables: [],
    requiredContext: ['a', 'b', 'c', 'd', 'e'].map((k) => ({ key: k, label: k, description: k, nodeId: 'n' })) } as never;
  const all = ['a', 'b', 'c', 'd', 'e'].map((k) => obj({ id: k, title: k, content: k, slotKey: k, status: 'Confirmed' }));
  const full = calculateReadinessAndGaps(spec, all);
  assert.equal(full.status, 'ready'); assert.equal(full.fullyConfirmed, true); assert.equal(full.confirmedCount, 5);
  assert.match(full.summary, /هر \d+ چیز اصلی تأیید شده/);
  // one Proposed: 4.3 / 5 = 86% → still «ready», but not «all confirmed»
  const one = calculateReadinessAndGaps(spec, all.map((o) => (o.id === 'e' ? { ...o, status: 'Proposed' as const } : o)));
  assert.equal(one.status, 'ready'); assert.equal(one.fullyConfirmed, false); assert.equal(one.confirmedCount, 4);
  assert.doesNotMatch(one.summary, /هر \d+ چیز اصلی|تمام|آمادگی کامل/);
  // three Proposed: the weighted 2.9 is not «3 confirmed»
  const three = calculateReadinessAndGaps(spec, all.map((o) => (['c', 'd', 'e'].includes(o.id) ? { ...o, status: 'Proposed' as const } : o)));
  assert.equal(three.confirmedCount, 2);
  // a confirmed but ambiguous one (judged) is not settled either
  const amb = calculateReadinessAndGaps(spec, all, [], { e: { version: all[4].version, ambiguous: true } } as never);
  assert.equal(amb.fullyConfirmed, false);
});

test('readiness weights never invert: confirmed > confirmed but ambiguous > Proposed or assumption > Needs Review', () => {
  const spec = { id: 's', title: 's', target: '', description: '', suggestedContext: [], optionalContext: [], deliverables: [],
    requiredContext: [{ key: 'k', label: 'k', description: 'k', nodeId: 'n' }] } as never;
  const at = (o: Partial<ContextObject>, judged?: unknown) => calculateReadinessAndGaps(spec, [obj({ id: 'k', title: 'k', content: 'k', slotKey: 'k', status: 'Confirmed', ...o })], [], judged as never).score;
  const settled = at({});
  const ambiguous = at({}, { k: { version: 1, ambiguous: true } });
  const proposed = at({ status: 'Proposed' });
  const assumed = at({ assumption: true });
  const review = at({ status: 'Confirmed', reviewMark: true });
  assert.ok(settled > ambiguous && ambiguous > proposed && proposed > review, `${settled} > ${ambiguous} > ${proposed} > ${review}`);
  assert.equal(assumed, proposed, 'an assumption counts like a suggestion');
});

test('CORE-13: gaps follow their dependencies through any chain, stably; a cycle never loses an item', () => {
  const g = (key: string, dependsOn?: string[]) => ({ key, dependsOn });
  const keys = (l: Array<{ key: string }>) => l.map((x) => x.key).join(',');
  // C ← B ← A given in the worst order, with an unrelated D between them
  assert.equal(keys(gapOrder([g('C', ['B']), g('D'), g('B', ['A']), g('A')])), 'D,A,B,C');
  assert.equal(keys(gapOrder([g('x'), g('y')])), 'x,y', 'no dependencies: input order');
  const cyc = gapOrder([g('p', ['q']), g('q', ['p']), g('r')]);
  assert.equal(keys(cyc), 'r,p,q', 'the cycle comes after what can be ordered, in input order');
  assert.equal(keys(gapOrder([g('s', ['s', 'missing'])])), 's', 'self and unknown dependencies are ignored');
});

// 1405/09/12: «the same claim» is the same words in the same order (the sameStatement rule); role words, the title, «بعضی» and bounds count
test('a red line holds wherever it governs when its verb names the person; in the third person only under the same title', () => {
  const o = (id: string, title: string, content: string, type = 'Fact') => ({ id, workspaceId: 'w', nodeId: 'n', type, status: 'Confirmed', provenance: 'User Input', title, content, version: 1, createdAt: '', updatedAt: '' }) as ContextObject;
  assert.equal(detectContradictions([o('a', 'قهوه', 'قهوه نمی‌خورم', 'Constraint'), o('b', 'صبحانه', 'قهوه می‌خورم')]).length, 1, '«I never» meets any «I do» it governs');
  assert.equal(detectContradictions([o('a', 'مرز قیمت‌گذاری', 'تخفیف نداریم', 'Constraint'), o('b', 'کمپین', '۵۰٪ تخفیف داریم')]).length, 1, 'a red line\'s title is its name; its scope is its place and reach (§۷۵)');
  assert.equal(detectContradictions([o('a', 'سارا', 'قهوه نمی‌خورد', 'Constraint'), o('b', 'علی', 'قهوه می‌خورد')]).length, 0, 'the subject is in the title');
  assert.equal(detectContradictions([o('a', 'بچه‌ها', 'شیرینی نمی‌خورند', 'Constraint'), o('b', 'بچه‌ها', 'شیرینی می‌خورند')]).length, 1, 'the same subject');
  assert.equal(detectContradictions([o('a', 'تخفیف', 'تخفیف ۵۰٪ نمی‌دهیم', 'Constraint'), o('b', 'کمپین', 'تخفیف ۵۰٪ می‌دهیم')]).length, 1, 'a red line with an amount: that amount');
  assert.equal(detectContradictions([o('a', 'تخفیف', 'تخفیف ۵۰٪ نمی‌دهیم', 'Constraint'), o('b', 'کمپین', 'تخفیف ۱۰٪ می‌دهیم')]).length, 0, 'not another one');
  assert.equal(detectContradictions([o('a', 'قهوه', 'قهوه نمی‌خورم'), o('b', 'قهوه', 'قهوه می‌خورم')]).length, 0, 'two facts: never (B10 round 5)');
});

test('a first-person red line is scoped by structure, not by its title; zero percent is not a discount', () => {
  // «رمضان: قهوه نمی‌خورم» that reaches everywhere does govern breakfast: what the tree says is what is checked. Meant for Ramadan
  // only, it lives in a «رمضان» section with «همین بخش» (then breakfast elsewhere is outside it: effectiveContext / governs)
  const rule = obj({ id: 'rule', type: 'Constraint', title: 'رمضان', content: 'قهوه نمی‌خورم' });
  assert.equal(detectContradictions([rule, obj({ id: 'yes', title: 'صبحانه', content: 'قهوه می‌خورم' })]).length, 1);
  assert.equal(detectContradictions([rule, obj({ id: 'yes', title: 'رمضان', content: 'قهوه می‌خورم' })]).length, 1);
  const discount = obj({ id: 'no', type: 'Constraint', title: 'تخفیف', content: 'تخفیف نداریم' });
  assert.equal(detectContradictions([discount, obj({ id: 'zero', title: 'کمپین', content: '۰٪ تخفیف داریم' })]).length, 0);
  assert.equal(detectContradictions([discount, obj({ id: 'some', title: 'کمپین', content: '۱۰٪ تخفیف داریم' })]).length, 1);
});

test('«بعضی/گاهی» and a bound on the amount are never a point claim', () => {
  const o = (id: string, title: string, content: string) => ({ id, workspaceId: 'w', nodeId: 'n', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title, content, version: 1, createdAt: '', updatedAt: '' }) as ContextObject;
  for (const [a, b] of [['بعضی مشتری‌ها تخفیف می‌گیرند', 'بعضی مشتری‌ها تخفیف نمی‌گیرند'], ['گاهی قهوه می‌خورم', 'گاهی قهوه نمی‌خورم'], ['بعضی کلاس‌ها ۲ ساعت است', 'بعضی کلاس‌ها ۳ ساعت است'], ['حداقل ۲۰ نفر', 'حداقل ۳۰ نفر'], ['بیش از ۵۰ نفر می‌آیند', 'بیش از ۸۰ نفر می‌آیند'], ['تا ۲ روز', 'تا ۴ روز'], ['حدود ۲۰ میلیون تومان', 'حدود ۳۰ میلیون تومان'], ['۵۰۰ هزار تومان به بالا رایگان', '۱ میلیون تومان به بالا رایگان']]) {
    assert.equal(detectContradictions([o('a', 'x', a), o('b', 'x', b)]).length, 0, `${a} | ${b}`);
  }
});

test('«است / نیست»: a red line\'s copula denied, said in the same place with every other word the same', () => {
  const o = (id: string, title: string, content: string, type = 'Fact') => ({ id, workspaceId: 'w', nodeId: 'n', type, status: 'Confirmed', provenance: 'User Input', title, content, version: 1, createdAt: '', updatedAt: '' }) as ContextObject;
  for (const [a, b] of [['ارسال رایگان نیست', 'ارسال رایگان است'], ['ارسال رایگان نیست', 'ارسال رایگان هست'], ['پرداخت قسطی ممکن نمی‌باشد.', 'پرداخت قسطی ممکن است.']]) {
    assert.equal(detectContradictions([o('a', 'x', a, 'Constraint'), o('b', 'x', b)]).length, 1, `${a} | ${b}`);
    assert.equal(detectContradictions([o('a', 'x', a), o('b', 'x', b)]).length, 0, `two facts: ${a} | ${b}`);
  }
  for (const [a, b] of [['ارسال رایگان برای شیراز نیست', 'ارسال رایگان برای تهران است'], ['ارسال رایگان همیشه نیست', 'ارسال رایگان است'], ['گران نیست', 'گران است ولی بد نیست'], ['ارسال رایگان نیست مگر بالای ۵۰۰ هزار تومان', 'ارسال رایگان است'], ['ارسال رایگان نیست', 'ارسال رایگان است و ما تخفیف می‌دهیم']]) {
    assert.equal(detectContradictions([o('a', 'x', a, 'Constraint'), o('b', 'x', b)]).length, 0, `${a} | ${b}`);
  }
});

test('a gap only asks its own question (§۱۱۲); a «قدیمی» one is not told a reason it may not have (§۹۳)', () => {
  const spec = WORKSTREAM_SPECS[0]; const item = spec.requiredContext[0];
  const gapOf = (objs: ContextObject[]) => calculateReadinessAndGaps(spec, objs).gaps.find((g) => g.key === item.key)!;
  // what she has under another name is hers to point at («دارمش»): the gap claims nothing about it, so it can never be false
  assert.equal(gapOf([]).question, item.description);
  assert.equal(gapLine(gapOf([])), `${item.label}: ${item.description}`);
  assert.equal(gapLine({ label: 'تاریخ لانچ', question: '', status: 'missing' }), 'تاریخ لانچ', 'a workflow of hers without a question: the name alone');
  const elsewhere = { id: 'e', workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: item.label, content: 'متن', nodeId: item.nodeId, slotKey: 'another_gap', version: 1, createdAt: '', updatedAt: '' } as ContextObject;
  assert.equal(gapOf([elsewhere]).question, item.description, 'an item with this very name, bound to another gap: still only the question');
  const past = { id: 'p', workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'متن من', content: 'متن', nodeId: item.nodeId, slotKey: item.key, validUntil: '2020-01-01', version: 1, createdAt: '', updatedAt: '' } as ContextObject;
  assert.match(gapOf([past]).question!, /اعتبار «متن من» .*گذشته/, 'one that is linked but past its date is not called unlinked');
  const marked = { id: 'x', workspaceId: 'w', type: 'Fact', status: 'Confirmed', reviewMark: true, provenance: 'User Input', title: item.label, content: 'متن', nodeId: item.nodeId, slotKey: item.key, version: 1, createdAt: '', updatedAt: '' } as ContextObject;
  assert.doesNotMatch(gapOf([marked]).question!, /عوض شده/);
});
