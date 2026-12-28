/**
 * Where an item applies (decisions §۱۲۸): one rule for every kind (its section and the sub-sections, or everywhere), an exception that
 * only an APPROVED item can make, and words that never say «this section only» of something that reaches further.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ContextObject, ContextRelationship, ContextType, TreeNode } from '../types';
import { effectiveFor, exceptionsOf, inForce, waitingExceptions } from './effectiveContext';
import { governingRedLines } from './governingRedLines';
import { governanceOf } from './coGoverning';
import { detectContradictions } from './contextEngine';
import { influenceOf } from './influence';
import { reachSaid } from './packScope';
import { saidText } from './said';
import { REACH_RULE, buildAiRequest } from './aiRequest';
import { connectOptions } from './connectRules';
import { contextDoc } from './contextMarkdown';
import { buildContextPack } from './contextPack';

const NOW = '2026-12-27T00:00:00.000Z';
const nodes: TreeNode[] = [
  { id: 'sales', label: 'فروش', order: 0 }, { id: 'bulk', label: 'عمده', parentId: 'sales', order: 0 }, { id: 'bulk2', label: 'همکار', parentId: 'bulk', order: 0 },
  { id: 'shop', label: 'مغازه', parentId: 'sales', order: 1 }, { id: 'team', label: 'تیم', order: 1 },
] as TreeNode[];
const o = (id: string, type: ContextType, nodeId: string, x: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type, status: 'Confirmed', provenance: 'User Input', title: id, content: id, nodeId, version: 1, createdAt: '2026-01-01', updatedAt: '2026-01-01', ...x });
const line = o('line', 'Constraint', 'sales', { reach: 'position', title: 'بدون تخفیف', content: 'تخفیف نمی‌دهیم.' });
const rels: ContextRelationship[] = [{ id: 'r', type: 'overrides', sourceId: 'deal', targetId: 'line', createdAt: NOW } as ContextRelationship];
const deal = (x: Partial<ContextObject> = {}) => o('deal', 'Decision', 'bulk', { title: 'تخفیف عمده', content: 'تخفیف می‌دهیم.', ...x });
const linesAt = (node: string, by: ContextObject) => governingRedLines([node], [line, by], nodes, rels, NOW).map((i) => i.object.id);

test('every kind reaches its section and the sub-sections, new ones too; never a parent or a sibling', () => {
  for (const type of ['Fact', 'Observation', 'Decision', 'Principle', 'Constraint'] as const) {
    const x = o('x', type, 'bulk', { reach: 'position' });
    const later = [...nodes, { id: 'new', label: 'تازه', parentId: 'bulk', order: 3 } as TreeNode];
    assert.deepEqual(later.filter((n) => inForce(effectiveFor(n.id, [x], later, [], NOW)).length).map((n) => n.id), ['bulk', 'bulk2', 'new'], type);
  }
});

test('a proposal never switches off a confirmed red line; its approval does; «قدیمی» still does; rejected, replaced, expired or removed does not', () => {
  assert.deepEqual(linesAt('bulk', deal({ status: 'Proposed' })), ['line']);
  assert.deepEqual(linesAt('bulk', deal({ status: 'Confirmed', assumption: true })), ['line']);
  assert.deepEqual(linesAt('bulk', deal()), []);
  assert.deepEqual(linesAt('bulk2', deal()), [], 'and below it');
  assert.deepEqual(linesAt('shop', deal()), ['line'], 'only there');
  assert.deepEqual(linesAt('bulk', deal({ status: 'Confirmed', reviewMark: true })), []);
  for (const gone of [{ status: 'Archived' }, { status: 'Superseded' }, { validUntil: '2026-01-02' }] as Array<Partial<ContextObject>>) assert.deepEqual(linesAt('bulk', deal(gone)), ['line'], JSON.stringify(gone));
  assert.deepEqual(governingRedLines(['bulk'], [line], nodes, rels, NOW).map((i) => i.object.id), ['line'], 'removed');
  assert.deepEqual(waitingExceptions(deal({ status: 'Proposed' }), [line], nodes, rels).map((x) => x.id), ['line']);
  assert.deepEqual(waitingExceptions(deal(), [line], nodes, rels), []);
});

test('warnings read the same rule: another item of the section meets the red line while the exception only waits', () => {
  const other = o('other', 'Decision', 'bulk', { title: 'پیشنهاد نوروز', content: 'تخفیف می‌دهیم.' });
  const meets = (by: ContextObject, x: ContextObject) => governanceOf({ objects: [line, by, x], nodes, relationships: rels, now: NOW })(line, x);
  assert.equal(meets(deal({ status: 'Proposed' }), other), true);
  assert.equal(meets(deal(), other), false);
  const waiting = deal({ status: 'Proposed' });
  assert.equal(meets(waiting, waiting), false, 'the pair she already answered is not asked again');
  assert.equal(detectContradictions([line, waiting, other], { nodes, relationships: rels, now: NOW }).length, 1);
});

test('the sentence names every place it is not applied, and always the sub-sections', () => {
  assert.equal(saidText(reachSaid(line, nodes)), 'در «فروش» و زیربخش‌هایش به کار می‌رود.');
  const off = exceptionsOf(line, [line, deal()], nodes, rels, NOW).map((b) => b.nodeId);
  assert.equal(saidText(reachSaid(line, nodes, off)), 'در «فروش» و زیربخش‌هایش به کار می‌رود، جز در «عمده».');
  assert.equal(saidText(reachSaid({ ...line, reach: 'global' }, nodes, off)), 'همه‌جا به کار می‌رود، جز در «عمده».');
  const inf = influenceOf('line', [line, deal()], nodes, rels, [], NOW)!;
  assert.deepEqual(inf.shapes.scope.nodeIds, ['sales', 'shop']);
  assert.equal(influenceOf('line', [line, deal({ status: 'Proposed' })], nodes, rels, [], NOW)!.shapedBy.exceptions.length, 0);
});

test('a request, a pack and the document carry where a red line applies, and where it was set aside', () => {
  const all = [line, deal(), o('everywhere', 'Constraint', 'team'), o('f', 'Fact', 'shop')];
  const req = (objects: ContextObject[], relationships = rels) => buildAiRequest({ workspaceName: 'x', kind: 'free', request: 'q', objects, nodes, relationships, now: new Date(NOW) } as never).markdown;
  const md = req(all);
  assert.match(md, /id="line@v1"[^>]*except="فروش ‹ عمده"/);
  assert.match(md, /id="everywhere@v1"[^>]*applies="همه‌جا"/);
  assert.doesNotMatch(md, /id="f@v1"[^>]*(applies|except)=/);
  assert.ok(md.includes(REACH_RULE));
  const waits = req([line, deal({ status: 'Proposed' })]);
  assert.match(waits, /id="line@v1"/); assert.doesNotMatch(waits, /id="line@v1"[^>]*except=/);
  const pack = buildContextPack({ workspaceName: 'x', nodes, objects: all, relationships: rels, targetNodeIds: ['sales'], withChildren: true, now: new Date(NOW) } as never).markdown;
  assert.match(pack, /\(در «فروش» و زیربخش‌هایش، جز در «عمده»\)/);
  assert.match(contextDoc({ nodes, objects: all, relationships: rels, now: NOW }).markdown, /خط قرمز، در «فروش» و زیربخش‌هایش، جز در «عمده»،/);
});

test('the canvas offers an exception from a proposal, and says that it waits for its approval (§۱۳۴)', () => {
  const ex = (by: ContextObject) => connectOptions(by, line, nodes, []).find((x) => x.choice === 'exception');
  const waits = ex(deal({ status: 'Proposed' })), holds = ex(deal());
  assert.ok(waits && !waits.blocked && holds && !holds.blocked);
  assert.match(waits.note!, /بعد از تأیید این پیشنهاد/); assert.doesNotMatch(holds.note!, /تأیید/);
});

test('no text of the app says «only this section» of a reach: it always has the sub-sections with it', () => {
  const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(d, e.name)] : []));
  const bad = files('src').flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => /['"`>][^'"`<]*(فقط این بخش(?! و زیربخش)|فقط در همین بخش|فقط (در )?بخش‌های خودش(?! و زیربخش))/.test(l) && !/^\s*(\*|\/\/)/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 120)}`));
  assert.deepEqual(bad, []);
});
