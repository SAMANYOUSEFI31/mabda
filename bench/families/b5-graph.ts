/**
 * B5 — the tree and the decision graph: layers with cycles, order of what waits for what, who rests on whom, inheritance down
 * the tree and «کنار گذاشتن» (overrides). Properties are checked on many random graphs (a fixed seed: the run is repeatable),
 * plus the boundaries: 0, 1, a self-loop, a long chain (no stack overflow), a cycle.
 */
import { aspect, rng, type FamilyResult } from '../lib';
import { layersOf, stronglyConnected } from '../../src/core/graphAlgo';
import { planDecisions, dependentsOf } from '../../src/core/decisionGraph';
import { effectiveObjects } from '../../src/core/effectiveContext';
import type { ContextObject, ContextRelationship, TreeNode } from '../../src/types';

const o = (id: string, nodeId = 'n', extra: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', nodeId, type: 'Decision', title: id, content: id, status: 'Proposed', provenance: 'user', version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...extra } as unknown as ContextObject);
const dep = (s: string, t: string): ContextRelationship => ({ id: `${s}>${t}`, sourceId: s, targetId: t, type: 'depends_on', createdAt: '' } as ContextRelationship);

export function runB5(): FamilyResult {
  const lay = aspect('لایه‌ها با چرخه (ویژگی روی ۳۰۰ گراف تصادفی)');
  const r = rng(7);
  for (let g = 0; g < 300; g++) {
    const n = 1 + Math.floor(r() * 30);
    const ids = Array.from({ length: n }, (_, i) => `v${i}`);
    const out = new Map<string, string[]>();
    for (const v of ids) out.set(v, ids.filter(() => r() < 0.08));
    const L = layersOf(ids, out);
    const comp = new Map<string, number>();
    stronglyConnected(ids, out).forEach((c, i) => c.forEach((v) => comp.set(v, i)));
    let ok = ids.every((v) => L.has(v));
    for (const [v, ws] of out) for (const w of ws) {
      if (comp.get(v) === comp.get(w)) ok &&= L.get(v) === L.get(w);
      else ok &&= L.get(v)! < L.get(w)!;
    }
    lay.add(`graph ${g}`, ok ? 'right' : 'false');
  }
  const plan = aspect('ترتیب تصمیم‌ها و مرزها');
  const tryPlan = (name: string, objs: ContextObject[], rels: ContextRelationship[], check: (p: ReturnType<typeof planDecisions>) => boolean) => {
    try { plan.add(name, check(planDecisions(objs, rels)) ? 'right' : 'false'); } catch (e) { plan.add(name, 'false', String(e).slice(0, 80)); }
  };
  tryPlan('empty', [], [], (p) => p.layers.length === 0);
  tryPlan('self-loop', [o('a')], [dep('a', 'a')], (p) => p.groups.length === 1);
  tryPlan('cycle of 3', [o('a'), o('b'), o('c')], [dep('a', 'b'), dep('b', 'c'), dep('c', 'a')], (p) => p.groups.length === 1 && p.groups[0].length === 3);
  tryPlan('blocked by unconfirmed', [o('a'), o('b')], [dep('a', 'b')], (p) => p.layers[1]?.[0].state === 'blocked' && p.layers[0][0].state === 'ready');
  const chain = Array.from({ length: 20000 }, (_, i) => o(`c${i}`));
  tryPlan('chain of 20000 (no stack overflow)', chain, chain.slice(1).map((x, i) => dep(x.id, chain[i].id)), (p) => p.layers.length === 20000);
  const d = dependentsOf('a', [dep('b', 'a'), dep('c', 'b'), dep('a', 'c')]);
  plan.add('dependents in a cycle never include itself', JSON.stringify(d) === JSON.stringify(['b', 'c']) ? 'right' : 'false', JSON.stringify(d));

  const inh = aspect('ارث‌بری و کنار گذاشتن');
  const nodes: TreeNode[] = [{ id: 'root', label: 'ریشه', description: '' }, { id: 'kid', label: 'فرزند', parentId: 'root', description: '' }, { id: 'other', label: 'دیگر', description: '' }];
  const now = '2026-06-01T00:00:00Z';
  const parentRule = o('p', 'root', { type: 'Fact', status: 'Confirmed' });
  const redLine = o('r', 'root', { type: 'Constraint', status: 'Confirmed' });
  const kidOverride = o('k', 'kid', { type: 'Fact', status: 'Confirmed' });
  const expired = o('e', 'root', { type: 'Fact', status: 'Confirmed', validUntil: '2026-01-01' } as Partial<ContextObject>);
  const ids = (nodeId: string, objs: ContextObject[], rels: ContextRelationship[] = []) => effectiveObjects(nodeId, objs, nodes, rels, now).map((x) => x.id).sort().join(',');
  inh.add('child inherits a parent fact', ids('kid', [parentRule]) === 'p' ? 'right' : 'false');
  inh.add('a fact does not reach another branch', ids('other', [parentRule]) === '' ? 'right' : 'false');
  inh.add('a red line reaches everywhere', ids('other', [redLine]) === 'r' ? 'right' : 'false');
  const ov = { id: 'ov', sourceId: 'k', targetId: 'p', type: 'overrides', createdAt: '' } as ContextRelationship;
  inh.add('an override switches the parent item off below', ids('kid', [parentRule, kidOverride], [ov]) === 'k' ? 'right' : 'false');
  inh.add('the override does not reach the parent itself', ids('root', [parentRule, kidOverride], [ov]) === 'p' ? 'right' : 'false');
  const bad = { id: 'bad', sourceId: 'p', targetId: 'k', type: 'overrides', createdAt: '' } as ContextRelationship;
  inh.add('an upward override is ignored', ids('kid', [parentRule, kidOverride], [bad]) === 'k,p' ? 'right' : 'false');
  inh.add('expired knowledge is not in force', ids('kid', [expired]) === '' ? 'right' : 'false');
  return { code: 'B5', name: 'درخت، ارث‌بری و گراف تصمیم', aspects: [lay, plan, inh] };
}
