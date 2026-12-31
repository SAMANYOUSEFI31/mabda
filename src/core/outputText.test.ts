import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXCERPT_CHARS, byTextAge, outputExcerpt, textFits, textOf, textMadeAt, forStoring, withEdit, withVersion } from './outputText';
import { answerStale, askedOutputs, computeStaleAssets } from './impactEngine';
import type { ContextChange, ContextObject, ContextRelationship, GeneratedDeliverable, TextVersion } from '../types';
import { staleTogether } from './impactEngine';

const out = (over: Partial<GeneratedDeliverable> = {}): GeneratedDeliverable => ({
  id: 'd', workspaceId: 'w', workstreamId: 'external', deliverableId: 'd', title: 'صفحهٔ ثبت‌نام', content: 'متن اول', executionMode: 'auto',
  usedContext: [{ id: 'a', version: 1 }], rebuildCount: 0, createdAt: '2026-01-01T00:00:00.000Z', source: { kind: 'paste', at: '2026-01-01T00:00:00.000Z' }, ...over,
});

test('an output is as old as the text in it: a brought-back answer moves its day and its place in the list', () => {
  assert.equal(textMadeAt(out()), '2026-01-01T00:00:00.000Z');
  const answered = out({ id: 'old', rebuildCount: 1, source: { kind: 'paste', at: '2026-03-01T00:00:00.000Z' } });
  assert.equal(textMadeAt(answered), '2026-03-01T00:00:00.000Z');
  assert.deepEqual(byTextAge([out({ id: 'mid', createdAt: '2026-02-01T00:00:00.000Z' }), answered]).map((d) => d.id), ['old', 'mid']);
});

test('the opening words: no Markdown sign, no line that repeats the title, one run', () => {
  assert.equal(outputExcerpt('متن منو', '# متن منو\n\n**قهوه** تازه\n- ارسال رایگان'), 'قهوه تازه؛ ارسال رایگان');
  assert.equal(outputExcerpt('متن منو', 'متن منو'), 'متن منو', 'the only line stays');
  assert.equal(outputExcerpt('x', ''), '');
});

test('the one earlier text from before §۱۱۷ stays on the record until it is the text again, and a client cannot write it', () => {
  const old = out({ content: 'متن دوم', previous: { content: 'متن اول', usedContext: [], createdAt: 't' } });
  assert.equal(forStoring({ ...old, title: 'نام تازه' }, old).previous?.content, 'متن اول');
  assert.equal(forStoring(out({ content: 'متن سوم' }), old).previous?.content, 'متن اول', 'a copy without it never drops it');
  assert.equal(forStoring(out({ content: 'متن اول' }), old).previous, undefined, 'it is the text of today');
  assert.equal(forStoring({ ...out(), previous: { content: 'جعلی', usedContext: [], createdAt: '' } }, undefined).previous, undefined);
});

test('an earlier text comes back with its own basis and day, and the output keeps its name', () => {
  const first = out();
  const second = out({ title: 'نام من', content: 'متن دوم', usedContext: [{ id: 'a', version: 2 }], rebuildCount: 1, source: { kind: 'paste', at: '2026-03-01T00:00:00.000Z' } });
  const { content, ...output } = textOf(first);
  const back = withVersion(second, { content, output });
  assert.deepEqual([back.title, back.content, back.usedContext[0].version, textMadeAt(back)], ['نام من', 'متن اول', 1, '2026-01-01T00:00:00.000Z']);
});

test('an answer brought back after a dependency changed has read that change: it is not «قدیمی» for it', () => {
  const o = (id: string, version: number): ContextObject => ({ id, workspaceId: 'w', nodeId: 'n', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: id, content: id, version, createdAt: '2025-12-01T00:00:00.000Z', updatedAt: '2025-12-01T00:00:00.000Z' } as ContextObject);
  const objects = [o('a', 1), o('b', 2)];
  const relationships = [{ id: 'r', workspaceId: 'w', sourceId: 'a', targetId: 'b', type: 'depends_on', createdAt: '2025-12-02T00:00:00.000Z' } as unknown as ContextRelationship];
  const changes = [{ id: 'c', workspaceId: 'w', objectId: 'b', fromVersion: 1, toVersion: 2, kind: 'edited', before: { content: 'x', title: 'b' }, after: { content: 'b', title: 'b' }, at: '2026-02-01T00:00:00.000Z', actor: 'user' } as unknown as ContextChange];
  const stale = (d: GeneratedDeliverable) => computeStaleAssets([d], objects, { relationships, changes }).length;
  assert.equal(stale(out()), 1, 'built before the change');
  assert.equal(stale(out({ rebuildCount: 1, source: { kind: 'paste', at: '2026-03-01T00:00:00.000Z' } })), 0, 'its text was made after it');
});

