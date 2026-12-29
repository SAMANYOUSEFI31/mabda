import test from 'node:test';
import assert from 'node:assert/strict';
import { THOUGHT_SPACE_KINDS, canvasWaiting, closedThoughts, filesInScope, notesInScope, spaceCounter, thinkingSpace } from './thinkingSpace';
import { composeThought, guessThoughtKind, promotionTypesForThought } from './thoughts';
import { parseThinking, thinkingOf } from './thinkingMarkers';
import { DEFAULT_TREE_NODES } from './specs';
import { buildDemo } from './demoData';
import { PENDING_NOTE } from './pendingNote';
import type { ContextObject } from '../types';
import type { NoteThinkingItem } from './thinkingMarkers';

const o = (id: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: `عنوان ${id}`, content: `متن ${id}`, nodeId: 'business', version: 1, createdAt: '2026-01-01', updatedAt: '2026-01-01', ...p });
const notes = [
  { id: 'n1', nodeId: 'offer', content: '[سؤال] قیمت گروهی چقدر باشد؟\n[ایده] جعبهٔ هدیه\n[فرض] تمدید می‌کنند\nیک خط ساده' },
  { id: 'n2', nodeId: 'brand', content: 'آیا لحن رسمی بهتر است؟' },
];

test('the thinking space: what is not truth yet, from the data that exists — suggestions, reviews, drafts; open thoughts, assumptions among them', () => {
  const objects = [
    o('a'), o('b', { status: 'Proposed', nodeId: 'offer' }), o('c', { status: 'Confirmed', reviewMark: true }), o('d', { draft: { title: 'x', content: 'نسخهٔ تازه', at: '2026-01-02' }, nodeId: 'offer' }),
    o('f', { status: 'Archived' }), { ...o('g', { status: 'Proposed' }), sample: true },
  ];
  const v = thinkingSpace({ objects, notes, nodes: DEFAULT_TREE_NODES });
  assert.deepEqual(v.waiting.map((w) => [w.type, w.object.id]), [['proposal', 'b'], ['review', 'c'], ['draft', 'd']], 'no archived, no sample');
  assert.deepEqual(v.thoughts.map((t) => t.kind).sort(), ['assumption', 'idea', 'question', 'question']);
  assert.deepEqual(v.due, [], 'nothing is worked on, nothing is due');
  assert.deepEqual(v.counts, { waiting: 3, idea: 1, question: 2, assumption: 1, open_decision: 0, untyped: 0 });
  // a thought that became knowledge is not open any more
  const t = thinkingOf(notes).find((x) => x.kind === 'idea')!;
  const conv = o('h', { status: 'Proposed', source: { kind: 'note', noteId: t.noteId, lineKey: t.hash, quote: t.text, at: '' } });
  assert.equal(thinkingSpace({ objects: [conv], notes, nodes: DEFAULT_TREE_NODES }).thoughts.filter((x) => x.kind === 'idea').length, 0);
});

test('filters: by kind and by node (a node with its whole sub-tree)', () => {
  const objects = [o('b', { status: 'Proposed', nodeId: 'offer' }), o('c', { status: 'Proposed', nodeId: 'brand' })];
  const base = { objects, notes, nodes: DEFAULT_TREE_NODES };
  assert.deepEqual(thinkingSpace(base, { kind: 'waiting' }).waiting.length, 2);
  assert.deepEqual(thinkingSpace(base, { kind: 'waiting' }).thoughts, []);
  assert.deepEqual(thinkingSpace(base, { kind: 'question' }).thoughts.map((x) => x.nodeId).sort(), ['brand', 'offer']);
  // several kinds at once: OR within the facet; the waiting items are one of them
  const two = thinkingSpace(base, { kinds: ['question', 'waiting'] });
  assert.equal(two.waiting.length, 2);
  assert.ok(two.thoughts.length > 0 && two.thoughts.every((x) => x.kind === 'question'));
  assert.deepEqual(thinkingSpace(base, { kinds: [] }).thoughts.length, thinkingSpace(base).thoughts.length, 'none chosen = all');
  assert.deepEqual(thinkingSpace(base, { nodeId: 'product' }).waiting.map((w) => w.object.id), ['b'], 'offer is under product');
  assert.deepEqual(thinkingSpace(base, { nodeId: 'brand' }).thoughts.map((x) => x.nodeId), ['brand']);
});

