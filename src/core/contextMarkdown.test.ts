import test from 'node:test';
import assert from 'node:assert/strict';
import { contextDoc, contextToMarkdown, docTabs, nodeAnchor, objectAnchor, pendingInTab, tabOfAnchor, withWholeTab } from './contextMarkdown';
import { DEFAULT_TREE_NODES } from './specs';
import type { ContextObject } from '../types';

const o = (over: Partial<ContextObject>): ContextObject => ({
  id: 'o1', workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: 'مخاطب اصلی', content: 'فریلنسرها',
  nodeId: 'business', version: 2, createdAt: 't', updatedAt: 't', ...over,
});

test('whole tree: title is H1, nodes H2, objects H3; labels are Persian', () => {
  const md = contextToMarkdown({ nodes: DEFAULT_TREE_NODES, objects: [o({})], title: 'کارگاه' });
  assert.match(md, /^# کارگاه\n/);
  assert.match(md, /\n## کسب‌وکار\n/);
  assert.match(md, /\n### مخاطب اصلی\n\n_تصمیم، تأییدشده، نسخهٔ ۲_\n\nفریلنسرها/);
});

test('a node export contains only its subtree; only the truth: archived, superseded and Proposed are left out (LOGIC-02)', () => {
  const md = contextToMarkdown({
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
  const md = contextToMarkdown({
    nodes: DEFAULT_TREE_NODES, nodeId: 'business', now: '2027-01-01T00:00:00Z',
    objects: [o({ id: 'x', title: 'منقضی', validUntil: '2026-12-01' }), o({ id: 'y', title: 'نیازمند بازبینی', status: 'Confirmed', reviewMark: true })],
  });
  assert.doesNotMatch(md, /منقضی/);
  assert.match(md, /_تصمیم، قدیمی، /);
  // with the one «قدیمی» (decisionGraph.needsReview): a confirmed truth whose base changed says it; a marked one accepted since does not
  const both = [o({ id: 'a', title: 'الف' }), o({ id: 'b', title: 'ب', status: 'Confirmed', reviewMark: true })];
  const md2 = contextToMarkdown({ nodes: DEFAULT_TREE_NODES, nodeId: 'business', objects: both, reviews: new Set(['a']) });
  assert.match(md2, /## الف\n\n_[^_]*، قدیمی، /);
  assert.match(md2, /## ب\n\n_[^_]*، تأییدشده، /);
});

test('a section asked for by name and empty says so instead of leaving a bare heading', () => {
  assert.match(contextToMarkdown({ nodes: DEFAULT_TREE_NODES, objects: [], nodeId: 'content' }), /چیزی در این بخش نیست/);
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
  const plain = contextToMarkdown({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', relationships });
  assert.ok(!plain.includes('وابسته به') && !plain.includes('برگرفته از'), 'off by default');
  const withRefs = contextToMarkdown({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', relationships, refs: true });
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
  const md = contextToMarkdown({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', approvals: { a: { version: 3 }, b: { version: 2 } } });
  assert.match(md, /نسخهٔ ۵، آخرین تأیید: نسخهٔ ۳_/);
  assert.equal((md.match(/آخرین تأیید/g) ?? []).length, 1);
});

test('tabs: the first-level sections of a one-root tree; a tab for the root itself (named as the root is named everywhere) only if it has its own objects', () => {
  const tabs = docTabs(DEFAULT_TREE_NODES, []);
  const root = DEFAULT_TREE_NODES.find((n) => !n.parentId)!;
  assert.deepEqual(tabs.map((t) => t.id), DEFAULT_TREE_NODES.filter((n) => n.parentId === root.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((n) => n.id));
  const withOwn = docTabs(DEFAULT_TREE_NODES, [o({ nodeId: root.id })]);
  assert.equal(withOwn[0].label, root.label, 'the root has one name in every view');
  assert.equal(withOwn[0].own, true);
  assert.equal(withOwn.length, tabs.length + 1);
  // the general tab holds only the root's own objects, not the whole tree
  const gen = contextDoc({ nodes: DEFAULT_TREE_NODES, objects: [o({ nodeId: root.id, title: 'مأموریت' }), o({ id: 'z', nodeId: 'brand', title: 'لحن' })], nodeId: root.id, ownOnly: true });
  assert.ok(gen.markdown.includes('مأموریت') && !gen.markdown.includes('لحن'));
  // several roots: each root is a tab
  const two = [{ id: 'r1', label: 'الف', description: '', order: 0 }, { id: 'r2', label: 'ب', description: '', order: 1 }];
  assert.deepEqual(docTabs(two, []).map((t) => t.id), ['r1', 'r2']);
});

test('permalinks: an anchor finds its tab (objects through their node, nested nodes through their first-level ancestor)', () => {
  const nodes = [...DEFAULT_TREE_NODES, { id: 'deep', label: 'ژرف', parentId: 'offer', description: '', order: 0 }];
  const objs = [o({ id: 'x', nodeId: 'deep' }), o({ id: 'g', nodeId: 'business' })];
  const tabs = docTabs(nodes, objs);
  const productTab = tabs.find((t) => t.nodeId === 'product');
  assert.equal(tabOfAnchor(objectAnchor('x'), tabs, nodes, objs)?.id, productTab?.id, 'a deep object belongs to its first-level section');
  assert.ok(tabOfAnchor(nodeAnchor('deep'), tabs, nodes, objs));
  assert.equal(tabOfAnchor(objectAnchor('g'), tabs, nodes, objs)?.own, true);
  assert.equal(tabOfAnchor('o-nope', tabs, nodes, objs), undefined);
  assert.equal(tabOfAnchor('weird', tabs, nodes, objs), undefined);
});

test('a relation to a suggestion is not written into the export (a suggestion is not truth); approved, it is', () => {
  const objs = [o({ id: 'a', nodeId: 'brand', title: 'لحن' }), o({ id: 'b', nodeId: 'brand', title: 'پیشنهاد قیمت', status: 'Proposed' })];
  const relationships = [REL('r1', 'depends_on', 'a', 'b')];
  assert.ok(!contextToMarkdown({ nodes: DEFAULT_TREE_NODES, objects: objs, nodeId: 'brand', relationships, refs: true }).includes('وابسته به'));
  const okObjs = [objs[0], { ...objs[1], status: 'Confirmed' as const }];
  assert.match(contextToMarkdown({ nodes: DEFAULT_TREE_NODES, objects: okObjs, nodeId: 'brand', relationships, refs: true }), /وابسته به: «پیشنهاد قیمت»/);
});

test('NEW-07: «کل سند» is the last tab only when there are several; an anchor never lands on it', () => {
  const tabs = withWholeTab(docTabs(DEFAULT_TREE_NODES, []));
  assert.equal(tabs.at(-1)?.label, 'کل سند');
  assert.equal(withWholeTab(tabs.slice(0, 1)).length, 1);
  const child = tabs[0];
  assert.equal(tabOfAnchor(nodeAnchor(child.nodeId), tabs, DEFAULT_TREE_NODES, [])?.id, child.id);
});

test('LOGIC-02 follow-up: the reader counts the suggestions a tab holds (they are never written into the document)', () => {
  const tabs = withWholeTab(docTabs(DEFAULT_TREE_NODES, []));
  const first = tabs[0];
  const objects = [o({ id: 'p1', status: 'Proposed', nodeId: first.nodeId }), o({ id: 'p2', status: 'Proposed', nodeId: tabs[1].nodeId }), o({ id: 'c', nodeId: first.nodeId })];
  assert.equal(pendingInTab(first, DEFAULT_TREE_NODES, objects), 1);
  assert.equal(pendingInTab(tabs.at(-1)!, DEFAULT_TREE_NODES, objects), 2);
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
