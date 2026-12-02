import test from 'node:test';
import assert from 'node:assert/strict';
import { quickStartQuestions, quickStartSummary } from './quickStartSummary';
import { startTemplateFor } from './specs';
import { templateTree } from './startTemplate';
import { ALL_START_TEMPLATES } from './spaceTemplates';

const nodes = [{ id: 'a', label: 'الف' }, { id: 'b', label: 'ب' }];
test('quickStartSummary: per node, how many are approved and how many wait; tree order; totals', () => {
  const s = quickStartSummary([{ nodeId: 'b', status: 'Confirmed' }, { nodeId: 'a', status: 'Proposed' }, { nodeId: 'a', status: 'Confirmed' }, { nodeId: 'a', status: 'Proposed' }], nodes);
  assert.deepEqual(s.rows, [{ nodeId: 'a', label: 'الف', confirmed: 1, proposed: 2 }, { nodeId: 'b', label: 'ب', confirmed: 1, proposed: 0 }]);
  assert.deepEqual([s.confirmed, s.proposed], [2, 2]);
  assert.deepEqual(quickStartSummary([], nodes), { rows: [], confirmed: 0, proposed: 0 });
});

test('quick start asks what fits the space: never about customers in a personal or project space; every answer lands in a branch that space starts with (FLOW-02)', () => {
  for (const purpose of ['personal', 'project', 'other', 'work'] as const) {
    const tree = templateTree(startTemplateFor(purpose));
    const qs = quickStartQuestions(purpose, tree, tree[0].id);
    const branches = new Set(tree.map((n) => n.id));
    assert.ok(qs.length >= 3);
    for (const q of qs) assert.ok(branches.has(q.nodeId), `${purpose}: ${q.nodeId}`);
    if (purpose !== 'work') assert.ok(qs.every((q) => !/مشتری|کسب‌وکار|بازار/.test(q.label + q.title)), purpose);
  }
});

test('the questions follow the TREE: a personal space from another template is not asked about health, every answer lands in a section it has', () => {
  for (const t of ALL_START_TEMPLATES) {
    const tree = templateTree(t);
    const ids = new Set(tree.map((n) => n.id));
    for (const purpose of ['personal', 'project', 'work', 'other'] as const) {
      const qs = quickStartQuestions(purpose, tree, tree[0].id);
      assert.ok(qs.length >= 3, `${t.id}/${purpose}`);
      for (const q of qs) assert.ok(ids.has(q.nodeId), `${t.id}/${purpose}: ${q.nodeId}`);
    }
  }
  const money = templateTree(ALL_START_TEMPLATES.find((t) => t.id === 'money')!);
  assert.ok(quickStartQuestions('personal', money, money[0].id).every((q) => !/سلامت/.test(q.label + q.title)), 'the user\'s report: money space asked about health');
});