test('NEW-08: the chips count what the section filter will show (not the whole space); the kind filter does not change them', () => {
  const objects = [o('b', { status: 'Proposed', nodeId: 'offer' }), o('c', { status: 'Proposed', nodeId: 'brand' })];
  const base = { objects, notes, nodes: DEFAULT_TREE_NODES };
  const brand = thinkingSpace(base, { nodeId: 'brand' });
  assert.deepEqual(brand.counts, { waiting: 1, idea: 0, question: 1, assumption: 0, open_decision: 0, untyped: 0 });
  assert.deepEqual(thinkingSpace(base, { nodeId: 'brand', kind: 'idea' }).counts, brand.counts);
  for (const k of ['waiting', 'idea', 'question', 'assumption', 'open_decision'] as const) {
    const shown = thinkingSpace(base, { nodeId: 'product', kind: k });
    assert.equal(shown.waiting.length + shown.contradictions.length + shown.due.length + shown.thoughts.length, thinkingSpace(base, { nodeId: 'product' }).counts[k], `chip ${k} = what it shows`);
  }
});

test('guessThoughtKind / composeThought: the marker is written for the user; a question mark makes a question; brackets typed by hand are not doubled', () => {
  assert.equal(guessThoughtKind('قیمت را چقدر بگذاریم؟'), 'question');
  assert.equal(guessThoughtKind('Should we?'), 'question');
  assert.equal(guessThoughtKind('یک جعبهٔ هدیه'), null, 'no kind unless provable (§۸۴): a plain line is not called «ایده»');
  // a thought with no kind is written «[فکر]» and read back as a thought with kind null
  assert.equal(composeThought('مشتری گفت قیمت بالاست', null), '[فکر] مشتری گفت قیمت بالاست');
  assert.deepEqual(parseThinking(composeThought('مشتری گفت قیمت بالاست', null)).map((b) => [b.kind, b.text]), [[null, 'مشتری گفت قیمت بالاست']]);
  assert.equal(composeThought('  جعبهٔ هدیه ', 'idea'), '[ایده] جعبهٔ هدیه');
  assert.equal(composeThought('[ایده] قیمت؟', 'question'), '[سؤال] قیمت؟');
  // a thought of several lines keeps its lines together with a trailing hard break (the old output left line 2 as a separate, unmarked line)
  assert.equal(composeThought('خط اول\nخط دوم', 'open_decision'), '[تصمیم باز] خط اول\\\nخط دوم');
  assert.deepEqual(parseThinking(composeThought('خط اول\nخط دوم', 'open_decision')).map((b) => b.text), ['خط اول\nخط دوم']);
  assert.equal(composeThought('   ', 'idea'), '');
  // a blank line inside is kept once (a list, then a table, stays two blocks); blank lines at the end go
  const withTable = composeThought('شرط‌ها:\n- الف\n\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n', 'idea');
  assert.equal(withTable, '[ایده] شرط‌ها:\\\n- الف\\\n\\\n| a | b |\\\n|---|---|\\\n| 1 | 2 |');
  assert.deepEqual(parseThinking(withTable).map((b) => b.text), ['شرط‌ها:\n- الف\n\n| a | b |\n|---|---|\n| 1 | 2 |']);
  // the composed note is read back as exactly that thought
  const back = parseThinking(composeThought('قیمت اشتراک سه‌ماهه؟', 'open_decision'));
  assert.deepEqual(back.map((b) => [b.kind, b.text]), [['open_decision', 'قیمت اشتراک سه‌ماهه؟']]);
});

test('an assumption has one way to «مبنا»: its review «درست بود» (decisions §۵۸); it is never suggested like other thoughts', () => {
  assert.deepEqual(promotionTypesForThought('assumption'), []);
});

test('the showcase in the thinking space: open questions, an assumption and the waiting suggestions are there — built from the same data a user makes', () => {
  const d = buildDemo(new Date('2026-03-10T08:00:00Z'));
  const v = thinkingSpace({ objects: d.objects, notes: d.notes, nodes: [...DEFAULT_TREE_NODES, ...d.nodes] });
  assert.ok(v.waiting.length >= 3 && v.thoughts.some((t) => t.kind === 'question') && v.thoughts.some((t) => t.kind === 'open_decision') && v.thoughts.some((t) => t.kind === 'idea'));
  assert.ok(v.thoughts.some((t) => t.kind === 'assumption'));
});

test('one logic for every filter: «همه (N)» is exactly what «همه» lists, each chip is exactly what it lists, in every section and in «همهٔ بخش‌ها»', () => {
  const objects = [
    o('a'), o('b', { status: 'Proposed', nodeId: 'offer' }), o('c', { status: 'Confirmed', reviewMark: true, nodeId: 'brand' }),
    o('d', { draft: { title: 'x', content: 'نسخهٔ تازه', at: '2026-01-02' }, nodeId: 'offer' }),
  ];
  const base = { objects, notes, nodes: DEFAULT_TREE_NODES };
  const shown = (v: ReturnType<typeof thinkingSpace>) => v.waiting.length + v.thoughts.length + v.due.length;
  for (const nodeId of [undefined, ...DEFAULT_TREE_NODES.map((n) => n.id)]) {
    const all = thinkingSpace(base, { nodeId });
    assert.equal(shown(all), Object.values(all.counts).reduce((a, b) => a + b, 0), `«همه» in ${nodeId ?? 'همهٔ بخش‌ها'}`);
    for (const kind of ['waiting', 'idea', 'question', 'assumption', 'open_decision'] as const) {
      const v = thinkingSpace(base, { nodeId, kind });
      assert.equal(shown(v), all.counts[kind], `${kind} in ${nodeId ?? 'همهٔ بخش‌ها'}`);
      assert.deepEqual(v.counts, all.counts, 'the kind filter never changes the counts');
    }
    // «همهٔ بخش‌ها» holds everything every section holds
    if (nodeId) for (const k of Object.keys(all.counts) as Array<keyof typeof all.counts>) assert.ok(all.counts[k] <= thinkingSpace(base).counts[k]);
  }
});

