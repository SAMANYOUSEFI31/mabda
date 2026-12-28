import test from 'node:test';
import assert from 'node:assert/strict';
import { recordDraftOf, recordDraftOk, recordOf, withMetric, type RecordDraft } from './decisionRecordDraft';

const empty = recordDraftOf();
const full = { question: 'کجا؟', options: [{ title: 'الف' }, { title: 'ب', rejectedReason: 'گران' }], expectation: 'فروش بیشتر', reviewOn: '2027-01-01', metricExpectation: { metricId: 'm1', direction: 'down' as const, targetValue: 12.5, by: '2027-02-01' } };

test('a stored record opened and saved untouched is the same record; one she wrote nothing in is not stored (§۱۴۳)', () => {
  assert.deepEqual(recordOf(recordDraftOf(full)), full);
  assert.equal(recordOf(empty), undefined);
  assert.equal(recordOf({ ...empty, question: '  ', options: [{ title: ' ', rejectedReason: 'بی گزینه' }] }), undefined, 'a reason with no option says nothing');
});

test('an expected number needs its day and a target that is a number; Persian digits are numbers', () => {
  const d: RecordDraft = { ...empty, metricId: 'm1' };
  assert.deepEqual([recordDraftOk(empty), recordDraftOk(d), recordDraftOk({ ...d, by: '2027-01-01' }), recordDraftOk({ ...d, by: '2027-01-01', target: 'زیاد' })], [true, false, true, false]);
  assert.equal(recordOf({ ...d, by: '2027-01-01', target: '۱۲' })?.metricExpectation?.targetValue, 12);
});

test('picking a number brings its direction, and its target only where she wrote none', () => {
  const metrics = [{ id: 'm1', direction: 'down', target: 5 }] as never;
  assert.deepEqual([withMetric(empty, 'm1', metrics).direction, withMetric(empty, 'm1', metrics).target, withMetric({ ...empty, target: '9' }, 'm1', metrics).target], ['down', '5', '9']);
  assert.equal(withMetric({ ...empty, metricId: 'm1' }, '', metrics).metricId, '');
});
