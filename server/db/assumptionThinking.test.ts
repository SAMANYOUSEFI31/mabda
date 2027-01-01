/**
 * «فرض» lives in «فکر» (docs/decisions §۵۸; docs/current/product/product-scope.md → «هویت بخش‌ها»): an assumption is a thought, raw or
 * «رویش کار می‌کنم»; a working one is read by the pack, the request, the contradiction finder and Context Replay as «فرض، نه واقعیت»;
 * its review has three ways, none automatic; every assumption kept in «حقیقت» before migration 34 moves there, nothing lost.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import Database from 'better-sqlite3';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import { openDatabase } from './database.ts';
import { SqliteDatabase } from './sql/sqlite.ts';
import { PostgresDatabase } from './sql/postgres.ts';
import { loadRows } from './sql/dump.ts';
import type { SqlDatabase } from './sql/types.ts';
import { moveAssumptionsToThinking, assumptionText } from './assumptionMove.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';
import { renderSavedPack } from './packs.ts';
import { renderAiRequest } from './aiRequests.ts';
import { ASSUMPTION_RULE } from '../../src/core/assumptions.ts';
import { candidatePairs, unresolvedContradictions } from '../../src/core/contradictionCandidates.ts';
import type { GeneratedDeliverable, SavedPack, Workspace } from '../../src/types/index.ts';
import { createApp } from '../app.ts';
import { SessionResolver } from '../ai/session.ts';
import { loadModelsConfig } from '../ai/config.ts';
import { AiService } from '../ai/service.ts';
import { MockProvider } from '../ai/testing/mockProvider.ts';

const U = 'u-1';
const PG = process.env.MABDA_TEST_DATABASE_URL?.trim();
const pgOnly = { skip: PG ? false : 'set MABDA_TEST_DATABASE_URL to run against Postgres' };
const NOW = new Date('2026-11-20T08:00:00Z');
const ws = (id: string): Workspace => ({ id, name: id, slug: id, description: '', todayChatCount: 0, enabledSpecIds: [], createdAt: '2026-01-01T00:00:00Z' });
const fresh = () => { const db = openDatabase(':memory:'); const repo = new Repo(db); repo.saveWorkspace(U, ws('w1')); return { db, repo, s: { userId: U, workspaceId: 'w1' } }; };
const del = (id: string, used: Array<[string, number]>): GeneratedDeliverable => ({
  id, workspaceId: 'w1', workstreamId: 'x', deliverableId: 'd', title: `خروجی ${id}`, content: 'm', executionMode: 'auto', usedContext: used.map(([i, version]) => ({ id: i, version })), rebuildCount: 0, createdAt: '2026-02-01T00:00:00Z',
});
/** a working assumption, written the way she writes one: a thought, then «رویش کار می‌کنم» */
const working = (repo: Repo, s: { userId: string; workspaceId: string }, text: string, reviewBy = '2027-01-01', nodeId = 'business') => {
  const t = repo.insertThought(s, { nodeId, kind: 'assumption', text });
  return repo.setAssumptionWork(s, t.id, { working: true, reviewBy });
};

// ── two states ─────────────────────────────────────────────────────────────────────────────────────────────────────

test('«رویش کار می‌کنم»: an assumption has two states (raw, working with an optional date); every step is in its history; never on another kind or a closed one', () => {
  const { repo, s } = fresh();
  const t = repo.insertThought(s, { nodeId: 'business', kind: 'assumption', text: 'مشتری‌ها پیام‌رسان را بیشتر می‌خوانند' });
  assert.equal(t.workingSince, undefined, 'raw');
  const w = repo.setAssumptionWork(s, t.id, { working: true, reviewBy: '2026-12-01' });
  assert.ok(w.workingSince && w.reviewBy === '2026-12-01' && w.status === 'open', 'working: still a thought, still open');
  assert.equal(repo.setAssumptionWork(s, t.id, { reviewBy: '2026-12-15' }).reviewBy, '2026-12-15', 'the date moves');
  assert.equal(repo.setAssumptionWork(s, t.id, { reviewBy: null }).reviewBy, undefined, 'and can be cleared');
  const back = repo.setAssumptionWork(s, t.id, { working: false });
  assert.equal(back.workingSince, undefined, 'back to raw');
  repo.setAssumptionWork(s, t.id, { reviewBy: '2026-12-20' });
  const again = repo.setAssumptionWork(s, t.id, { working: true });
  assert.equal(again.reviewBy, '2026-12-20', 'the day she gave it while raw stays when she starts working on it');
  assert.equal(repo.setAssumptionWork(s, t.id, { working: false }).reviewBy, '2026-12-20', 'and when she stops: a day is never dropped unsaid');
  const kinds = repo.getThoughtHistory(s, t.id).entries.map((e) => e.kind);
  for (const k of ['working', 'review_date', 'not_working'] as const) assert.ok(kinds.includes(k), `${k} is in its history`);
  assert.throws(() => repo.setAssumptionWork(s, t.id, { reviewBy: 'فردا' }), /تاریخ/);
  const idea = repo.insertThought(s, { nodeId: 'business', kind: 'idea', text: 'یک ایده' });
  assert.throws(() => repo.setAssumptionWork(s, idea.id, { working: true }), /فقط روی یک فرض/);
  assert.equal(repo.listObjects(s).length, 0, 'nothing of it is in «حقیقت»');
});