test('contradictions are part of «منتظر تو»: they follow the «what» facet and the section like every other decision (the user, 2026-11-28)', () => {
  const a = o('x', { status: 'Confirmed', nodeId: 'offer' }), b = o('y', { status: 'Confirmed', nodeId: 'offer' });
  const pair = { id: 'c1', itemA: a, itemB: b, reason: 'نمی‌خوانند', suggestedResolution: '' };
  const base = { objects: [a, b], notes, nodes: DEFAULT_TREE_NODES, contradictions: [pair] };
  assert.equal(thinkingSpace(base).contradictions.length, 1, 'nothing ticked = all');
  assert.equal(thinkingSpace(base, { kinds: ['waiting'] }).contradictions.length, 1);
  assert.equal(thinkingSpace(base, { kinds: ['question'] }).contradictions.length, 0, 'questions only: no contradiction');
  assert.equal(thinkingSpace(base, { nodeId: 'product' }).contradictions.length, 1, 'offer is under product');
  assert.equal(thinkingSpace(base, { nodeId: 'brand' }).contradictions.length, 0, 'another section: not shown');
  assert.equal(thinkingSpace(base, { nodeId: 'brand' }).counts.waiting, 0);
  assert.equal(thinkingSpace(base, { nodeId: 'offer' }).counts.waiting, 1, 'the chip counts it');
  // one claim in the section is enough: the pair is about this section too
  const c = o('z', { status: 'Confirmed', nodeId: 'brand' });
  const mixed = { ...base, objects: [a, c], contradictions: [{ ...pair, itemB: c }] };
  assert.equal(thinkingSpace(mixed, { nodeId: 'brand' }).contradictions.length, 1);
});

test('a thought whose review day has come waits for her in «منتظر تو», once, whatever its kind (§۱۲۴); under its own kind alone it is with the others', () => {
  const now = new Date('2026-06-10T10:00:00Z');
  const t = (id: string, p: Partial<NoteThinkingItem>): NoteThinkingItem => ({ id, key: id, kind: 'assumption', text: `فرض ${id}`, nodeId: 'offer', status: 'open', hash: id, line: 0, inferred: false, ...p } as NoteThinkingItem);
  const thoughts = [t('due', { workingSince: '2026-05-01', reviewBy: '2026-06-10' }), t('later', { workingSince: '2026-05-01', reviewBy: '2026-07-01' }), t('raw', {}), t('idea', { kind: 'idea' })];
  const base = { objects: [], notes: [], thoughts, nodes: DEFAULT_TREE_NODES, now };
  const all = thinkingSpace(base);
  assert.deepEqual(all.due.map((x) => x.id), ['due']);
  assert.deepEqual(all.thoughts.map((x) => x.id).sort(), ['idea', 'later', 'raw'], 'listed once: not again under «فکرهای باز»');
  assert.deepEqual([all.counts.waiting, all.counts.assumption], [1, 3], 'it counts for «منتظر تو» and is still an assumption');
  assert.deepEqual(thinkingSpace(base, { kind: 'waiting' }).due.map((x) => x.id), ['due']);
  const only = thinkingSpace(base, { kind: 'assumption' });
  assert.deepEqual([only.due.length, only.thoughts.map((x) => x.id).sort()], [0, ['due', 'later', 'raw']]);
  assert.deepEqual(thinkingSpace({ ...base, now: new Date('2026-06-01T10:00:00Z') }).due, [], 'not before its day');
  const dated = [t('q', { kind: 'question', reviewBy: '2026-06-10' }), t('plain', { kind: null, reviewBy: '2026-06-01' }), t('rawDated', { reviewBy: '2026-06-09' }), t('closed', { kind: 'idea', reviewBy: '2026-06-01', status: 'resolved' })];
  assert.deepEqual(thinkingSpace({ ...base, thoughts: dated }).due.map((x) => x.id).sort(), ['plain', 'q', 'rawDated'], 'a closed one asks nothing');
});