test('outputs behind for exactly the same reasons are said together, in the order they came; a different set stands on its own', () => {
  const r = (objectId: string, message: string) => ({ kind: 'version_changed' as const, objectId, title: 't', usedVersion: 1, message });
  const st = (deliverableId: string, ...reasons: ReturnType<typeof r>[]) => ({ deliverableId, reasons, signature: '' });
  const g = staleTogether(['a', 'b', 'c', 'd', 'e'].map((id) => ({ id })), [
    st('a', r('x', 'قیمت عوض شد')), st('b', r('x', 'قیمت عوض شد'), r('y', 'زمان عوض شد')), st('c', r('x', 'قیمت عوض شد')),
    st('d', r('y', 'زمان عوض شد'), r('x', 'قیمت عوض شد')), st('e', r('z', 'قیمت عوض شد'))]);
  assert.deepEqual(g.map((x) => x.outputs.map((o) => o.id)), [['a', 'c'], ['b', 'd'], ['e']]); // «z» only has the same name
});

test('«هنوز درست است» on an output answers exactly the changes she saw; a newer one asks again, and a new text starts with none (§۱۰۹)', () => {
  const obj = (id: string, version: number, over: Partial<ContextObject> = {}) => ({ id, workspaceId: 'w', nodeId: 'n', type: 'Fact', title: id, content: id, status: 'Confirmed', provenance: 'User Input', version, createdAt: '2025-12-01', updatedAt: '2025-12-01', ...over }) as ContextObject;
  const d = out({ usedContext: [{ id: 'a', version: 1 }, { id: 'b', version: 1 }] });
  const [s] = computeStaleAssets([d], [obj('a', 2), obj('b', 1)]);
  const kept = answerStale(d, s.reasons);
  assert.equal(kept.content, d.content);
  assert.deepEqual(kept.usedContext, d.usedContext);
  assert.deepEqual(computeStaleAssets([kept], [obj('a', 2), obj('b', 1)]), [], 'the change she saw is settled');
  assert.deepEqual(computeStaleAssets([kept], [obj('a', 2), obj('b', 2)])[0].reasons.map((r) => r.objectId), ['b'], 'another item changed: only that one is said');
  assert.deepEqual(computeStaleAssets([kept], [obj('a', 3), obj('b', 1)])[0].reasons.map((r) => r.currentVersion), [3], 'the same item changed again');
  assert.equal(answerStale(kept, s.reasons).stillRight?.length, 1, 'answering twice is one answer');

  // an answered version must not hide a later change under the same item
  const rels = [{ id: 'r', sourceId: 'a', targetId: 'c', type: 'depends_on' }] as ContextRelationship[];
  const later = [{ id: 'x', objectId: 'c', kind: 'edited', at: '2026-02-01T00:00:00.000Z', after: { content: 'new' } }] as unknown as ContextChange[];
  assert.deepEqual(computeStaleAssets([kept], [obj('a', 2), obj('b', 1), obj('c', 2)], { relationships: rels, changes: later })[0].reasons.map((r) => r.kind), ['dependency_changed']);

  assert.deepEqual(forStoring({ ...kept, title: 'نام تازه' }, kept).stillRight, kept.stillRight, 'a new name keeps the answer');
  assert.equal(forStoring({ ...kept, content: 'متن دیگر' }, kept).stillRight, undefined, 'another text was never judged');
});

test('an output that only waits for an item she is already asked about is not a second question (§۱۰۹)', () => {
  const reason = (objectId: string, kind: 'dependency_changed' | 'version_changed') => ({ objectId, kind, title: objectId, usedVersion: 1, message: '' });
  const stale = [{ deliverableId: 'waits', signature: '', reasons: [reason('a', 'dependency_changed')] }, { deliverableId: 'both', signature: '', reasons: [reason('a', 'dependency_changed'), reason('b', 'version_changed')] }];
  assert.deepEqual(askedOutputs(stale, new Set(['a'])).map((s) => s.deliverableId), ['both']);
  assert.deepEqual(askedOutputs(stale, new Set()).map((s) => s.deliverableId), ['waits', 'both'], 'nobody asks about the item: the output is asked itself');
});

