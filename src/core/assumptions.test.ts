import test from 'node:test';
import assert from 'node:assert/strict';
import { assumptionAsContext, thoughtNextLookDays, thoughtsDue, decisionsDue, isAssumption, isEstablished, isWorkingAssumption, rejectedOptions, lastLookAt, nextLookDays, tooEarlyWaitDays, withAssumptions } from './assumptions';
import { buildPrompt } from '../../server/ai/context';
import { calculateReadinessAndGaps } from './contextEngine';
import { buildContextPack } from './contextPack';
import { DEFAULT_TREE_NODES } from './specs';
import type { ContextObject, Thought, WorkstreamSpec } from '../types';

const o = (id: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: id, content: `${id} متن`, nodeId: 'business', version: 1, createdAt: '2026-01-01', updatedAt: '', ...p });
const th = (id: string, p: Partial<Thought> = {}): Thought => ({ id, workspaceId: 'w', nodeId: 'business', kind: 'assumption', text: `${id}: مشتری‌ها پیام‌رسان را بیشتر می‌خوانند`, status: 'open', createdAt: '2026-01-01T08:00:00Z', updatedAt: '2026-01-01T08:00:00Z', ...p } as Thought);

test('an assumption is not «established» even when Confirmed; archived / superseded ones are not even live', () => {
  assert.equal(isEstablished(o('f')), true);
  assert.equal(isEstablished(o('a', { assumption: true })), false);
  assert.equal(isAssumption(o('a', { assumption: true })), true);
  assert.equal(isAssumption(o('a', { assumption: true, status: 'Archived' })), false);
});