test('canvas «منتظر تو»: counts the whole space and opens exactly that list, whatever section the list was filtered to', () => {
  const objects = [o('b', { status: 'Proposed', nodeId: 'offer' }), o('c', { status: 'Proposed', nodeId: 'brand' }), o('d', { status: 'Proposed', nodeId: 'brand' })];
  const input = { objects, notes, nodes: DEFAULT_TREE_NODES };
  const counter = spaceCounter(input);
  assert.equal(counter('offer').waiting, 1, 'the filtered section alone would say 1');
  const { count, open } = canvasWaiting(counter);
  assert.equal(count, 3);
  assert.equal(open.nodeId, undefined);
  assert.equal(open.own, false);
  assert.equal(thinkingSpace(input, open).waiting.length, count, 'the list it opens holds exactly that many');
});

test('§۱۴۶ notes in «فکر»: one list, the newest written first, whatever was edited since; a section only takes away; nothing lost or changed', () => {
  const nodes = [
    { id: 'a', label: 'الف', description: '', order: 0 }, { id: 'a1', label: 'الف ۱', parentId: 'a', description: '', order: 0 },
    { id: 'b', label: 'ب', description: '', order: 1 },
  ];
  const note = (id: string, nodeId: string, createdAt: string) => ({ id, workspaceId: 'w', nodeId, content: `متن ${id}`, createdAt, updatedAt: createdAt });
  const notes = [note('n3', 'b', '2026-01-03'), note('n2', 'a1', '2026-01-02'), note('n1', 'a', '2026-01-04'), note('n0', 'a', '2026-01-01')];
  notes[3].updatedAt = '2026-02-01'; // an edit, or a mark on one line, does not move a note
  const ids = (list: typeof notes) => list.map((n) => n.id);
  const before = structuredClone(notes);
  assert.deepEqual(ids(notesInScope(notes, nodes)), ['n1', 'n3', 'n2', 'n0'], 'across sections, every note once');
  assert.deepEqual(notes, before, 'the notes and their own order are untouched');
  assert.deepEqual(ids(notesInScope(notes, nodes, 'a')), ['n1', 'n2', 'n0'], 'a section and its sub-sections');
  assert.deepEqual(ids(notesInScope(notes, nodes, 'a', true)), ['n1', 'n0'], '«فقط همین بخش»');
  assert.deepEqual(notesInScope([], nodes, 'b'), []);
  const files = [{ id: 'fa', nodeId: 'a' }, { id: 'f2', nodeId: notes.find((n) => n.id === 'n2')!.nodeId }, { id: 'f0' }];
  assert.deepEqual([filesInScope(files, nodes), filesInScope(files, nodes, 'a'), filesInScope(files, nodes, 'a', true)].map((l) => l.map((f) => f.id)), [['fa', 'f2', 'f0'], ['fa', 'f2'], ['fa']], '§۱۷۴ files keep the same sections; one with none is the whole space\'s');
  const onItsWay = { ...notes[0], id: `${PENDING_NOTE}1`, createdAt: '2025-01-01' }; // the clock that dated it is behind
  assert.equal(notesInScope([...notes, onItsWay], nodes)[0].id, onItsWay.id, 'a note on its way is the last one written');
});

test('§۱۲۵ a filter only takes away: every open thought is under exactly one kind, all kinds together are the whole list, and the closed ones follow the same kinds', () => {
  const mixed = [{ id: 'n3', nodeId: 'offer', content: '[فکر] شاید شعبهٔ دوم\n[ایده] جعبهٔ هدیه\n[سؤال] قیمت گروهی چقدر باشد؟' }];
  const base = { objects: [], notes: mixed, nodes: DEFAULT_TREE_NODES };
  const ids = (kinds?: typeof THOUGHT_SPACE_KINDS) => thinkingSpace(base, { kinds }).thoughts.map((x) => x.id).sort();
  const all = ids();
  assert.equal(all.length, 3);
  assert.deepEqual(thinkingSpace(base, { kinds: ['untyped'] }).thoughts.map((x) => x.kind ?? null), [null], '«بدون نوع» is a choice of its own');
  assert.deepEqual(THOUGHT_SPACE_KINDS.flatMap((k) => ids([k])).sort(), all, 'none is missing, none is twice');
  assert.deepEqual(ids(THOUGHT_SPACE_KINDS), all, 'every kind ticked = nothing taken away');
  const thoughts = thinkingOf(mixed).map((x) => ({ ...x, status: 'resolved' as const }));
  const closed = (kinds?: typeof THOUGHT_SPACE_KINDS) => closedThoughts({ thoughts, objects: [], nodes: DEFAULT_TREE_NODES }, { kinds }).map((x) => x.kind ?? null);
  assert.equal(closed().length, 3);
  assert.deepEqual(closed(['idea']), ['idea']);
  assert.deepEqual(closed(['untyped']), [null]);
});
