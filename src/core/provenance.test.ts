import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { aroundOf } from './around';
import { buildAiRequest } from './aiRequest';
import { EXAMPLE_LABEL, provenanceOf } from './provenance';
import type { ContextObject, ContextProvenance, ObjectSource } from '../types';

const at = '2026-12-27T08:00:00Z';
const obj = (source?: Partial<ObjectSource>, provenance: ContextProvenance = 'User Input') => ({ id: 'o', workspaceId: 'w', type: 'Decision', status: 'Proposed', provenance, title: 'نزدیک مترو', content: '', nodeId: 'n', version: 1, createdAt: at, updatedAt: at, ...(source ? { source: { at, ...source } } : {}) }) as ContextObject;
const from = (o: ContextObject, notes: Parameters<typeof provenanceOf>[0]['notes'] = []) => provenanceOf({ objectId: 'o', objects: [o], relationships: [], notes, deliverables: [] }).links[0]?.text;

test('what came from a thought says so, with or without its row (§۱۲۳)', () => {
  const quote = 'مغازه را کجا بگیریم؟';
  const row = { id: 'r', nodeId: 'n', content: `[تصمیم باز] ${quote}` };
  for (const [o, notes] of [
    [obj({ kind: 'note', thoughtId: 't', noteId: 'r', quote }), [row]],
    [obj({ kind: 'note', thoughtId: 't', noteId: 'r', quote }), []], // the row is gone, the thought is not
    [obj({ kind: 'note', thoughtId: 't', quote }), []],
    [obj({ kind: 'user', thoughtId: 't', quote }), []], // an assumption that was right
    [obj({ kind: 'note', noteId: 'r', quote }), [row]], // from before thoughts had ids
    [obj({ kind: 'note', noteId: 'r', quote }), [{ ...row, content: quote, asThought: true }]],
  ] as Array<[ContextObject, typeof row[]]>) {
    assert.equal(from(o, notes), `از فکری آمد: «${quote}»`);
  }
});

test('what was made here is named: a note, an output, a file she added', () => {
  const note = { id: 'r', nodeId: 'n', content: 'جلسه با کارگاه' };
  assert.match(from(obj({ kind: 'note', noteId: 'r' }), [note])!, /^از یک یادداشت آمد/);
  assert.equal(from(obj({ kind: 'file', label: 'قرارداد.pdf' })), 'از فایل «قرارداد.pdf» آمد');
  assert.equal(from(obj({ kind: 'asset', outputId: 'gone' })), 'از یک خروجی آمد (خروجی دیگر نیست)');
});

/**
 * The goal, not a list of words (decisions §۱۶۴): what is said about an item may not change with who or what its text is recorded as
 * coming from. Every sentence maker is run over every recorded value; one that reads it gives two answers and fails here.
 */
test('whatever is stored about where a text came from, the same is said', () => {
  const PROVENANCES = Object.keys({ Onboarding: 1, 'User Input': 1, 'AI Suggested': 1, 'Asset Derived': 1, Imported: 1 } satisfies Record<Exclude<ContextProvenance, 'Sample'>, 1>) as ContextProvenance[];
  const OUTSIDE = [undefined, ...(['paste', 'chat', 'coach', 'mcp', 'user'] as const).map((kind) => ({ kind, label: 'پاسخ ابزار دیگر' }))];
  const nodes = [{ id: 'n', label: 'خانه', description: '', order: 0 }];
  const said = (o: ContextObject) => JSON.stringify([
    provenanceOf({ objectId: 'o', objects: [o], relationships: [], notes: [], deliverables: [] }),
    aroundOf({ objectId: 'o', objects: [o], relationships: [], nodes, thoughts: [], notes: [], deliverables: [] }).groups.map((g) => [g.title, g.empty, g.items.map((i) => i.text)]),
    buildAiRequest({ kind: 'question', request: 'کجا؟', workspaceName: 'w', nodes, now: new Date(at), objects: [o] }).markdown,
  ]);
  for (const status of ['Confirmed', 'Proposed'] as const) {
    const all = new Set(PROVENANCES.flatMap((p) => OUTSIDE.map((src) => said({ ...obj(src, p), status }))));
    assert.equal(all.size, 1, [...all].join('\n'));
  }
  assert.equal(from(obj({ kind: 'paste', label: 'پاسخ ابزار دیگر' }, 'AI Suggested')), undefined);
});

test('the page reads the record in one place, for Mabda\'s own examples only', () => {
  const root = path.resolve(import.meta.dirname, '..');
  /** these carry the record with the item when it is saved; none of them says it */
  const CARRY = ['app/knowledge/useKnowledge.tsx', 'app/structure/useStarters.ts', 'components/knowledge/ContextDetailModal.tsx'];
  const reads = (fs.readdirSync(root, { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && f !== 'core/demoData.ts')
    .filter((f) => /[\w)]\??\.provenance\b|\w\[['"]provenance['"]\]/.test(fs.readFileSync(path.join(root, f), 'utf8'))).sort();
  assert.deepEqual(reads, [...CARRY, 'core/provenance.ts'].sort());
  assert.ok(EXAMPLE_LABEL);
});
