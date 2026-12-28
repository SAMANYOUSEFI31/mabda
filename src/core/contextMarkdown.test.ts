import test from 'node:test';
import assert from 'node:assert/strict';
import { WHOLE_TAB_ID, contextDoc, nodeAnchor, objectAnchor, pendingInTab } from './contextMarkdown';
import type { DocOptions } from './contextMarkdown';
import { DEFAULT_TREE_NODES } from './specs';
import type { ContextObject } from '../types';

const o = (over: Partial<ContextObject>): ContextObject => ({
  id: 'o1', workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'مخاطب اصلی', content: 'فریلنسرها',
  nodeId: 'business', version: 2, createdAt: 't', updatedAt: 't', ...over,
});

/** the text of the document alone */
const textOf = (input: Parameters<typeof contextDoc>[0] & DocOptions): string => contextDoc(input).markdown;

test('whole tree: title is H1, nodes H2, objects H3; labels are Persian', () => {
  const md = textOf({ nodes: DEFAULT_TREE_NODES, objects: [o({})], title: 'کارگاه' });
  assert.match(md, /^# کارگاه\n/);
  assert.match(md, /\n## کسب‌وکار\n/);
  assert.match(md, /\n### مخاطب اصلی\n\n_تصمیم، تأییدشده، نسخهٔ ۲_\n\nفریلنسرها/);
});

test('a node export contains only its subtree; only the truth: archived, superseded and Proposed are left out (LOGIC-02)', () => {
  const md = textOf({
    nodes: DEFAULT_TREE_NODES,
    nodeId: 'product',
    objects: [
      o({ id: 'a', nodeId: 'offer', title: 'قیمت', content: 'x', status: 'Proposed' }),
      o({ id: 'b', nodeId: 'business', title: 'بیرون از زیرشاخه', content: 'y' }),
      o({ id: 'c', nodeId: 'product', title: 'قدیمی', content: 'z', status: 'Superseded' }),
    ],
  });
  assert.match(md, /^# محصول و خدمت/);
  assert.doesNotMatch(md, /تأییدنشده|### قیمت|بیرون از زیرشاخه|قدیمی/);
});

test('an expired item is not written into the document; a stale one (Needs Review) still is (LOGIC-02)', () => {
  const md = textOf({
    nodes: DEFAULT_TREE_NODES, nodeId: 'business', now: '2027-01-01T00:00:00Z',
    objects: [o({ id: 'x', title: 'منقضی', validUntil: '2026-12-01' }), o({ id: 'y', title: 'نیازمند بازبینی', status: 'Confirmed', reviewMark: true })],
  });
  assert.doesNotMatch(md, /منقضی/);
  assert.match(md, /_تصمیم، قدیمی، /);
  // with the one «قدیمی» (decisionGraph.needsReview): a confirmed truth whose base changed says it; a marked one accepted since does not
  const both = [o({ id: 'a', title: 'الف' }), o({ id: 'b', title: 'ب', status: 'Confirmed', reviewMark: true })];
  const md2 = textOf({ nodes: DEFAULT_TREE_NODES, nodeId: 'business', objects: both, reviews: new Set(['a']) });
  assert.match(md2, /## الف\n\n_[^_]*، قدیمی، /);
  assert.match(md2, /## ب\n\n_[^_]*، تأییدشده، /);
});

test('a section asked for by name and empty says so instead of leaving a bare heading', () => {
  assert.match(textOf({ nodes: DEFAULT_TREE_NODES, objects: [], nodeId: 'content' }), /چیزی در این بخش نیست/);
});

test('§۱۰۲: the page keeps every section, the empty ones as places to fill; the text handed on has only what is written', () => {
  const input = { nodes: DEFAULT_TREE_NODES, objects: [o({ nodeId: 'offer', title: 'قیمت' })], title: 'کارگاه' };
  const page = contextDoc({ ...input, blanks: true }), text = contextDoc(input);
  assert.deepEqual(page.outline.filter((i) => i.kind === 'node').map((i) => i.refId).sort(), DEFAULT_TREE_NODES.map((n) => n.id).sort());
  assert.deepEqual(page.outline.filter((i) => i.blank).map((i) => i.refId), ['content'], 'a parent of other sections is not a place to fill');
  assert.deepEqual(text.outline.filter((i) => i.kind === 'node').map((i) => i.refId), ['business', 'product', 'offer'], 'the way down to what is written stays');
  assert.doesNotMatch(page.markdown + text.markdown, /چیزی در این بخش نیست/);
  // a template nobody has written in: its shape is on the page, and there is no text to hand on. A suggestion is not written yet
  for (const objects of [[], [o({ status: 'Proposed' })]]) {
    assert.equal(contextDoc({ ...input, objects }).written, false);
    assert.equal(contextDoc({ ...input, objects, blanks: true }).outline.length, DEFAULT_TREE_NODES.length);
  }
  // an item that is also in a section (§۸۷) is written there too
  assert.equal(contextDoc({ ...input, objects: [o({ nodeId: 'offer', alsoIn: ['content'] })], blanks: true }).outline.some((i) => i.blank), false);
});

const REL = (id: string, type: 'depends_on' | 'derived_from', sourceId: string, targetId: string) => ({ id, type, sourceId, targetId, createdAt: '' });

test('outline: one item per heading, in order, with ids that come from the node / object (never from the text)', () => {
  const objs = [o({ id: 'a', nodeId: 'brand', title: 'لحن' }), o({ id: 'b', nodeId: 'brand', title: 'لحن' })];
  const { markdown, outline } = contextDoc({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', ownOnly: true });
  assert.deepEqual(outline.map((i) => [i.id, i.level, i.text]), [[nodeAnchor('brand'), 1, 'برند و پیام'], [objectAnchor('a'), 2, 'لحن'], [objectAnchor('b'), 2, 'لحن']]);
  assert.equal(new Set(outline.map((i) => i.id)).size, outline.length, 'two objects with the same title still get different anchors');
  assert.equal((markdown.match(/^#{1,6} /gm) ?? []).length, outline.length);
  // renaming does not change the anchor
  const renamed = contextDoc({ nodes: DEFAULT_TREE_NODES, objects: [o({ id: 'a', nodeId: 'brand', title: 'لحن تازه' })], nodeId: 'brand', ownOnly: true }).outline;
  assert.equal(renamed[1].id, objectAnchor('a'));
});

test('the linear Markdown has no references unless asked; «با ارجاع‌ها» adds flat lines «وابسته به» and «برگرفته از» only', () => {
  const objs = [
    o({ id: 'a', nodeId: 'brand', title: 'لحن', source: { kind: 'asset', label: 'متن تبلیغ', at: 't' } }),
    o({ id: 'b', nodeId: 'brand', title: 'قیمت' }),
    o({ id: 'c', nodeId: 'brand', title: 'قدیمی', status: 'Archived' }),
  ];
  const relationships = [REL('r1', 'depends_on', 'a', 'b'), REL('r2', 'depends_on', 'a', 'c'), REL('r3', 'derived_from', 'b', 'a')];
  const plain = textOf({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', relationships });
  assert.ok(!plain.includes('وابسته به') && !plain.includes('برگرفته از'), 'off by default');
  const withRefs = textOf({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', relationships, refs: true });
  assert.match(withRefs, /\nوابسته به: «قیمت»\n/);
  assert.ok(!withRefs.includes('«قدیمی»'), 'an archived object is not referenced');
  assert.match(withRefs, /\nبرگرفته از: «خروجی متن تبلیغ»\n/, 'an object that came from an asset says so');
  assert.match(withRefs, /\nبرگرفته از: «لحن»\n/, 'a derived_from edge shows on the derived object (its source side) only');
  assert.equal((withRefs.match(/برگرفته از/g) ?? []).length, 2);
  // nothing nested: no list markers, no tables, no extra heading levels were added
  const added = withRefs.split('\n').filter((l) => !plain.split('\n').includes(l));
  assert.ok(added.every((l) => /^(وابسته به|برگرفته از): /.test(l) || l === ''), added.join('|'));
  assert.equal((withRefs.match(/^#{1,6} /gm) ?? []).length, (plain.match(/^#{1,6} /gm) ?? []).length);
});

test('«آخرین تأیید» is added to the meta line only when it is not the current version', () => {
  const objs = [o({ id: 'a', nodeId: 'brand', version: 5, status: 'Confirmed', reviewMark: true }), o({ id: 'b', nodeId: 'brand', version: 2 })];
  const md = textOf({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', approvals: { a: { version: 3 }, b: { version: 2 } } });
  assert.match(md, /نسخهٔ ۵، آخرین تأیید: نسخهٔ ۳_/);
  assert.equal((md.match(/آخرین تأیید/g) ?? []).length, 1);
});

test('a relation to a suggestion is not written into the export (a suggestion is not truth); approved, it is', () => {
  const objs = [o({ id: 'a', nodeId: 'brand', title: 'لحن' }), o({ id: 'b', nodeId: 'brand', title: 'پیشنهاد قیمت', status: 'Proposed' })];
  const relationships = [REL('r1', 'depends_on', 'a', 'b')];
  assert.ok(!textOf({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', relationships, refs: true }).includes('وابسته به'));
  const okObjs = [objs[0], { ...objs[1], status: 'Confirmed' as const }];
  assert.match(textOf({ nodes: DEFAULT_TREE_NODES, objects: okObjs, nodeId: 'brand', relationships, refs: true }), /وابسته به: «پیشنهاد قیمت»/);
});

test('one section alone: its own items, not those of the sections under it', () => {
  const root = DEFAULT_TREE_NODES.find((n) => !n.parentId)!;
  const own = textOf({ nodes: DEFAULT_TREE_NODES, objects: [o({ nodeId: root.id, title: 'مأموریت' }), o({ id: 'z', nodeId: 'brand', title: 'لحن' })], nodeId: root.id, ownOnly: true });
  assert.ok(own.includes('مأموریت') && !own.includes('لحن'));
});

test('LOGIC-02 follow-up: the reader counts the suggestions of what it shows (they are never written into the document)', () => {
  const root = DEFAULT_TREE_NODES.find((n) => !n.parentId)!;
  const [first, second] = DEFAULT_TREE_NODES.filter((n) => n.parentId === root.id).map((n) => ({ id: n.id, nodeId: n.id, label: n.label }));
  const objects = [o({ id: 'p1', status: 'Proposed', nodeId: first.nodeId }), o({ id: 'p2', status: 'Proposed', nodeId: second.nodeId }), o({ id: 'c', nodeId: first.nodeId })];
  assert.equal(pendingInTab(first, DEFAULT_TREE_NODES, objects), 1);
  assert.equal(pendingInTab({ id: WHOLE_TAB_ID, nodeId: '', label: 'کل سند', whole: true }, DEFAULT_TREE_NODES, objects), 2);
});

test('the headings inside an item sit under its own heading, in their own steps (heading hierarchy, 2026-11-30)', async () => {
  const { nestHeadings } = await import('./contextMarkdown.ts');
  assert.equal(nestHeadings('### الف\nمتن\n#### ب', 4), '#### الف\nمتن\n##### ب');
  assert.equal(nestHeadings('# الف\n## ب', 5), '##### الف\n###### ب');
  assert.equal(nestHeadings('# الف\n## ب\n### پ', 6), '###### الف\n###### ب\n###### پ', 'never deeper than six');
  assert.equal(nestHeadings('```\n# not a heading\n```\n## ب', 3), '```\n# not a heading\n```\n### ب');
  assert.equal(nestHeadings('بی‌تیتر', 3), 'بی‌تیتر');
});

test('§۱۱۳: a document of a filtered part says so under its title, and a reference to one left out keeps its name', () => {
  const [a, b] = [o({ id: 'a', nodeId: 'offer', title: 'مهلت' }), o({ id: 'b', nodeId: 'offer', title: 'لحن' })];
  const relationships = [{ id: 'r', workspaceId: 'w', sourceId: 'a', targetId: 'b', type: 'depends_on' as const, createdAt: '' }];
  const md = contextDoc({ nodes: DEFAULT_TREE_NODES, objects: [a], known: [a, b], title: 'کارگاه', only: 'برچسب: زمستان', refs: true, relationships }).markdown;
  assert.ok(md.startsWith('# کارگاه\n\n_فقط برچسب: زمستان_\n'));
  assert.match(md, /وابسته به: «لحن»/);
  assert.doesNotMatch(md, /^#+ لحن$/m);
  const part = contextDoc({ nodes: DEFAULT_TREE_NODES, objects: [a], nodeId: 'product', only: 'نوع: واقعیت' }).markdown;
  assert.equal(part.split('_فقط نوع: واقعیت_').length, 2, 'once, under the first heading');
});
