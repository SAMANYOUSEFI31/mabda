import test from 'node:test';
import assert from 'node:assert/strict';
import { readSets, readTogether } from './readTogether';
import type { ReadInput } from './readTogether';
import type { ContextObject, GeneratedDeliverable, TreeNode } from '../types';
import type { NoteThinkingItem } from './thinkingMarkers';

const node = (id: string, label: string, parentId?: string): TreeNode => ({ id, label, parentId, description: '', order: 0 });
const obj = (id: string, nodeId: string, over: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'user', title: `نام ${id}`, content: `متن ${id}`, nodeId, version: 1, createdAt: '2026-01-01', updatedAt: '2026-01-01', ...over } as ContextObject);
const output = (id: string, over: Partial<GeneratedDeliverable> = {}) => ({ id, workspaceId: 'w', title: `خروجی ${id}`, content: '# تیتر\n\nمتن', usedContext: [], rebuildCount: 0, createdAt: '2026-01-02', ...over }) as unknown as GeneratedDeliverable;
const thought = (id: string, nodeId: string, over: Partial<NoteThinkingItem> = {}): NoteThinkingItem => ({ id, key: id, kind: 'question', text: `فکر ${id}`, line: 0, hash: id, noteId: '', nodeId, ...over });

const T = 'سفر';
const input: ReadInput = {
  nodes: [node('a', 'خانه'), node('a1', 'پول', 'a'), node('b', 'کار')],
  objects: [obj('1', 'a1', { facets: [T] }), obj('2', 'b', { facets: [T] }), obj('3', 'b'), obj('p', 'a', { facets: [T], status: 'Proposed' }), obj('old', 'a', { facets: ['قدیم'], status: 'Superseded' })],
  outputs: [output('o1', { facets: [T], nodeIds: ['a1'] }), output('o2', { archivedAt: '2026-01-03', facets: [T] })],
  thoughts: [thought('t1', 'b', { facets: [T] }), thought('t2', 'a1', { kind: null })],
};
const extra = { day: () => '۱ دی', stale: new Set(['o1']) };

test('§۱۳۳ a label gathers across the sections: the settled, the outputs, then what is open, in that order', () => {
  const d = readTogether({ label: T }, { ...input, ...extra });
  assert.deepEqual([d.basis.map((o) => o.id), d.outputs.map((o) => o.id), d.thoughts.map((t) => t.id)], [['1', '2'], ['o1'], ['t1']]);
  assert.deepEqual(d.outline.filter((i) => i.level === 1).map((i) => i.text), ['مبنا', 'خروجی‌ها', 'فکرهای باز']);
  assert.match(d.text, /؛ قدیمی شده_/);
});

test('§۱۳۳ what is not approved never stands in the settled text; a suggestion is counted, not printed', () => {
  const d = readTogether({ label: T }, { ...input, ...extra });
  assert.ok(!d.page.includes('فکر t1'));
  assert.ok(d.text.indexOf('(تأییدنشده)') < d.text.indexOf('فکر t1'));
  assert.ok(!d.text.includes('نام p')); assert.equal(d.waiting, 1);
});

test('§۱۳۳ a section takes its sub-sections with it, and nothing of another section', () => {
  const d = readTogether({ nodeId: 'a' }, { ...input, ...extra });
  assert.deepEqual([d.basis.map((o) => o.id), d.outputs.map((o) => o.id), d.thoughts.map((t) => t.id)], [['1'], ['o1'], ['t2']]);
});

test('§۱۳۳ every heading of the settled text is in the outline, in the same order and at the same depth', () => {
  const d = readTogether({ label: T }, { ...input, ...extra });
  const heads = [...d.page.matchAll(/^(#+) (.*)$/gm)].filter((m) => m[2] !== 'تیتر').map((m) => [m[1].length, m[2]]);
  assert.deepEqual(d.outline.filter((i) => i.refId !== 'thoughts').map((i) => [i.level, i.text]), heads);
});

test('§۱۳۳ the sets are the labels that still gather something to read', () => {
  assert.deepEqual(readSets(input), [{ label: T, count: 4 }]);
  assert.equal(readTogether({ nodeId: 'none' }, { ...input, ...extra }).text, '');
});