test('a short text is shown whole, so its row has nothing to open; a long or many-lined one is opened (§۱۰۷)', () => {
  assert.equal(textFits('قهوهٔ تازه، هر ماه درِ خانه.'), true);
  assert.equal(textFits('**پست:** یک\n**استوری:** دو'), true);
  assert.equal(textFits('الف'.repeat(EXCERPT_CHARS)), false);
  assert.equal(textFits('- یک\n- دو\n- سه\n- چهار\n- پنج'), false, 'five lines are a list to open');
});

test('her own correction keeps what the text was made from and its day: only her answer makes it current, and an answer she gave before stays (§۱۱۹)', () => {
  const obj = (id: string, version: number) => ({ id, workspaceId: 'w', nodeId: 'n', type: 'Fact', title: id, content: id, status: 'Confirmed', provenance: 'User Input', version, createdAt: '2025-12-01', updatedAt: '2025-12-01' }) as ContextObject;
  const now = [obj('a', 2), obj('b', 2)];
  const d = out({ usedContext: [{ id: 'a', version: 1 }, { id: 'b', version: 1 }], checks: [], blocks: [] });
  const [a, b] = computeStaleAssets([d], now)[0].reasons;
  const seen = answerStale(d, [a]);
  const fixed = forStoring(withEdit(seen, { title: '  ', content: 'متن اول، درست‌شده' }, '2026-05-01T00:00:00.000Z'), seen);
  assert.deepEqual([fixed.title, textMadeAt(fixed), fixed.editedAt, fixed.checks, fixed.blocks], [d.title, textMadeAt(d), '2026-05-01T00:00:00.000Z', undefined, undefined]);
  assert.deepEqual(computeStaleAssets([fixed], now)[0].reasons.map((r) => r.objectId), ['b'], 'saving is no answer; the one she gave before is not asked again');
  assert.deepEqual(computeStaleAssets([forStoring(answerStale(withEdit(seen, { title: 'x', content: 'دیگر' }), [b]), seen)], now), []);

  const renamed = withEdit(fixed, { title: 'نام تازه', content: fixed.content }, '2026-06-01T00:00:00.000Z');
  assert.equal(renamed.editedAt, fixed.editedAt, 'a new name is not a new text');
  const undone = forStoring(withVersion(fixed, { content: seen.content, output: textOf(seen) }), fixed);
  assert.equal(undone.editedAt, undefined, 'the text she had before was not the corrected one');
  const answer = forStoring({ ...fixed, content: 'جواب تازه' }, fixed);
  assert.deepEqual([answer.editedAt, answer.stillRight], [undefined, undefined], 'a text from elsewhere is not her correction, and was never judged');
});

test('an answer she gave belongs to one text on one basis: the same words from another request start with none (§۱۳۴)', () => {
  const answered = [{ ids: ['a'], state: 'version:2' }];
  const v1 = out({ sourcePackId: 'rq_1', source: { kind: 'paste', at: '2026-01-01T00:00:00.000Z' }, usedContext: [{ id: 'a', version: 1 }], stillRight: answered });
  const between = out({ ...v1, content: 'متن دوم', sourcePackId: 'rq_2', stillRight: undefined });
  const versions = [{ content: v1.content, at: 'x', output: (({ content: _c, ...o }) => o)(textOf(v1)) }] as unknown as TextVersion[];
  const newAnswer = { ...between, content: v1.content, sourcePackId: 'rq_3', source: { kind: 'paste' as const, at: '2026-03-01T00:00:00.000Z' }, usedContext: [{ id: 'b', version: 1 }], rebuildCount: 2 };
  assert.equal(forStoring(newAnswer, between, versions).stillRight, undefined, 'the earlier text had the same words, not the same basis');
  assert.deepEqual(forStoring(withVersion(between, versions[0]), between, versions).stillRight, answered, 'the earlier text itself, brought back');
  // the same words as today's text, from a new request
  assert.equal(forStoring({ ...v1, sourcePackId: 'rq_4', source: { kind: 'paste', at: '2026-04-01T00:00:00.000Z' }, rebuildCount: 1 }, v1).stillRight, undefined);
  // a new name, and an item she links by hand, are the same text
  assert.deepEqual(forStoring({ ...v1, title: 'x', usedContext: [...v1.usedContext, { id: 'c', version: 1 }] }, v1).stillRight, answered);
});
