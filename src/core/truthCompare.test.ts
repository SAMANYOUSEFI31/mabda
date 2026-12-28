import test from 'node:test';
import assert from 'node:assert/strict';
import { compareOpening, outReasons, reasonFor, affectedOutputs, approvalMoments, compareTruth, groupBySection, mostImportant, successionOf, summarySentence, toMarkdown, truthAt, truthIfApproved } from './truthCompare.ts';
import type { ContextChange, ContextObject, TreeNode } from '../types';
import { timed } from './timing.testkit';

const nodes = [{ id: 'price', label: 'قیمت' }, { id: 'ship', label: 'ارسال' }, { id: 'sub', label: 'زیرارسال', parentId: 'ship' }] as unknown as TreeNode[];
const T = (d: string) => `2026-03-${d}T10:00:00.000Z`;
const ob = (id: string, p: Partial<ContextObject> = {}) => ({ id, nodeId: 'price', status: 'Confirmed', type: 'Decision', title: id, content: `متن ${id}`, version: 1, createdAt: T('01'), updatedAt: T('01'), ...p }) as unknown as ContextObject;
let n = 0;
const ch = (objectId: string, kind: ContextChange['kind'], at: string, p: Partial<ContextChange> = {}) => ({ id: `c${++n}`, workspaceId: 'w', objectId, fromVersion: 1, toVersion: 1, kind, actor: 'user', at, ...p }) as unknown as ContextChange;

test('حقیقت در گذشته: ویرایش‌های بعدی برگردانده می‌شوند و فقط تأییدشده می‌ماند', () => {
  const objects = [ob('a', { content: 'قیمت ۶ میلیون', version: 2, updatedAt: T('10') }), ob('b', { status: 'Archived' }), ob('late', { createdAt: T('12') })];
  const changes = [
    ch('a', 'created', T('01'), { toVersion: 1, after: { title: 'a', status: 'Confirmed', nodeId: 'price' } }),
    ch('a', 'edited', T('10'), { fromVersion: 1, toVersion: 2, before: { content: 'قیمت ۴ میلیون' }, after: { content: 'قیمت ۶ میلیون' } }),
    ch('b', 'created', T('01'), { after: { status: 'Confirmed' } }), ch('b', 'archived', T('08'), { before: { status: 'Confirmed' }, after: { status: 'Archived' } }),
    ch('late', 'created', T('12'), { after: { status: 'Confirmed' } }),
  ];
  const before = truthAt({ objects, changes }, T('05'));
  assert.equal(before.get('a')!.content, 'قیمت ۴ میلیون');
  assert.equal(before.get('a')!.version, 1);
  assert.ok(before.has('b'), 'b was still in force on the 5th');
  assert.ok(!before.has('late'), 'not yet created');
  const now = truthAt({ objects, changes }, T('20'));
  assert.deepEqual([...now.keys()].sort(), ['a', 'late']);
});

test('قدیمی و پیشنهادی و نمونه حقیقت نیستند', () => {
  const objects = [ob('exp', { validUntil: '2026-03-05' }), ob('prop', { status: 'Proposed' }), ob('s', { sample: true } as never)];
  assert.equal(truthAt({ objects, changes: [] }, T('10')).size, 0);
  assert.ok(truthAt({ objects, changes: [] }, T('03')).has('exp'));
});