// ── the engines: pack, request, contradiction, Context Replay ──────────────────────────────────────────────────────

test('pack and request: a working assumption is in its own section with the rule, never with the facts; a raw one stays out; «بدون فرض» leaves it out', () => {
  const { repo, s } = fresh();
  repo.createObject(s, { type: 'Fact', provenance: 'User Input', title: 'سی مشتری', content: 'سی مشتری ثابت داریم', nodeId: 'business' });
  const w = working(repo, s, 'مشتری‌ها پیام‌رسان را از ایمیل بیشتر می‌خوانند');
  repo.insertThought(s, { nodeId: 'business', kind: 'assumption', text: 'فرضی خام که رویش کار نمی‌کنم' });
  const pack = (includeAssumptions: boolean): SavedPack => ({ id: 'pk', workspaceId: 'w1', name: 'p', instruction: '', selection: { nodeIds: ['business'], facets: [], statuses: [], includeAssumptions }, createdAt: '', updatedAt: '' });
  const md = renderSavedPack(repo, s, pack(true), NOW).markdown;
  const section = md.slice(md.indexOf('## فرض‌های فعال، تأییدنشده (واقعیت نیست)'));
  assert.ok(section.startsWith('## فرض‌های فعال') && section.includes(ASSUMPTION_RULE) && section.includes(w.text), 'in its own section, with the rule');
  assert.ok(!md.slice(0, md.indexOf('## فرض‌های فعال')).includes('پیام‌رسان'), 'never among the facts');
  assert.ok(md.includes(`${w.id}@1`) || md.includes(w.id), 'by its id, so the output can say it carried it');
  assert.ok(!md.includes('فرضی خام'), 'a raw assumption is a thought only');
  assert.ok(!renderSavedPack(repo, s, pack(false), NOW).markdown.includes('پیام‌رسان'), 'assumptions off');
  const r = renderAiRequest(repo, s, { kind: 'audit', request: 'این برنامه با خط قرمزها جور است؟', scopeNodeIds: ['business'], withChildren: true }, NOW);
  assert.equal(r.counts.assumptions, 1);
  assert.ok(r.markdown.includes(ASSUMPTION_RULE) && r.markdown.includes('پیام‌رسان'));
});

