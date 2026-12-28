/** decisions §۷۲: one item, one state — an expired truth is «گذشته», «قدیمی» is one definition everywhere, «۷ روز» is a calendar week */
import test from 'node:test';
import assert from 'node:assert/strict';
import { displayState, reviewsOutsideConflict } from './displayState';
import { needsReview } from './decisionGraph';
import { calculateReadinessAndGaps } from './contextEngine';
import { spaceTally } from './spaceTally';
import { recentSince } from './changeDigest';
import { WORKSTREAM_SPECS } from './specs';
import type { ContextObject } from '../types';

const obj = (over: Partial<ContextObject>): ContextObject => ({
  id: 'o', workspaceId: 'ws_1', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 't', content: 'c',
  nodeId: 'business', version: 1, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z', ...over,
});
const NOW = Date.parse('2026-12-03T12:00:00Z');

test('a truth whose «معتبر تا» has passed is «گذشته», not «حقیقت» or «قدیمی»; a day-only date holds through that Tehran day', () => {
  const gone = obj({ id: 'g', validUntil: '2026-11-20' });
  assert.equal(displayState(gone, undefined, undefined, NOW), 'past');
  assert.equal(displayState(gone, undefined, { has: () => true }, NOW), 'past');
  assert.equal(displayState(obj({ id: 't', validUntil: '2026-12-03' }), undefined, undefined, NOW), 'truth');
  const tally = spaceTally([gone, obj({ id: 'a' })], 0, { reviews: { has: (id) => id === 'g' }, now: NOW });
  assert.deepEqual([tally.truth, tally.stale], [1, 0]);
});

test('needsReview does not ask about an expired item, even when what it rests on changed', () => {
  const base = obj({ id: 'b' });
  const y = obj({ id: 'y', validUntil: '2026-11-01', createdAt: '2026-10-01T00:00:00Z' });
  const rel = [{ id: 'r', workspaceId: 'ws_1', sourceId: 'y', targetId: 'b', type: 'depends_on' as const, createdAt: '2026-10-01T00:00:00Z' }];
  const ch = [{ id: 'c', workspaceId: 'ws_1', objectId: 'b', kind: 'edited', after: { content: 'x' }, actor: 'user', at: '2026-10-20T00:00:00Z' }] as never[];
  assert.equal(needsReview([base, y], rel as never, ch, NOW).has('y'), false);
  assert.equal(needsReview([base, { ...y, validUntil: undefined }], rel as never, ch, NOW).has('y'), true);
});

test('readiness reads the one «قدیمی»: a stale required truth is not settled and asks «هنوز درست است؟», an accepted one is settled', () => {
  const spec = WORKSTREAM_SPECS[0];
  const req = spec.requiredContext[0];
  const it = obj({ id: 'x', title: req.label, slotKey: req.key, nodeId: req.nodeId });
  const plain = calculateReadinessAndGaps(spec, [it], [], {}, NOW);
  const stale = calculateReadinessAndGaps(spec, [it], [], {}, NOW, { has: (id) => id === 'x' });
  assert.ok(stale.score < plain.score);
  assert.match(stale.gaps.find((g) => g.key === req.key)!.question, /قدیمی است/);
  const accepted = calculateReadinessAndGaps(spec, [{ ...it, status: 'Confirmed', reviewMark: true }], [], {}, NOW, { has: () => false });
  assert.equal(accepted.score, plain.score);
});

test('an item in a contradiction waits once, under it: «قدیمی» lists leave it out', () => {
  const r = new Map([['a', 1], ['b', 2]]);
  assert.deepEqual([...reviewsOutsideConflict(r, new Map([['a', []]])).keys()], ['b']);
  assert.equal(reviewsOutsideConflict(r, new Map()), r);
});

test('«۷ روز اخیر» starts at 00:00 Tehran six calendar days before today', () => {
  // 2026-12-03 12:00Z is 15:30 in Tehran on 1405/09/12 → from 2026-11-27 00:00 Tehran = 2026-11-26T20:30Z
  assert.equal(recentSince(NOW), '2026-11-26T20:30:00.000Z');
});