test('مقایسه: افزوده، حذف، تغییر با diff، جابه‌جایی، دامنه — و فاصله/رقم/ی عربی تغییر نیست', () => {
  const A = truthAt({ objects: [ob('keep'), ob('gone'), ob('edit', { content: 'ارسال ۳ روزه' }), ob('mv'), ob('rc', { type: 'Fact' })], changes: [] }, T('02'));
  const B = truthAt({ objects: [ob('keep', { content: 'متن  keep' }), ob('new'), ob('edit', { content: 'ارسال ۵ روزه' }), ob('mv', { nodeId: 'ship' }), ob('rc', { type: 'Fact', reach: 'global' })], changes: [] }, T('02'));
  const c = compareTruth(A, B, { nodes });
  assert.deepEqual(c.counts, { added: 1, removed: 1, archived: 0, expired: 0, changed: 1, moved: 1, reach: 1, total: 5 });
  assert.ok(c.deltas.find((d) => d.id === 'edit')!.diff!.some((s) => s.kind === 'add' && s.text.includes('۵')));
  assert.equal(c.deltas.find((d) => d.id === 'keep'), undefined, 'only spacing differs');
  assert.equal(summarySentence(c, String), '1 افزوده، 1 تغییر، 1 بیرون رفته، 1 جابه‌جا، 1 تغییر در جای اثر');
  assert.equal(summarySentence({ deltas: [], counts: { added: 0, removed: 0, archived: 0, expired: 0, changed: 0, moved: 0, reach: 0, total: 0 } }), 'چیزی عوض نشده است.');
});

test('بازنویسی تأییدشده (جایگزینی) یک مورد تغییرکرده است، نه یک حذف و یک افزوده', () => {
  const objects = [ob('old', { status: 'Superseded', supersededById: 'mid' } as never), ob('mid', { status: 'Superseded', supersededById: 'new', content: 'میانی' } as never), ob('new', { content: 'نسخهٔ تازه', createdAt: T('08') })];
  const changes = [ch('old', 'created', T('01'), { after: { status: 'Confirmed' } }), ch('old', 'superseded', T('05'), { before: { status: 'Confirmed' }, after: { status: 'Superseded' } }), ch('mid', 'created', T('05'), { after: { status: 'Confirmed' } }), ch('mid', 'superseded', T('08'), { before: { status: 'Confirmed' }, after: { status: 'Superseded' } }), ch('new', 'created', T('08'), { after: { status: 'Confirmed' } })];
  const A = truthAt({ objects, changes }, T('02')), B = truthAt({ objects, changes }, T('10'));
  const plain = compareTruth(A, B);
  assert.deepEqual([plain.counts.added, plain.counts.removed, plain.counts.changed], [1, 1, 0]);
  const c = compareTruth(A, B, { succession: successionOf(objects) });
  assert.deepEqual([c.counts.added, c.counts.removed, c.counts.changed], [0, 0, 1]);
  assert.equal(c.deltas[0].id, 'new');
  assert.ok(c.deltas[0].diff!.some((s) => s.kind !== 'same'));
});

test('دامنه: فقط یک بخش و زیربخش‌هایش', () => {
  const A = truthAt({ objects: [ob('p1'), ob('s1', { nodeId: 'ship' }), ob('s2', { nodeId: 'sub' })], changes: [] }, T('02'));
  const B = truthAt({ objects: [ob('p1', { content: 'x' }), ob('s1', { nodeId: 'ship', content: 'y' }), ob('s2', { nodeId: 'sub', content: 'z' })], changes: [] }, T('02'));
  assert.deepEqual(compareTruth(A, B, { nodes, scopeNodeId: 'ship' }).deltas.map((d) => d.id).sort(), ['s1', 's2']);
});

test('اگر تأیید کنم: پیشنهاد و پیش‌نویس؛ انتخاب‌شده‌ها (قدیمی خودش حقیقت است)', () => {
  const objects = [ob('c'), ob('p', { status: 'Proposed' }), ob('r', { status: 'Confirmed', reviewMark: true }), ob('d', { draft: { title: 'd', content: 'نسخهٔ تازه', at: T('09') } }), ob('arch', { status: 'Archived' })];
  const now = truthAt({ objects, changes: [] }, T('10'));
  const all = compareTruth(now, truthIfApproved({ objects }, { now: T('10') }), { nodes });
  assert.deepEqual(all.deltas.map((d) => d.id).sort(), ['d', 'p']);
  assert.ok(now.has('r'), 'a truth that needs a look is still truth');
  const only = compareTruth(now, truthIfApproved({ objects }, { now: T('10'), only: new Set(['p']) }), { nodes });
  assert.deepEqual(only.deltas.map((d) => d.id), ['p']);
});

