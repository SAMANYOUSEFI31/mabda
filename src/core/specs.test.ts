import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WORKSTREAM_SPECS, currentSpecIds, enabledBuiltInSpecs, starterSpecIds } from './specs';
import { ALL_START_TEMPLATES } from './spaceTemplates';

test('workstream library: absent enabledSpecIds = every built-in (old workspaces unchanged); a list picks; an empty list shows none', () => {
  assert.equal(enabledBuiltInSpecs({}).length, WORKSTREAM_SPECS.length);
  assert.equal(enabledBuiltInSpecs(undefined).length, WORKSTREAM_SPECS.length);
  assert.deepEqual(enabledBuiltInSpecs({ enabledSpecIds: [WORKSTREAM_SPECS[1].id] }).map((s) => s.id), [WORKSTREAM_SPECS[1].id]);
  assert.deepEqual(enabledBuiltInSpecs({ enabledSpecIds: [] }), []);
  assert.deepEqual(currentSpecIds({}), WORKSTREAM_SPECS.map((s) => s.id), 'what «all» means once a workspace starts choosing');
  assert.deepEqual(currentSpecIds({ enabledSpecIds: ['unknown'] }), []);
});

import { LIBRARY, LEGACY_SPEC_IDS, DEFAULT_TREE_NODES, specFits, startTemplateFor } from './specs';
import { templateTree } from './startTemplate';
import { topologicalOrder } from './specGraph';

test('library: the three originals + seven general frameworks, each naming its public source; a workspace that never chose still sees only the originals', () => {
  assert.equal(LIBRARY.length, 13);
  assert.deepEqual(LEGACY_SPEC_IDS.filter((id) => LIBRARY.some((s) => s.id === id)), LEGACY_SPEC_IDS);
  assert.deepEqual(enabledBuiltInSpecs({}).map((s) => s.id), LEGACY_SPEC_IDS, 'old workspaces: unchanged');
  assert.deepEqual(enabledBuiltInSpecs({ enabledSpecIds: ['lib_icp', 'lib_offer'] }).map((s) => s.id), ['lib_icp', 'lib_offer']);
  const added = LIBRARY.filter((s) => !LEGACY_SPEC_IDS.includes(s.id) && !s.purposes);
  assert.equal(added.length, 7);
  assert.deepEqual(added.map((s) => s.id).sort(), ['lib_brand_voice', 'lib_content_pillars', 'lib_icp', 'lib_launch_plan', 'lib_offer', 'lib_sales_page', 'lib_support_policy']);
});

test('every library workstream is well-formed: a source, real tree nodes, required items, deliverables in a cycle-free order, unique ids', () => {
  assert.equal(new Set(LIBRARY.map((s) => s.id)).size, LIBRARY.length);
  for (const s of LIBRARY.filter((x) => x.id.startsWith('lib_'))) {
    const nodeIds = new Set((s.purposes ? templateTree(startTemplateFor(s.purposes[0])) : DEFAULT_TREE_NODES).map((n) => n.id));
    assert.ok(s.reference && s.reference.length > 10, `${s.id} names its source`);
    assert.ok(s.requiredContext.length >= 3 && s.deliverables.length >= 2, s.id);
    for (const c of [...s.requiredContext, ...s.suggestedContext]) assert.ok(nodeIds.has(c.nodeId), `${s.id}/${c.key} → ${c.nodeId}`);
    assert.equal(new Set([...s.requiredContext, ...s.suggestedContext].map((c) => c.key)).size, s.requiredContext.length + s.suggestedContext.length, `${s.id}: unique keys`);
    assert.equal(topologicalOrder(s.deliverables).length, s.deliverables.length);
    assert.ok(s.deliverables.every((d) => d.acceptanceCriteria.length >= 1 && (d.dependsOn ?? []).every((x) => s.deliverables.some((y) => y.id === x))));
  }
  assert.equal(new Set(LIBRARY.flatMap((s) => s.deliverables.map((d) => d.id))).size, LIBRARY.flatMap((s) => s.deliverables).length, 'deliverable ids are unique across the library');
});

test('a space starts with workstreams written for its kind: a personal space never with selling (audience.md)', () => {
  const personal = enabledBuiltInSpecs({ purpose: 'personal' }).map((s) => s.id);
  assert.deepEqual(personal, ['lib_health_brief', 'lib_trip_plan']);
  assert.deepEqual(enabledBuiltInSpecs({ purpose: 'project' }).map((s) => s.id), ['lib_project_brief']);
  assert.deepEqual(enabledBuiltInSpecs({ purpose: 'other' }), []);
  assert.deepEqual(enabledBuiltInSpecs({ purpose: 'work' }).map((s) => s.id), LEGACY_SPEC_IDS);
  assert.ok(!specFits(LIBRARY.find((s) => s.id === 'instagram_foundation')!, 'personal'));
  assert.deepEqual(enabledBuiltInSpecs({ purpose: 'personal', enabledSpecIds: ['lib_icp'] }).map((s) => s.id), ['lib_icp'], 'a choice still wins');
});

