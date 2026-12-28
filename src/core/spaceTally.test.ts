import { readStatus } from './contextStatus';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spaceTally } from './spaceTally';

const o = (id: string, status: 'Confirmed' | 'Needs Review' | 'Proposed' | 'Archived' | 'Superseded', more: { sample?: boolean; validUntil?: string } = {}) => ({ id, ...readStatus(status), ...more });

test('spaceTally: truth is confirmed knowledge only; stale, suggestions and thoughts are counted apart; archived, past and samples never', () => {
  const t = spaceTally([o('a', 'Confirmed'), o('b', 'Confirmed'), o('c', 'Needs Review'), o('d', 'Proposed'), o('e', 'Archived'), o('f', 'Superseded'), o('g', 'Confirmed', { sample: true })], 3);
  assert.deepEqual(t, { truth: 2, inMabna: 3, conflict: 0, stale: 1, proposed: 1, thoughts: 3 });
  assert.deepEqual(spaceTally([], -1), { truth: 0, inMabna: 0, conflict: 0, stale: 0, proposed: 0, thoughts: 0 });
});

test('spaceTally: each item once, under the state its nuqta shows (one state, one definition)', () => {
  const objects = [o('a', 'Confirmed'), o('b', 'Confirmed'), o('c', 'Confirmed'), o('d', 'Confirmed'), o('e', 'Needs Review'), o('x', 'Confirmed', { validUntil: '2020-01-01' })];
  // «b» rests on something that changed (derived), «e» was stored as Needs Review and then accepted: the review map is the one truth
  const reviews = new Set(['b']);
  const partners = new Map([['c', []], ['d', []]]);
  const t = spaceTally(objects, 0, { reviews, partners, conflictGroups: 1, now: '2026-06-01T00:00:00Z' });
  assert.equal(t.truth, 2, '«a», and «e» whose stored mark was cleared by «هنوز درست است»; not the stale, the disagreeing or the expired one');
  assert.equal(t.stale, 1, 'the derived «قدیمی» is counted, as Home and «فکر» list it');
  assert.equal(t.conflict, 1, 'two items that disagree are one thing to decide');
});

test('spaceTally: «مورد در مبنا» on Home counts every approved item, whatever its state (a conflict or «قدیمی» is still in «مبنا»; never «۰» beside two approved items)', () => {
  const objects = [o('a', 'Confirmed'), o('b', 'Confirmed'), o('c', 'Confirmed'), o('d', 'Proposed'), o('x', 'Confirmed', { validUntil: '2020-01-01' })];
  const t = spaceTally(objects, 0, { reviews: new Set(['c']), partners: new Map([['a', []], ['b', []]]), conflictGroups: 1, now: '2026-06-01T00:00:00Z' });
  assert.equal(t.truth, 0, 'the state count stays what the nuqta says');
  assert.equal(t.inMabna, 3, 'the two that disagree and the stale one are all in «مبنا»; not the suggestion or the expired one');
});