test('مهم‌ترین، گروه‌بندی بخش، خروجی‌های اثرپذیر، Markdown، لحظه‌های تأیید', () => {
  const A = truthAt({ objects: [ob('c', { type: 'Constraint', nodeId: 'ship', content: 'الف' }), ob('f', { type: 'Fact', content: 'ب' })], changes: [] }, T('02'));
  const B = truthAt({ objects: [ob('c', { type: 'Constraint', nodeId: 'ship', content: 'ج' }), ob('f', { type: 'Fact', content: 'د' })], changes: [] }, T('02'));
  const c = compareTruth(A, B, { nodes });
  assert.equal(mostImportant(c)!.id, 'c');
  assert.deepEqual(groupBySection(c, nodes).map((g) => g.label), ['قیمت', 'ارسال']);
  const out = affectedOutputs(c, [{ id: 'd1', title: 'پیشنهاد', createdAt: T('03'), usedContext: [{ id: 'f', version: 1 }] }, { id: 'd2', title: 'بی‌ربط', createdAt: T('03'), usedContext: [{ id: 'zzz', version: 1 }] }] as never);
  assert.deepEqual(out.map((o) => o.id), ['d1']);
  assert.ok(toMarkdown(c, nodes, 'مقایسه', String, out).includes('## ارسال'));
  const ap = approvalMoments([ch('a', 'proposal_accepted', T('05')), ch('b', 'status_changed', T('05'), { after: { status: 'Confirmed' } }), ch('x', 'edited', T('07'))]);
  assert.deepEqual(ap, [T('05')]);
  const withEdit = approvalMoments([...[ch('a', 'edited', T('09'), { fromVersion: 1, toVersion: 2 }), ch('z', 'edited', T('11'), { fromVersion: 1, toVersion: 2 })]], 8, [ob('a'), ob('z', { status: 'Proposed' })]);
  assert.deepEqual(withEdit, [T('09')], 'an edit of confirmed knowledge counts; a draft does not');
  // «تأیید همه»: three approvals 20 seconds apart are one moment, named by the FIRST, so «آخرین تأیید» compares the whole burst
  const burst = approvalMoments([ch('p', 'proposal_accepted', '2026-11-05T10:00:00.000Z'), ch('q', 'proposal_accepted', '2026-11-05T10:00:20.000Z'), ch('r', 'proposal_accepted', '2026-11-05T10:00:40.000Z'), ch('s', 'proposal_accepted', '2026-11-04T09:00:00.000Z')]);
  assert.deepEqual(burst, ['2026-11-05T10:00:00.000Z', '2026-11-04T09:00:00.000Z']);
});

test('کارایی: ۵۰۰۰ مورد و ۲۰۰۰۰ تغییر زیر یک ثانیه', () => {
  const objects: ContextObject[] = [], changes: ContextChange[] = [];
  for (let i = 0; i < 5000; i++) {
    objects.push(ob(`o${i}`, { content: `v4 ${i}`, version: 4 }));
    for (let v = 1; v <= 4; v++) changes.push(ch(`o${i}`, v === 1 ? 'created' : 'edited', `2026-03-${String(v + 1).padStart(2, '0')}T10:00:00.000Z`, { fromVersion: v - 1, toVersion: v, before: v > 1 ? { content: `v${v - 1} ${i}` } : undefined, after: { content: `v${v} ${i}`, status: 'Confirmed' } }));
  }
  const { ms, value: c } = timed(() => compareTruth(truthAt({ objects, changes }, '2026-03-03T12:00:00.000Z'), truthAt({ objects, changes }, '2026-03-20T00:00:00.000Z')), 1000);
  assert.equal(c.counts.changed, 5000);
  assert.ok(ms < 1000, `took ${ms}ms`);
});