test('the prompt never shows an assumption as confirmed knowledge: it is in its own labelled section with the rule; rejected options of a confirmed decision are listed', () => {
  const p = buildPrompt({ task: 'بنویس', contexts: [
    { id: 'f', type: 'Fact', status: 'Confirmed', title: 'قطعی', content: 'سی مشتری', nodeId: 'business', version: 1 },
    { id: 'a', type: 'Fact', status: 'Confirmed', title: 'فرضِ من', content: 'پیام‌رسان بهتر است', nodeId: 'business', version: 1, assumption: true },
    { id: 'd', type: 'Decision', status: 'Confirmed', title: 'قیمت', content: 'ماهانه', nodeId: 'business', version: 1, rejected: [{ title: 'سالانه', reason: 'نقدینگی' }] },
  ] });
  assert.ok((p.prefix ?? '').includes('قطعی') && !(p.prefix ?? '').includes('فرضِ من'), 'the stable prefix holds only established knowledge');
  assert.match(p.user, /## فرض‌های فعال، تأییدنشده \(واقعیت نیست\)\n.*فرض‌اند، نه واقعیت.*\n.*فرضِ من/);
  assert.match(p.user, /## گزینه‌های بررسی‌شده و ردشده\n.*\n- «سالانه» \(در تصمیم «قیمت»\): نقدینگی/);
});

test('readiness: an assumption does not fill a required item as established knowledge (it counts like a suggestion)', () => {
  const spec = { id: 's', title: 's', target: 't', requiredContext: [{ key: 'k', label: 'مخاطب', description: 'd', nodeId: 'business', question: '؟', suggestedAnswers: [] }], suggestedContext: [], optionalContext: [], deliverables: [] } as unknown as WorkstreamSpec;
  const fact = calculateReadinessAndGaps(spec, [o('x', { slotKey: 'k' })], []);
  const assumed = calculateReadinessAndGaps(spec, [o('x', { slotKey: 'k', assumption: true })], []);
  assert.ok(assumed.score < fact.score, `assumption ${assumed.score} < fact ${fact.score}`);
});

test('rejected options come only from live, non-proposed Decisions and only those with a reason', () => {
  const rec = { options: [{ title: 'الف', rejectedReason: 'گران' }, { title: 'ب' }] };
  const list = [o('d1', { type: 'Decision', record: rec }), o('d2', { type: 'Decision', status: 'Superseded', record: rec }), o('d3', { type: 'Decision', status: 'Proposed', record: rec }), o('f', { record: rec })];
  assert.deepEqual(rejectedOptions(list).map((r) => [r.objectId, r.title, r.reason]), [['d1', 'الف', 'گران']]);
});

test('due dates are derived: an open thought of any kind is due on and after the day she gave it (§۱۲۴); a decision asks «نتیجه چه شد؟» once its date comes and until an outcome_noted Change exists', () => {
  const now = new Date('2026-06-10T10:00:00Z');
  const w = '2026-05-01T08:00:00Z';
  const list = [th('a1', { workingSince: w, reviewBy: '2026-06-10' }), th('a2', { workingSince: w, reviewBy: '2026-06-11' }), th('a3', { workingSince: w }), th('a4', { workingSince: w, reviewBy: '2026-01-01', status: 'resolved' }), th('a5', { reviewBy: '2026-01-01' }), th('i1', { kind: 'idea', workingSince: w, reviewBy: '2026-01-01' })];
  assert.deepEqual(thoughtsDue(list, now).map((x) => x.id), ['a5', 'i1', 'a1'], 'whatever its kind and whether she works on it; not before its day, not without one, not a closed one');
  const decs = [o('d1', { type: 'Decision', record: { reviewOn: '2026-06-01' } }), o('d2', { type: 'Decision', record: { reviewOn: '2026-07-01' } }), o('d3', { type: 'Decision', record: { reviewOn: '2026-05-01' } }), o('d4', { type: 'Decision', status: 'Proposed', record: { reviewOn: '2026-05-01' } })];
  const changes = [{ objectId: 'd3', kind: 'outcome_noted' as const, at: '2026-06-02' }];
  assert.deepEqual(decisionsDue(decs, changes, now).map((x) => x.id), ['d1']);
  assert.deepEqual(decisionsDue(decs, [], now).map((x) => x.id), ['d3', 'd1']);
});

test('an assumption is a thought: raw, or «رویش کار می‌کنم»; only a working one reaches the engines, as a flagged Fact with its id, section, version and date', () => {
  const raw = th('raw'), work = th('work', { workingSince: '2026-02-01T08:00:00Z', reviewBy: '2026-03-01', version: 3, nodeId: 'social' });
  assert.equal(isWorkingAssumption(raw), false);
  assert.equal(isWorkingAssumption(work), true);
  assert.equal(isWorkingAssumption(th('q', { kind: 'question', workingSince: '2026-02-01' })), false, 'only an assumption can be worked on');
  const v = assumptionAsContext(work);
  assert.deepEqual([v.id, v.type, v.status, v.nodeId, v.version, v.assumption, v.reviewBy, v.content], ['work', 'Fact', 'Confirmed', 'social', 3, true, '2026-03-01', work.text]);
  assert.equal(v.source?.thoughtId, 'work');
  assert.equal(isAssumption(v), true);
  assert.equal(isEstablished(v), false, 'never established knowledge');
  const truth = [o('f')];
  assert.deepEqual(withAssumptions(truth, [raw, work]).map((x) => x.id), ['f', 'work'], 'a raw assumption stays in «فکر»');
  assert.equal(withAssumptions(truth, undefined), truth);
});

test('a reviewed assumption is shown to Context Replay as what happened to it: «درست بود» replaced by its fact, «غلط بود» put away', () => {
  const right = th('r', { workingSince: '2026-02-01', status: 'resolved', resolvedObjectId: 'fact1' });
  const wrong = th('w', { workingSince: '2026-02-01', status: 'resolved', refutedAt: '2026-03-01' });
  const dropped = th('d', { workingSince: '2026-02-01', status: 'resolved' }); // neither: the fact it became was erased
  assert.deepEqual(withAssumptions([], [right, wrong, dropped]).map((x) => x.id), [], 'not for packs or requests');
  const seen = withAssumptions([], [right, wrong, dropped], { reviewed: true });
  assert.deepEqual(seen.map((x) => [x.id, x.status, x.supersededById]), [['r', 'Superseded', 'fact1'], ['w', 'Archived', undefined]]);
  assert.equal(withAssumptions([o('r')], [right], { reviewed: true }).length, 1, 'an id already in the truth is not doubled');
});

test('«هنوز زود است» on an assumption counts from the last time its date was set', () => {
  assert.equal(thoughtNextLookDays({ workingSince: '2026-01-01T08:00:00Z', reviewBy: '2026-01-15' }), 14);
  assert.equal(thoughtNextLookDays({ workingSince: '2025-01-01T08:00:00Z', reviewBy: '2026-03-15' }, '2026-03-01T08:00:00Z'), 14);
  assert.equal(thoughtNextLookDays({ workingSince: '2026-01-01' }), 30, 'no date: a month');
});

test('«هنوز زود است» waits for new evidence: two numbers of the metric, else the user\'s own horizon in a sane band', () => {
  assert.equal(tooEarlyWaitDays({ cadence: 'week' }), 14);
  assert.equal(tooEarlyWaitDays({ cadence: 'month' }), 60);
  assert.equal(tooEarlyWaitDays({ decidedAt: '2026-01-01T10:00:00Z', reviewOn: '2026-03-02' }), 60);
  assert.equal(tooEarlyWaitDays({ decidedAt: '2026-01-01', reviewOn: '2026-01-03' }), 7);
  assert.equal(tooEarlyWaitDays({ decidedAt: '2026-01-01', reviewOn: '2027-01-01' }), 90);
  assert.equal(tooEarlyWaitDays({}), 30);
  assert.equal(tooEarlyWaitDays({ decidedAt: '2026-02-01', reviewOn: '2026-01-01' }), 30);
});

test('«هنوز فرض است» uses the same evidence rule: an assumption with a monthly monitor waits two months, one without waits its own horizon', () => {
  assert.equal(nextLookDays({ cadence: 'month', decidedAt: '2026-01-01', reviewOn: '2026-01-15' }), 60);
  assert.equal(nextLookDays({ decidedAt: '2026-01-01', reviewOn: '2026-01-15' }), 14);
  assert.equal(tooEarlyWaitDays, nextLookDays, 'one rule for both');
});

test('the horizon counts from the last look, not from when the item was written', () => {
  const item = { id: 'a', createdAt: '2025-01-01T08:00:00Z' };
  assert.equal(lastLookAt(item, []), '2025-01-01T08:00:00Z', 'never looked at: when it was written');
  const changes = [
    { objectId: 'a', at: '2026-03-01T08:00:00Z', after: { reviewBy: '2026-03-15' } },
    { objectId: 'a', at: '2026-04-01T08:00:00Z', after: { content: 'x' } },
    { objectId: 'b', at: '2026-05-01T08:00:00Z', after: { reviewBy: '2026-06-01' } },
    { objectId: 'a', at: '2026-02-01T08:00:00Z', after: { record: { reviewOn: '2026-02-20' } } },
  ];
  assert.equal(lastLookAt(item, changes), '2026-03-01T08:00:00Z');
  // a year-old item whose last look set a two-week review waits two weeks, not a quarter
  assert.equal(nextLookDays({ decidedAt: lastLookAt(item, changes), reviewOn: '2026-03-15' }), 14);
  assert.equal(nextLookDays({ decidedAt: item.createdAt, reviewOn: '2026-03-15' }), 90, 'from creation it would have been the cap');
});

test('a pack that picked labels carries what has one of them: a working assumption too (§۱۰۵), and only with its own switch', () => {
  const objects = withAssumptions([o('f', { facets: ['قیمت'] }), o('g', { facets: ['ارسال'] })], [th('w', { workingSince: '2026-02-01', facets: ['قیمت'] }), th('x', { workingSince: '2026-02-01' })]);
  const pack = (includeAssumptions: boolean) => buildContextPack({ packId: 'p', workspaceName: 'x', nodes: DEFAULT_TREE_NODES, objects, relationships: [], now: new Date('2026-03-01'), targetNodeIds: ['business'], facets: ['قیمت'], statuses: [], includeAssumptions });
  const on = pack(true);
  assert.ok(on.markdown.includes('f@') && !on.markdown.includes('g@'), 'the label filters the truth');
  assert.deepEqual(on.refs.filter((r) => r.id === 'w' || r.id === 'x').map((r) => r.id), ['w'], 'and the assumptions alike');
  assert.equal(pack(false).counts.assumptions, 0);
});

test('«از چه ساخته شد» names assumptions as assumptions, never as truths', async () => {
  const { builtFromSentence } = await import('./assumptions');
  assert.match(builtFromSentence([{}, {}]), /^بر پایهٔ (۲|2) مورد ساخته شد\.$/);
  assert.match(builtFromSentence([{ assumption: true }]), /^بر پایهٔ (۱|1) فرض ساخته شد\.$/);
  assert.match(builtFromSentence([{}, { assumption: true }, { assumption: true }]), /^بر پایهٔ (۱|1) مورد و (۲|2) فرض ساخته شد\.$/);
});