test('a new space is created with the workstreams for its kind', () => {
  assert.deepEqual(starterSpecIds('project'), ['lib_project_brief']);
  assert.deepEqual(starterSpecIds('personal'), ['lib_health_brief', 'lib_trip_plan']);
  assert.deepEqual(starterSpecIds('work'), []);
  assert.deepEqual(starterSpecIds('other'), []);
});

test('a personal or project space that never chose falls back only to workstreams written for it, never to a work one (UX-02)', () => {
  for (const purpose of ['personal', 'project'] as const) {
    const specs = enabledBuiltInSpecs({ purpose });
    assert.ok(specs.length > 0);
    assert.ok(specs.every((s) => s.purposes?.includes(purpose)), `${purpose}: ${specs.map((s) => s.id).join(',')}`);
  }
  assert.deepEqual(enabledBuiltInSpecs({ purpose: 'other' }), []);
});

test('the start trees are the first words a new space shows: none of the banned words (a Constraint is only «خط قرمز»)', () => {
  // language.test.ts reads the screens (.tsx); the start trees are text in src/core, shown as section names and their hints
  const BANNED = (JSON.parse(readFileSync('src/ui/bannedWords.json', 'utf8')) as Array<{ pattern: string; flags: string; word: string; say: string }>).map((w) => ({ re: new RegExp(w.pattern, w.flags), word: w.word, say: w.say }));
  const texts = (['personal', 'work', 'project', 'other'] as const).flatMap((p) => {
    const walk = (nodes: Array<{ label: string; description?: string; children?: unknown[] }>): string[] =>
      nodes.flatMap((n) => [n.label, n.description ?? '', ...walk((n.children ?? []) as typeof nodes)]);
    return walk(startTemplateFor(p).nodes);
  });
  assert.ok(texts.length > 10);
  const bad = texts.flatMap((t) => BANNED.filter((b) => b.re.test(t)).map((b) => `«${t}»: «${b.word}» → ${b.say}`));
  assert.deepEqual(bad, []);
});

test('a new space starts only with the workstreams its own tree can answer', () => {
  const keys = (id: string) => templateTree(ALL_START_TEMPLATES.find((t) => t.id === id)!).map((n) => n.id);
  assert.deepEqual(starterSpecIds('personal', keys('personal')).sort(), ['lib_health_brief', 'lib_trip_plan']);
  assert.deepEqual(starterSpecIds('personal', keys('health')), ['lib_health_brief']);
  assert.deepEqual(starterSpecIds('personal', keys('money')), [], 'the money space is not given a health brief or a trip plan');
  assert.deepEqual(starterSpecIds('project', keys('project')), ['lib_project_brief']);
  assert.deepEqual(starterSpecIds('work', keys('services')), []);
});

test('every gap a workstream asks for is NAMED, not a kind of thing: two words at least (a title match is proof only then)', async () => {
  // fillsItem matches an unbound truth to a gap by the same title. «بودجه» or «قیمت» names a kind of thing, and a space holds
  // several («بودجهٔ خانه» titled «بودجه» filled a trip's «بودجه»); «بودجهٔ سفر» names one (1405/09/13, docs/current/engineering/engines.md row 20)
  const { LIBRARY_SPECS } = await import('./specLibrary');
  const one = [...WORKSTREAM_SPECS, ...LIBRARY_SPECS].flatMap((s) => [...s.requiredContext, ...s.suggestedContext].filter((r) => r.label.trim().split(/\s+/).length < 2).map((r) => `${s.id}:${r.key} «${r.label}»`));
  assert.deepEqual(one, []);
});

test('§۱۱۰: what a built-in workflow lacks is asked as a question to HER, in «تو», with no «ما / شما» and no phrase that reads as a claim', async () => {
  const { LIBRARY_SPECS } = await import('./specLibrary');
  const bad = [...WORKSTREAM_SPECS, ...LIBRARY_SPECS].flatMap((s) => [...s.requiredContext, ...s.suggestedContext, ...s.optionalContext]
    .filter((r) => !/؟/.test(r.description) || /(^|\s)(ما|شما)(\s|$)|می‌(کنیم|دهیم|گوییم|نویسیم)|عدم|ارائه/.test(r.description))
    .map((r) => `${s.id}:${r.key} «${r.description}»`));
  assert.deepEqual(bad, []);
});