test('contradiction: a working assumption is weighed against the red lines and facts; resolving keeps the history either way (wrong → closed in «فکر»; right → a fact that replaces the other)', async () => {
  const { repo, s } = fresh();
  const rule = repo.createObject(s, { type: 'Constraint', provenance: 'User Input', title: 'هیچ پیامی در پیام‌رسان به مشتری نفرست', content: 'هیچ پیامی در پیام‌رسان به مشتری نفرست؛ فقط ایمیل.', nodeId: 'business' });
  const w = working(repo, s, 'هیچ پیامی در پیام‌رسان به مشتری نمی‌رسد؛ مشتری‌ها پیام‌رسان را می‌خوانند');
  const engine = repo.engineObjects(s);
  assert.ok(candidatePairs(engine, 50, [], repo.listNodes(s), NOW).some((p) => [p.a.id, p.b.id].sort().join() === [rule.id, w.id].sort().join()), 'the pair is a candidate');
  const a = engine.find((o) => o.id === w.id)!;
  repo.savePairJudgment(s, a, rule, { conflict: true, reason: 'با خط قرمز نمی‌خواند' });
  assert.equal(unresolvedContradictions(repo.engineObjects(s), repo.listPairJudgments(s)).length, 1, 'it waits for her like any contradiction');
  // keep the red line → the assumption «غلط بود»
  const t = await boot();
  try {
    t.repo.saveWorkspace(t.user, ws('w1'));
    const ts = { userId: t.user, workspaceId: 'w1' };
    const rule2 = t.repo.createObject(ts, { type: 'Constraint', provenance: 'User Input', title: 'خط قرمز پیام', content: 'هیچ پیامی در پیام‌رسان نفرست', nodeId: 'business' });
    const w2 = working(t.repo, ts, 'مشتری‌ها پیام‌رسان را بیشتر می‌خوانند');
    const r = await t.call('POST', '/workspaces/w1/contradictions/resolve', { aId: w2.id, bId: rule2.id, action: 'keep', keepId: rule2.id });
    assert.equal(r.status, 200);
    const after = r.json.thoughts.find((x: any) => x.id === w2.id);
    assert.ok(after.status === 'resolved' && after.refutedAt, '«غلط بود»: closed, kept');
    assert.equal(r.json.objects.find((o: any) => o.id === rule2.id).status, 'Confirmed', 'the red line stays');
    // keep the assumption → «درست بود»: a fact in «حقیقت» that replaces the other side
    const fact = t.repo.createObject(ts, { type: 'Fact', provenance: 'User Input', title: 'ایمیل', content: 'مشتری‌ها ایمیل را بیشتر می‌خوانند', nodeId: 'business' });
    const w3 = working(t.repo, ts, 'مشتری‌ها پیام‌رسان را از ایمیل بیشتر می‌خوانند');
    const r2 = await t.call('POST', '/workspaces/w1/contradictions/resolve', { aId: w3.id, bId: fact.id, action: 'keep', keepId: w3.id });
    assert.equal(r2.status, 200);
    const made = r2.json.thoughts.find((x: any) => x.id === w3.id).resolvedObjectId;
    const newFact = r2.json.objects.find((o: any) => o.id === made);
    assert.deepEqual([newFact.type, newFact.status, newFact.assumption, newFact.source.thoughtId], ['Fact', 'Confirmed', undefined, w3.id]);
    assert.deepEqual([r2.json.objects.find((o: any) => o.id === fact.id).status, r2.json.objects.find((o: any) => o.id === fact.id).supersededById], ['Superseded', made]);
    // separate: a working assumption cannot except a global red line before becoming truth,
    // but moving it away from a section-scoped fact keeps it as a thought
    const w4 = working(t.repo, ts, 'پیام‌رسان بهتر است');
    const rGlobal = await t.call('POST', '/workspaces/w1/contradictions/resolve', { aId: w4.id, bId: rule2.id, action: 'separate', moveId: w4.id, nodeId: 'content' });
    assert.equal(rGlobal.status, 400);
    const fact2 = t.repo.createObject(ts, { type: 'Fact', provenance: 'User Input', title: 'ایمیل تیم', content: 'ایمیل بهتر است', nodeId: 'business' });
    const r3 = await t.call('POST', '/workspaces/w1/contradictions/resolve', { aId: w4.id, bId: fact2.id, action: 'separate', moveId: w4.id, nodeId: 'content' });
    assert.equal(r3.status, 200);
    assert.equal(r3.json.thoughts.find((x: any) => x.id === w4.id).nodeId, 'content');
    assert.equal(t.repo.getObject(ts, w4.id), undefined, 'still not an object');
  } finally { t.close(); }
});

test('Context Replay: an output that carried a working assumption is «قدیمی» when the assumption changes, when it becomes a fact, and when it is rejected', () => {
  const { repo, s } = fresh();
  const changed = working(repo, s, 'مشتری‌ها پیام‌رسان را بیشتر می‌خوانند');
  const right = working(repo, s, 'تمدید بعد از سه ماه است');
  const wrong = working(repo, s, 'اجاره بیش از ۲۵ درصد بالا نمی‌رود');
  const untouched = working(repo, s, 'این یکی دست نمی‌خورد');
  for (const [id, t] of [['d1', changed], ['d2', right], ['d3', wrong], ['d4', untouched]] as const) repo.saveDeliverable(s, del(id, [[t.id, 1]]));
  assert.deepEqual(repo.computeStale(s), [], 'fresh: nothing is stale');
  repo.reviseThought(s, changed.id, 'مشتری‌ها پیام‌رسان را بیشتر از ایمیل می‌خوانند، به‌جز مشتری‌های قدیمی');
  assert.equal(repo.getThought(s, changed.id)!.version, 2, 'a revision is a new version');
  repo.reviewAssumption(s, right.id, { verdict: 'right', note: 'آمار سه ماه گذشته' });
  repo.reviewAssumption(s, wrong.id, { verdict: 'wrong', note: 'صاحب‌خانه ۴۰ درصد گفت' });
  const stale = repo.computeStale(s);
  const reason = (d: string) => (stale.find((x) => x.deliverableId === d)?.reasons ?? []).map((r) => r.message).join(' ');
  assert.match(reason('d1'), /فرض «.*» از نسخهٔ ۱ به ۲ تغییر کرد/);
  assert.match(reason('d2'), /درست بود و حالا «.*» در مبناست/);
  assert.match(reason('d3'), /» غلط بود\./);
  assert.equal(reason('d4'), '', 'an output whose assumption did not move stays current');
});

