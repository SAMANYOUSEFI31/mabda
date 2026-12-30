import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerStale, computeStaleAssets } from './impactEngine';
import { withEdit } from './outputText';
import { staleTexts } from './staleTexts';
import type { ContextChange, ContextObject, ContextRelationship, GeneratedDeliverable } from '../types';

const obj = (id: string, version: number, content: string, over: Partial<ContextObject> = {}) => ({ id, workspaceId: 'w', nodeId: 'n', type: 'Decision', title: id, content, status: 'Confirmed', provenance: 'User Input', version, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...over }) as ContextObject;
const edit = (objectId: string, v: number, at: string, before: string, after: string) => ({ id: `${objectId}${v}`, objectId, kind: 'edited', at, fromVersion: v - 1, toVersion: v, before: { content: before }, after: { content: after } }) as unknown as ContextChange;
const out: GeneratedDeliverable = { id: 'd', workspaceId: 'w', workstreamId: 'external', deliverableId: 'd', title: 'کمپین', content: 'متن', executionMode: 'auto', usedContext: [{ id: 'کانال', version: 1 }], rebuildCount: 0, createdAt: '2026-02-01T00:00:00.000Z' };
const relationships = [{ id: 'r', sourceId: 'کانال', targetId: 'مخاطب', type: 'depends_on' }] as ContextRelationship[];
const reasonsOf = (d: GeneratedDeliverable, objects: ContextObject[], changes: ContextChange[]) => computeStaleAssets([d], objects, { relationships, changes })[0]?.reasons ?? [];

test('an effect-only change does not invent a comparison of two texts', () => {
  const why = { kind: 'scope_changed' as const, objectId: 'کانال', title: 'کانال', usedVersion: 1, currentVersion: 2, message: 'دامنهٔ اثر «کانال» عوض شد.' };
  assert.equal(staleTexts(why, out, [obj('کانال', 2, 'اینستاگرام')], []), undefined);
});

test('a change shows the words the output was made from and the words of today; an item that left shows what it said', () => {
  const changes = [edit('کانال', 2, '2026-03-01T00:00:00.000Z', 'اینستاگرام', 'ایمیل')];
  const now = [obj('کانال', 2, 'ایمیل'), obj('مخاطب', 1, 'x')];
  assert.deepEqual(staleTexts(reasonsOf(out, now, changes)[0], out, now, changes), { title: 'کانال', was: 'اینستاگرام', now: 'ایمیل' });
  assert.equal(staleTexts(reasonsOf(out, now, [])[0], out, now, []), undefined, 'the log does not know the old words: nothing is invented');
  const gone = [obj('کانال', 1, 'اینستاگرام', { status: 'Archived' })];
  assert.deepEqual(staleTexts(reasonsOf(out, gone, [])[0], out, gone, []), { title: 'کانال', was: 'اینستاگرام' });
  const next = [obj('کانال', 1, 'اینستاگرام', { status: 'Superseded', supersededById: 'کانال تازه' }), obj('کانال تازه', 1, 'پیامک')];
  assert.deepEqual(staleTexts(reasonsOf(out, next, [])[0], out, next, []), { title: 'کانال تازه', was: 'اینستاگرام', now: 'پیامک' });
});

test('a tick on an item that still waits for her look answers that change only: when the item itself is changed later, the output is told again (§۱۱۹)', () => {
  const first = [edit('مخاطب', 2, '2026-03-01T00:00:00.000Z', 'همه', 'مادرها')];
  const waiting = [obj('کانال', 1, 'اینستاگرام'), obj('مخاطب', 2, 'مادرها')];
  const [why] = reasonsOf(out, waiting, first);
  assert.equal(why.kind, 'dependency_changed');
  assert.deepEqual(staleTexts(why, out, waiting, first), { title: 'مخاطب', was: 'همه', now: 'مادرها' }, 'the words that changed are those of what it rests on');

  const answered = answerStale(withEdit(out, { title: out.title, content: 'متن درست‌شده' }), [why]);
  assert.deepEqual(reasonsOf(answered, waiting, first), []);

  const channel = [...first, edit('کانال', 2, '2026-04-01T00:00:00.000Z', 'اینستاگرام', 'ایمیل')];
  const later = [obj('کانال', 2, 'ایمیل', { updatedAt: '2026-04-01T00:00:00.000Z' }), obj('مخاطب', 2, 'مادرها')];
  assert.deepEqual(reasonsOf(answered, later, channel).map((r) => r.kind), ['version_changed']);

  const again = [...first, edit('مخاطب', 3, '2026-05-01T00:00:00.000Z', 'مادرها', 'دانشجوها')];
  assert.deepEqual(reasonsOf(answered, [obj('کانال', 1, 'اینستاگرام'), obj('مخاطب', 3, 'دانشجوها')], again).map((r) => r.kind), ['dependency_changed'], 'and when what it rests on changes once more');
});
