import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXCERPT_CHARS, byTextAge, outputExcerpt, textFits, restoreEarlierText, textMadeAt, withEarlierText } from './outputText';
import { answerStale, askedOutputs, computeStaleAssets } from './impactEngine';
import type { ContextChange, ContextObject, ContextRelationship, GeneratedDeliverable } from '../types';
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

test('a new text keeps the one it replaced, a new name or basis keeps what was there, and a client cannot write it', () => {
  const first = out();
  const second = withEarlierText(out({ content: 'متن دوم', usedContext: [{ id: 'a', version: 2 }], rebuildCount: 1 }), first);
  assert.equal(second.previous?.content, 'متن اول');
  assert.deepEqual(second.previous?.usedContext, [{ id: 'a', version: 1 }]);
  assert.equal(withEarlierText({ ...second, title: 'نام تازه' }, second).previous?.content, 'متن اول');
  const stale = { ...second, title: 'از کپی قدیمی' }; delete stale.previous;
  assert.equal(withEarlierText(stale, second).previous?.content, 'متن اول', 'an open copy from before this never drops it');
  assert.equal(withEarlierText({ ...first, previous: { content: 'جعلی', usedContext: [], createdAt: '' } }, undefined).previous, undefined);
});

test('bringing the earlier text back brings its own basis, keeps the name, and is its own undo', () => {
  const first = out();
  const second = withEarlierText(out({ title: 'نام من', content: 'متن دوم', usedContext: [{ id: 'a', version: 2 }], rebuildCount: 1, source: { kind: 'paste', at: '2026-03-01T00:00:00.000Z' } }), first);
  const back = withEarlierText(restoreEarlierText(second), second);
  assert.deepEqual([back.title, back.content, back.usedContext[0].version, textMadeAt(back)], ['نام من', 'متن اول', 1, '2026-01-01T00:00:00.000Z']);
  const again = withEarlierText(restoreEarlierText(back), back);
  assert.deepEqual([again.content, again.usedContext[0].version], ['متن دوم', 2]);
});

test('an answer brought back after a dependency changed has read that change: it is not «به‌روز نیست» for it', () => {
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
  assert.deepEqual(computeStaleAssets([kept], [obj('a', 2), obj('b', 1)]), [], 'the change she saw is settled');
  assert.deepEqual(computeStaleAssets([kept], [obj('a', 2), obj('b', 2)])[0].reasons.map((r) => r.objectId), ['b'], 'another item changed: only that one is said');
  assert.deepEqual(computeStaleAssets([kept], [obj('a', 3), obj('b', 1)])[0].reasons.map((r) => r.currentVersion), [3], 'the same item changed again');
  assert.equal(answerStale(kept, s.reasons).stillRight?.length, 1, 'answering twice is one answer');

  // an answered version must not hide a later change under the same item
  const rels = [{ id: 'r', sourceId: 'a', targetId: 'c', type: 'depends_on' }] as ContextRelationship[];
  const later = [{ id: 'x', objectId: 'c', kind: 'edited', at: '2026-02-01T00:00:00.000Z', after: { content: 'new' } }] as unknown as ContextChange[];
  assert.deepEqual(computeStaleAssets([kept], [obj('a', 2), obj('b', 1), obj('c', 2)], { relationships: rels, changes: later })[0].reasons.map((r) => r.kind), ['dependency_changed']);

  assert.deepEqual(withEarlierText({ ...kept, title: 'نام تازه' }, kept).stillRight, kept.stillRight, 'a new name keeps the answer');
  assert.equal(withEarlierText({ ...kept, content: 'متن دیگر' }, kept).stillRight, undefined, 'another text was never judged');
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