// ── the review, three ways ─────────────────────────────────────────────────────────────────────────────────────────

test('«درست بود» of an assumption with no section asks where: nothing is stored without it, and it never lands in the first one by itself (§۱۹۰)', () => {
  const { repo, s } = fresh();
  const w = working(repo, s, 'همسایه‌ها شنبه‌ها خرید می‌کنند', undefined, '');
  const before = repo.listObjects(s).length;
  assert.throws(() => repo.reviewAssumption(s, w.id, { verdict: 'right' }), /در کدام بخش/);
  assert.deepEqual([repo.getThought(s, w.id)!.status, repo.listObjects(s).length], ['open', before]);
  const r = repo.reviewAssumption(s, w.id, { verdict: 'right', nodeId: 'offer' });
  assert.deepEqual([r.object!.nodeId, r.object!.status, r.thought.status], ['offer', 'Confirmed', 'resolved']);
});

test('«درست بود»: a fact in the same section, Confirmed by her review, with her evidence and «از فرض آمد»; the thought is resolved to it', () => {
  const { repo, s } = fresh();
  const w = working(repo, s, 'بیشتر مشتری‌ها بعد از سه ماه تمدید می‌کنند', '2026-12-01', 'offer');
  const r = repo.reviewAssumption(s, w.id, { verdict: 'right', note: 'از ۴۰ مشتری، ۳۱ نفر تمدید کردند' });
  const o = r.object!;
  assert.deepEqual([o.type, o.status, o.nodeId, o.assumption, o.source?.thoughtId], ['Fact', 'Confirmed', 'offer', undefined, w.id]);
  assert.match(o.content, /شاهد: از ۴۰ مشتری/);
  assert.match(o.source?.reason ?? '', /از فرض آمد/);
  const t = repo.getThought(s, w.id)!;
  assert.deepEqual([t.status, t.resolvedObjectId], ['resolved', o.id]);
  assert.ok(repo.getThoughtHistory(s, w.id).entries.some((e) => e.kind === 'confirmed'), 'in its history');
  assert.ok(repo.listChanges(s, { objectId: o.id }).some((c) => /بازبینی فرض: درست بود/.test(c.reason ?? '')), 'and in the fact\'s');
  assert.throws(() => repo.reviewAssumption(s, w.id, { verdict: 'wrong' }), /پیش‌تر بازبینی/, 'once');
});

test('«غلط بود»: closed and kept in the history of «فکر», with her reason; it goes to no pack again and nothing enters «حقیقت»', () => {
  const { repo, s } = fresh();
  const w = working(repo, s, 'صاحب‌خانه اجاره را بیش از ۲۵ درصد بالا نمی‌برد');
  const t = repo.reviewAssumption(s, w.id, { verdict: 'wrong', note: 'گفت ۴۰ درصد' }).thought;
  assert.ok(t.status === 'resolved' && t.refutedAt && !t.resolvedObjectId);
  const ev = repo.getThoughtHistory(s, w.id).entries.find((e) => e.kind === 'refuted')!;
  assert.equal(ev.details.note, 'گفت ۴۰ درصد');
  assert.equal(repo.listObjects(s).length, 0);
  assert.equal(repo.engineObjects(s).length, 0, 'no engine reads it any more');
  assert.ok(repo.listThoughts(s, { includeResolved: true }).some((x) => x.id === w.id), 'kept');
});

test('«هنوز زود است»: a new review date (hers, or the next look when there can be new evidence), of any open thought', () => {
  const { repo, s } = fresh();
  const w = working(repo, s, 'تورم ماهانه حدود ۳ درصد می‌ماند', '2026-01-01');
  assert.equal(repo.reviewAssumption(s, w.id, { verdict: 'later', reviewBy: '2027-02-01' }).thought.reviewBy, '2027-02-01');
  const auto = repo.reviewAssumption(s, w.id, { verdict: 'later' }).thought;
  assert.ok(auto.reviewBy && auto.reviewBy > '2027-02-01' || auto.reviewBy! > new Date().toISOString().slice(0, 10), 'a date after today');
  assert.equal(auto.status, 'open', 'still worked on');
  const q = repo.insertThought(s, { nodeId: 'business', kind: 'question', text: 'خام' });
  assert.ok(repo.reviewAssumption(s, q.id, { verdict: 'later' }).thought.reviewBy! > new Date().toISOString().slice(0, 10));
  assert.throws(() => repo.reviewAssumption(s, q.id, { verdict: 'right' }), /فقط یک فرض/, 'right or wrong is asked of an assumption only');
});