test('دلیل تغییر: آخرین دلیل نوشته‌شده داخل بازه، از هر شناسهٔ زنجیره', () => {
  const cs = [ch('old', 'superseded', T('05'), { reason: 'قیمت عوض شد' }), ch('old', 'edited', T('03'), { reason: 'قدیمی‌تر' }), ch('x', 'edited', T('06'), { reason: 'بیرون از بازه' })];
  assert.equal(reasonFor(['new', 'old'], cs, T('02'), T('10')), 'قیمت عوض شد');
  assert.equal(reasonFor(['old'], cs, T('06'), T('10')), undefined);
});

test('حقیقتی که «قدیمی» شد «حذف شد» نیست؛ «هنوز درست است» هم «افزوده» نیست', () => {
  const was = ob('t');
  const flagged = ob('t', { status: 'Confirmed', reviewMark: true });
  const toStale = [ch('t', 'status_changed', T('05'), { before: { status: 'Confirmed' }, after: { status: 'Needs Review' } })];
  const c = compareTruth(truthAt({ objects: [flagged], changes: toStale }, T('02')), truthAt({ objects: [flagged], changes: toStale }, T('10')), { nodes });
  assert.equal(c.counts.total, 0);
  const back = [...toStale, ch('t', 'status_changed', T('08'), { before: { status: 'Needs Review' }, after: { status: 'Confirmed' } })];
  assert.equal(compareTruth(truthAt({ objects: [was], changes: back }, T('06')), truthAt({ objects: [was], changes: back }, T('10')), { nodes }).counts.total, 0);
});

test('§۷۴: what left the truth says why, by the record: archived or «اعتبارش گذشت»; «حذف» is never claimed', () => {
  const objects = [ob('arc', { status: 'Archived' }), ob('exp', { validUntil: '2026-03-05' }), ob('stay')];
  const changes = [ch('arc', 'created', T('01'), { after: { status: 'Confirmed' } }), ch('arc', 'archived', T('04'), { before: { status: 'Confirmed' }, after: { status: 'Archived' } })];
  const input = { objects, changes };
  const A = truthAt(input, T('02')), B = truthAt(input, T('10'));
  const c = compareTruth(A, B, { out: outReasons(input, T('10')) });
  assert.deepEqual(Object.fromEntries(c.deltas.map((d) => [d.id, d.kinds])), { arc: ['archived'], exp: ['expired'] });
  assert.deepEqual([c.counts.archived, c.counts.expired, c.counts.removed], [1, 1, 0]);
  assert.equal(summarySentence(c, String), '1 بایگانی، 1 اعتبار گذشته');
  assert.equal(mostImportant(c)!.kinds[0] === 'archived' || mostImportant(c)!.kinds[0] === 'expired', true, 'an item that left the truth outranks nothing-changed');
  const outs = affectedOutputs(c, [{ id: 'o', title: 'خروجی', usedContext: [{ id: 'exp', version: 1 }], createdAt: T('03') }] as never, T('10'));
  assert.deepEqual(outs.map((o) => o.because), [['exp']], 'an output built on a truth that expired needs a look too');
});

test('§۱۲۷ «مقایسهٔ مبنا» in Home: only when there is a «then» before the range it opens on', () => {
  const now = new Date(T('20')); // 29 Esfand: this week and this month both hold the 19th
  const born = (id: string, day: string) => ch(id, 'created', T(day), { after: { title: id, status: 'Confirmed', nodeId: 'price' } });
  const fresh = [ob('a', { createdAt: T('19') }), ob('b', { createdAt: T('20') })];
  assert.deepEqual(compareOpening([born('a', '19'), born('b', '20')], fresh, now), { mode: 'week', hasBefore: false }, 'everything is new: nothing to compare with');
  const older = [ob('old'), ob('b', { createdAt: T('19') })];
  assert.deepEqual(compareOpening([born('b', '19')], older, now), { mode: 'week', hasBefore: true });
  assert.equal(compareOpening([], [], now).hasBefore, false);
});
