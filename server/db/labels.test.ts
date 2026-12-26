/** «بخش و برچسب» across the product (decisions §۱۰۵): stored, carried along and kept; an output sorts itself from its request. */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { migrate } from './migrations.ts';
import { Repo } from './repo.ts';
import { exportWorkspace, restoreWorkspace } from './workspaceBackup.ts';
import { buildContextPack } from '../../src/core/contextPack.ts';
import { withAssumptions } from '../../src/core/assumptions.ts';
import { outputPlace } from '../../src/core/outputPlace.ts';
import type { GeneratedDeliverable, Workspace } from '../../src/types/index.ts';

const U = 'u';
const ws = (id: string): Workspace => ({ id, name: id, slug: id, description: '', todayChatCount: 0, createdAt: '2026-01-01T00:00:00Z' });
const fresh = () => { const db = new Database(':memory:'); migrate(db); const repo = new Repo(db); repo.saveWorkspace(U, ws('w1')); const s = { userId: U, workspaceId: 'w1' }; return { db, repo, s, nodeId: repo.listNodes(s)[0].id }; };
const out = (id: string, p: Partial<GeneratedDeliverable> = {}): GeneratedDeliverable => ({ id, workspaceId: 'w1', workstreamId: 'external', deliverableId: id, title: id, content: 'متن', executionMode: 'auto', usedContext: [], rebuildCount: 0, createdAt: '2026-02-01T00:00:00Z', ...p });

test('migration 40 adds the column and touches no thought', () => {
  const db = new Database(':memory:'); migrate(db, 39);
  const repo = new Repo(db); repo.saveWorkspace(U, ws('w1'));
  const s = { userId: U, workspaceId: 'w1' };
  const t = repo.insertThought(s, { nodeId: repo.listNodes(s)[0].id, kind: 'idea', text: 'پیش از برچسب' });
  assert.deepEqual(migrate(db), [40]);
  assert.deepEqual(repo.getThought(s, t.id), t);
});

test('a thought keeps its labels: a caller that does not name them never clears them, and they are no new wording', () => {
  const { repo, s, nodeId } = fresh();
  const t = repo.insertThought(s, { nodeId, kind: 'idea', text: 'عیدی کتاب بدهیم' });
  const r = repo.reviseThought(s, t.id, t.text, { facets: ['نوروز', ' نوروز ', 'هدیه'] });
  assert.deepEqual(r.thought.facets, ['نوروز', 'هدیه']);
  assert.deepEqual([r.thought.version, r.revisions.length], [undefined, 0]);
  assert.deepEqual(repo.reviseThought(s, t.id, 'عیدی، کتاب شعر بدهیم').thought.facets, ['نوروز', 'هدیه']);
  assert.equal(repo.reviseThought(s, t.id, 'عیدی، کتاب شعر بدهیم', { facets: [] }).thought.facets, undefined);
});

test('a working assumption: its labels choose it for a pack, and go with it when it turns out right', () => {
  const { repo, s, nodeId } = fresh();
  const t = repo.insertThought(s, { nodeId, kind: 'assumption', text: 'مهمان‌ها بیشتر عصر می‌آیند', working: true });
  repo.reviseThought(s, t.id, t.text, { facets: ['نوروز'] });
  const count = (facets: string[]) => buildContextPack({ packId: 'p', workspaceName: 'x', nodes: repo.listNodes(s), objects: withAssumptions(repo.listObjects(s), repo.listThoughts(s)), facets, statuses: [], includeAssumptions: true }).counts.assumptions;
  assert.deepEqual([count(['نوروز']), count(['سفر']), count([])], [1, 0, 1]);
  assert.deepEqual(repo.reviewAssumption(s, t.id, { verdict: 'right' }).object?.facets, ['نوروز']);
});

test('an output knows what its request was for, from the record itself: never stored with it, never from what a client says', () => {
  const { db, repo, s, nodeId } = fresh();
  const pack = (id: string, scopeNodeIds: string[], facets?: string[]) => repo.savePack(s, { title: id, refs: [], tokens: 1, request: { kind: 'question', request: 'متن', scopeNodeIds, ...(facets ? { facets } : {}) } }, id);
  pack('p1', [nodeId], ['نوروز']); pack('p2', []);
  const saved = repo.saveDeliverable(s, out('d1', { sourcePackId: 'p1', madeFrom: { nodeIds: ['دروغ'] } }));
  assert.deepEqual(saved.madeFrom, { nodeIds: [nodeId], facets: ['نوروز'] }, 'the answer of the save already says it');
  assert.ok(!(db.prepare("SELECT data FROM deliverables WHERE id = 'd1'").get() as { data: string }).data.includes('madeFrom'));
  repo.saveDeliverable(s, out('d2', { sourcePackId: 'p2' }));
  repo.saveDeliverable(s, out('d3', { madeFrom: { nodeIds: [nodeId] } }));
  const kind = Object.fromEntries(repo.listDeliverables(s).map((d) => [d.id, outputPlace(d, [], repo.listNodes(s)).kind]));
  assert.deepEqual(kind, { d1: 'sections', d2: 'whole', d3: 'none' });
});

test('her own «بخش و برچسب» on an output is cleaned, and a full backup brings it back on the new sections', () => {
  const { repo, s, nodeId } = fresh();
  const mine = repo.createNode(s, { label: 'مهمانی', parentId: nodeId });
  repo.saveDeliverable(s, out('d1', { nodeIds: [mine.id, mine.id], facets: [' نوروز ', 'نوروز'] }));
  const d = repo.getDeliverable(s, 'd1')!;
  assert.deepEqual([d.nodeIds, d.facets], [[mine.id], ['نوروز']]);
  const t = repo.insertThought(s, { nodeId: mine.id, kind: 'idea', text: 'سبزه' });
  repo.reviseThought(s, t.id, t.text, { facets: ['نوروز'] });
  const s2 = { userId: U, workspaceId: restoreWorkspace(repo, U, JSON.parse(JSON.stringify(exportWorkspace(repo, s)))).id };
  assert.deepEqual(repo.listThoughts(s2).map((x) => x.facets), [['نوروز']]);
  const [d2] = repo.listDeliverables(s2);
  assert.equal(repo.listNodes(s2).find((x) => x.id === d2.nodeIds?.[0])?.label, 'مهمانی');
});