test('§۱۲۴: any open thought can be given a day to look at it again; it is in its history, can be moved and taken off, and never of a closed one', () => {
  const { repo, s } = fresh();
  for (const kind of ['question', 'idea', 'open_decision', 'assumption', null] as const) {
    const t = repo.insertThought(s, { nodeId: 'business', kind, text: `فکر ${kind}` });
    assert.equal(repo.setAssumptionWork(s, t.id, { reviewBy: '2027-01-05' }).reviewBy, '2027-01-05', `${kind}`);
    assert.equal(repo.getThought(s, t.id)!.workingSince, undefined, 'a day is not «رویش کار می‌کنم»: it goes to no request');
    assert.equal(repo.reclassifyThought(s, t.id, 'idea').reviewBy, '2027-01-05', 'it is the thought\'s day, whatever its kind becomes');
    assert.equal(repo.setAssumptionWork(s, t.id, { reviewBy: null }).reviewBy, undefined);
    assert.equal(repo.getThoughtHistory(s, t.id).entries.filter((e) => e.kind === 'review_date').length, 2);
  }
  assert.equal(repo.engineObjects(s).length, 0, 'no engine reads a thought for having a day');
  const t = repo.insertThought(s, { nodeId: 'business', kind: 'question', text: 'بسته' });
  repo.setAsideThought(s, t.id);
  assert.throws(() => repo.setAssumptionWork(s, t.id, { reviewBy: '2027-01-05' }), /بسته/);
});

test('routes: «رویش کار می‌کنم» and the review answer with the new thoughts, objects and stale outputs; «حقیقت» refuses an assumption with the way to «فکر»', async () => {
  const t = await boot();
  try {
    t.repo.saveWorkspace(t.user, ws('w1'));
    const ts = { userId: t.user, workspaceId: 'w1' };
    const th = t.repo.insertThought(ts, { nodeId: 'business', kind: 'assumption', text: 'مشتری‌ها پیام‌رسان را بیشتر می‌خوانند' });
    const w = await t.call('POST', `/workspaces/w1/thoughts/${th.id}/working`, { working: true, reviewBy: '2026-12-01' });
    assert.equal(w.status, 200);
    assert.ok(w.json.thought.workingSince && w.json.thought.reviewBy === '2026-12-01' && Array.isArray(w.json.thoughts) && Array.isArray(w.json.stale));
    const later = await t.call('POST', `/workspaces/w1/thoughts/${th.id}/review`, { verdict: 'later', reviewBy: '2027-01-01' });
    assert.equal(later.json.thought.reviewBy, '2027-01-01');
    const right = await t.call('POST', `/workspaces/w1/thoughts/${th.id}/review`, { verdict: 'right', note: 'شاهد' });
    assert.equal(right.status, 200);
    assert.ok(right.json.object && right.json.objects.some((o: any) => o.id === right.json.object.id) && right.json.changes.length >= 1);
    const bad = await t.call('POST', `/workspaces/w1/thoughts/${th.id}/review`, { verdict: 'maybe' });
    assert.equal(bad.status, 400);
    const refused = await t.call('POST', '/workspaces/w1/objects', { type: 'Fact', provenance: 'User Input', title: 'فرض', content: 'x', nodeId: 'business', assumption: true });
    assert.equal(refused.status, 400);
    assert.match(refused.json.error?.message ?? JSON.stringify(refused.json), /«فکر»/);
  } finally { t.close(); }
});

test('one way to «حقیقت»: an assumption is never suggested like other thoughts (on its own or as a line of a note); «درست بود» works on a raw one too', async () => {
  const t = await boot();
  try {
    t.repo.saveWorkspace(t.user, ws('w1'));
    const ts = { userId: t.user, workspaceId: 'w1' };
    // a thought of the free list and a line of a note: neither becomes a plain suggestion
    const free = t.repo.insertThought(ts, { nodeId: 'business', kind: 'assumption', text: 'مشتری‌ها پیام‌رسان را بیشتر می‌خوانند' });
    const p1 = await t.call('POST', `/workspaces/w1/thoughts/${free.id}/promote`, { type: 'Fact' });
    assert.equal(p1.status, 400);
    assert.match(p1.json.error?.message ?? JSON.stringify(p1.json), /درست بود/);
    const note = t.repo.createNote(ts, 'business', '[فرض] بیشتر مشتری‌ها تمدید می‌کنند');
    const line = t.repo.listThoughts(ts).find((x) => x.sourceNoteId === note.id)!;
    const p2 = await t.call('POST', `/workspaces/w1/thoughts/${line.id}/promote`, { type: 'Fact' });
    assert.equal(p2.status, 400);
    assert.equal(t.repo.listObjects(ts).length, 0, 'nothing entered «حقیقت»');
    // a raw assumption she already knows was right: one review, no «رویش کار می‌کنم» first
    const right = await t.call('POST', `/workspaces/w1/thoughts/${free.id}/review`, { verdict: 'right' });
    assert.equal(right.status, 200);
    assert.deepEqual([right.json.object.type, right.json.object.status, right.json.object.assumption], ['Fact', 'Confirmed', undefined]);
  } finally { t.close(); }
});

// ── migration 34, backup and restore, dump ─────────────────────────────────────────────────────────────────────────

/** a database at version 33 with every kind of assumption kept in «حقیقت», its history, an output that carried it, derived rows */
function seed33(db: SqlDatabase) {
  migrate(db, 33);
  const run = (sql: string, ...a: unknown[]) => db.prepare(sql).run(...a);
  run('INSERT INTO workspaces (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)', 'w1', U, 'w1', JSON.stringify(ws('w1')), '2026-01-01T00:00:00Z');
  for (const n of ['business', 'offer', 'social', 'freelance']) run('INSERT INTO tree_nodes (id,user_id,workspace_id,parent_id,label,description,is_system,ord) VALUES (?,?,?,?,?,?,0,0)', n, U, 'w1', null, n, '');
  run('INSERT INTO notes (id,user_id,workspace_id,node_id,content,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', 'n1', U, 'w1', 'offer', '[فرض] بیشتر مشتری‌ها تمدید می‌کنند', '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z');
  run('INSERT INTO thoughts (id,user_id,workspace_id,node_id,kind,text,status,source_note_id,source_line,source_line_key,source_quote,inferred,resolved_object_id,created_at,updated_at,resolved_removed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    'th_raw', U, 'w1', 'offer', 'assumption', 'بیشتر مشتری‌ها تمدید می‌کنند', 'resolved', 'n1', 0, 'k', 'بیشتر مشتری‌ها تمدید می‌کنند', 0, 'a_prop', '2026-02-01T00:00:00Z', '2026-02-02T00:00:00Z', 0);
  const obj = (id: string, status: string, p: Record<string, unknown> = {}) => run(`INSERT INTO context_objects (id,user_id,workspace_id,type,status,provenance,title,content,node_id,superseded_by_id,created_at,updated_at,version,source,assumption,review_by,facets,sample,reach,valid_until)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, U, 'w1', 'Fact', status, 'User Input', p.title ?? `عنوان ${id}`, p.content ?? `متن ${id}`, p.node ?? 'business', p.supersededBy ?? null, '2026-02-01T08:00:00Z', '2026-03-01T08:00:00Z', p.version ?? 1, p.source ? JSON.stringify(p.source) : null, p.assumption === false ? null : 1, p.reviewBy ?? null, p.facets ? JSON.stringify(p.facets) : null, p.sample ? 1 : null, p.reach ?? null, p.validUntil ?? null);
  obj('a_work', 'Confirmed', { title: 'پیام‌رسان', content: 'مشتری‌ها پیام‌رسان را از ایمیل بیشتر می‌خوانند.', reviewBy: '2026-12-01', version: 2, facets: ['بازاریابی'], node: 'social' });
  obj('a_review', 'Needs Review', { reviewBy: '2026-04-01' });
  obj('a_prop', 'Proposed', { title: 'تمدید', content: 'بیشتر مشتری‌ها تمدید می‌کنند', node: 'offer', source: { kind: 'note', noteId: 'n1', thoughtId: 'th_raw', quote: 'بیشتر مشتری‌ها تمدید می‌کنند', at: '' } });
  obj('a_right', 'Superseded', { supersededBy: 'f_new' });
  obj('a_wrong', 'Archived', { validUntil: '2026-06-01' });
  obj('a_sample', 'Confirmed', { sample: true });
  obj('f_new', 'Confirmed', { assumption: false });
  obj('f_plain', 'Confirmed', { assumption: false });
  run('INSERT INTO context_object_versions (object_id,version,user_id,workspace_id,type,title,content,created_at) VALUES (?,?,?,?,?,?,?,?)', 'a_work', 1, U, 'w1', 'Fact', 'پیام‌رسان', 'نسخهٔ اول', '2026-02-01T08:00:00Z');
  run('INSERT INTO context_object_versions (object_id,version,user_id,workspace_id,type,title,content,created_at) VALUES (?,?,?,?,?,?,?,?)', 'a_work', 2, U, 'w1', 'Fact', 'پیام‌رسان', 'مشتری‌ها پیام‌رسان را از ایمیل بیشتر می‌خوانند.', '2026-03-01T08:00:00Z');
  run('INSERT INTO context_changes (id,user_id,workspace_id,object_id,from_version,to_version,kind,actor,actor_label,reason,before,after,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', 'ch1', U, 'w1', 'a_work', 0, 1, 'created', 'user', null, null, null, JSON.stringify({ content: 'نسخهٔ اول' }), '2026-02-01T08:00:00Z');
  run('INSERT INTO context_changes (id,user_id,workspace_id,object_id,from_version,to_version,kind,actor,actor_label,reason,before,after,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', 'ch2', U, 'w1', 'a_work', 1, 2, 'edited', 'user', null, 'دقیق‌تر شد', JSON.stringify({ content: 'نسخهٔ اول' }), JSON.stringify({ content: 'مشتری‌ها پیام‌رسان را از ایمیل بیشتر می‌خوانند.' }), '2026-03-01T08:00:00Z');
  run('INSERT INTO context_changes (id,user_id,workspace_id,object_id,from_version,to_version,kind,actor,actor_label,reason,before,after,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', 'ch3', U, 'w1', 'f_plain', 0, 1, 'created', 'user', null, null, null, null, '2026-02-01T08:00:00Z');
  run('INSERT INTO deliverables (id,user_id,workspace_id,data,created_at) VALUES (?,?,?,?,?)', 'd1', U, 'w1', JSON.stringify(del('d1', [['a_work', 2], ['f_plain', 1]])), '2026-03-02T00:00:00Z');
  run('INSERT INTO canvas_view_items (user_id,workspace_id,view,item_ref,lane,rank,x,y) VALUES (?,?,?,?,?,?,?,?)', U, 'w1', 'free', 'obj:a_work', null, null, 10, 20);
  run('INSERT INTO intelligence_embeddings (workspace_id,user_id,item_kind,item_id,chunk_index,text_hash,model_key,dims,vector,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', 'w1', U, 'object', 'a_work', 0, 'h', 'm', 2, Buffer.from(new Float32Array([1, 2]).buffer), '2026-03-01T00:00:00Z');
}

/** what migration 34 must have made of seed33, on any engine */
function checkMoved(db: SqlDatabase) {
  const repo = new Repo(db);
  const s = { userId: U, workspaceId: 'w1' };
  assert.deepEqual(repo.listObjects(s).map((o) => o.id).sort(), ['f_new', 'f_plain'], '«حقیقت» holds no assumption; the plain facts stay');
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM context_objects WHERE assumption = 1').get() as { n: number }).n, 0);
  const all = repo.listThoughts(s, { includeResolved: true });
  const th = (id: string) => all.find((t) => t.id === id)!;
  assert.equal(all.some((t) => t.id === 'a_sample'), false, 'an example Mabda wrote is not hers: removed, not moved');
  const w = th('a_work');
  assert.deepEqual([w.kind, w.status, w.nodeId, w.reviewBy, w.version, !!w.workingSince], ['assumption', 'open', 'social', '2026-12-01', 2, true], 'same id, section, date, version; worked on');
  assert.equal(w.text, assumptionText('پیام‌رسان', 'مشتری‌ها پیام‌رسان را از ایمیل بیشتر می‌خوانند.'));
  assert.ok(th('a_review').workingSince && th('a_review').status === 'open', 'Needs Review → still worked on');
  assert.deepEqual([th('a_prop').status, th('a_prop').workingSince], ['open', undefined], 'Proposed → raw: she never chose to work on it');
  assert.deepEqual([th('a_right').status, th('a_right').resolvedObjectId], ['resolved', 'f_new'], 'Superseded → it became what replaced it');
  assert.ok(th('a_wrong').status === 'resolved' && th('a_wrong').refutedAt, 'Archived → «غلط بود»');
  // its history in «حقیقت», word for word, and what it was when it left
  const hist = repo.getThoughtHistory(s, 'a_work').entries.filter((e) => e.kind === 'truth_history').map((e) => e.details.change!);
  assert.deepEqual(hist.slice(0, 2).map((c) => [c.kind, c.fromVersion, c.toVersion, c.reason]), [['created', 0, 1, undefined], ['edited', 1, 2, 'دقیق‌تر شد']]);
  const last = hist.at(-1)!;
  assert.equal(last.kind, 'moved_to_thinking');
  assert.deepEqual((last.before as { facets?: string[] }).facets, ['بازاریابی'], 'a field a thought has no place for is kept in the snapshot');
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM context_changes WHERE object_id = 'a_work'").get() as { n: number }).n, 0, 'nothing told twice');
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM context_changes WHERE object_id = 'f_plain'").get() as { n: number }).n, 1, 'a fact keeps its history');
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM context_object_versions WHERE object_id = 'a_work'").get() as { n: number }).n, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM canvas_view_items WHERE item_ref = 'obj:a_work'").get() as { n: number }).n, 0, 'derived rows go');
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM intelligence_embeddings WHERE item_id = 'a_work'").get() as { n: number }).n, 0);
  // the raw thought it was made from stays, linked as its parent; the output keeps its link and is current
  assert.deepEqual([th('th_raw').status, th('th_raw').resolvedObjectId], ['resolved', undefined]);
  assert.deepEqual(repo.listThoughtParents(s, 'a_prop'), ['th_raw']);
  assert.deepEqual(repo.listDeliverables(s)[0].usedContext.map((u) => u.id), ['a_work', 'f_plain']);
  assert.deepEqual(repo.computeStale(s), [], 'the output that carried it still points at it, at the same version');
  repo.reviseThought(s, 'a_work', 'متن تازهٔ فرض');
  assert.equal(repo.computeStale(s).length, 1, 'and goes «قدیمی» when it changes');
  assert.deepEqual(moveAssumptionsToThinking(db), { moved: 0, removedSamples: 0 }, 'a second run finds nothing');
}

test('migration 34 on SQLite: every assumption of «حقیقت» becomes a thought of «فکر» with its id, text, section, date, state, history and lineage; nothing lost', () => {
  const db = SqliteDatabase.open(':memory:');
  seed33(db);
  assert.deepEqual(migrate(db, 34), [34]);
  migrate(db); // read by today's code, as an upgraded install is
  checkMoved(db);
});

test('migration 34 on Postgres: the same move, the same result', pgOnly, () => {
  const db = new PostgresDatabase(PG!, { schema: `a_${crypto.randomBytes(5).toString('hex')}` });
  try {
    seed33(db);
    assert.deepEqual(migrate(db, 34), [34]);
    migrate(db);
    checkMoved(db);
  } finally { db.close(); }
});

test('a database dump written before 34 loads into a new database and its assumptions move too (the way back from a backup)', () => {
  const old = SqliteDatabase.open(':memory:');
  seed33(old);
  const rows: Array<{ t: string; r: Record<string, unknown> }> = [];
  for (const t of old.tables().filter((x) => x !== 'schema_migrations')) for (const r of old.prepare(`SELECT * FROM "${t}"`).all() as Array<Record<string, unknown>>) rows.push({ t, r });
  const db = SqliteDatabase.open(':memory:');
  migrate(db);
  loadRows(db, rows, 33);
  checkMoved(db);
});

test('workspace backup made before 34: restoring it brings its assumptions into «فکر», never back into «حقیقت»; a new backup round-trips the new shape', () => {
  const old = new Database(':memory:');
  seed33(old as unknown as SqlDatabase);
  // a backup as an old Mabda wrote it: the same tables, schemaVersion 33
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  for (const t of ['context_objects', 'context_object_versions', 'context_changes', 'notes', 'thoughts', 'deliverables', 'canvas_view_items', 'tree_nodes']) tables[t] = old.prepare(`SELECT * FROM "${t}" WHERE workspace_id = 'w1'`).all().map((r: any) => { const { user_id: _u, workspace_id: _w, ...rest } = r; return rest; });
  const backup = { format: 'mabda.workspace-backup', version: 1, schemaVersion: 33, exportedAt: NOW.toISOString(), workspace: ws('w1'), weeklyReview: null, tables };
  const { repo } = fresh();
  const restored = restoreWorkspace(repo, 'u-2', backup, NOW);
  const s = { userId: 'u-2', workspaceId: restored.id };
  assert.equal(repo.listObjects(s).filter((o) => o.assumption).length, 0, 'no assumption back in «حقیقت»');
  const work = repo.listThoughts(s).find((t) => t.kind === 'assumption' && t.workingSince && t.nodeId === 'social');
  assert.ok(work && work.reviewBy === '2026-12-01', 'the one she worked on is worked on, with its date');
  assert.equal(repo.computeStale(s).length, 0, 'its output still points at it');
  // and today's backup carries the new shape whole
  const again = exportWorkspace(repo, s, NOW);
  assert.ok(again.schemaVersion >= 34);
  const back = restoreWorkspace(repo, 'u-3', again, NOW);
  const s3 = { userId: 'u-3', workspaceId: back.id };
  const w3 = repo.listThoughts(s3).find((t) => t.kind === 'assumption' && t.workingSince && t.nodeId === 'social')!;
  assert.deepEqual([w3.reviewBy, w3.version], ['2026-12-01', 2]);
});

// ── a minimal server, for the routes ────────────────────────────────────────────────────────────────────────────────
async function boot() {
  const db = openDatabase(':memory:');
  const cfg = loadModelsConfig();
  const p = new MockProvider(() => ({ blocks: [] }));
  const sessions = new SessionResolver({ managedEnabled: false, cfg, factory: () => p });
  const service = new AiService({ sessions, cfg });
  const { app } = createApp(db, { sessions, service });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const user = 'local'; // no accounts configured: every request is this device's one person (server/auth/http.ts)
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-mabda-user': user }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  return { repo: new Repo(db), user, call, close: () => server.close() };
}
