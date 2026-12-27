import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basisToOffer, cellsOf, draftOfParts, joinParts, madeFromParts, partsOf } from './outputParts';
import { provenanceOf } from './provenance';
import type { ContextObject, GeneratedDeliverable } from '../types';

const TEXT = `# برنامهٔ مهر

این ماه سراغ مدرسه‌ها می‌رویم.
هر هفته سه جلسه.

## کارها
- دیدار با مدیرها
  در دفتر خودشان
- فرستادن بروشور

1. چاپ
2) پخش

---

## روزها
| روز | کار |
| --- | --- |
| شنبه | دیدار |

\`\`\`
# این سرتیتر نیست

- این هم خط فهرست نیست
\`\`\``;
const out = (over: Partial<GeneratedDeliverable> = {}): GeneratedDeliverable => ({ id: 'd1', workspaceId: 'w', workstreamId: 'external', deliverableId: 'd1', title: 'طرح مهر', content: TEXT, executionMode: 'auto', usedContext: [{ id: 'a', version: 1 }, { id: 'gone', version: 1 }], rebuildCount: 0, createdAt: '2026-10-01T08:00:00.000Z', ...over });

test('a text is cut by its shape: paragraphs, list items with what is under them, rows of a table, fenced text untouched', () => {
  const p = partsOf(TEXT);
  assert.deepEqual(p.map((x) => x.kind), ['text', 'item', 'item', 'item', 'item', 'row', 'text']);
  assert.equal(p[0].markdown, 'این ماه سراغ مدرسه‌ها می‌رویم.\nهر هفته سه جلسه.');
  assert.equal(p[1].markdown, '- دیدار با مدیرها\n  در دفتر خودشان');
  assert.deepEqual([p[0].heading, p[1].heading, p[5].heading], ['برنامهٔ مهر', 'کارها', 'روزها']);
  assert.ok(p[6].markdown.includes('# این سرتیتر نیست') && p[6].markdown.includes('- این هم خط فهرست نیست'));
});

test('no word of the text is lost between the pieces: only headings, the head of a table (kept with each row), rules and empty lines stand outside', () => {
  const kept = partsOf(TEXT).flatMap((x) => x.markdown.split('\n')).filter((l) => l.trim());
  const all = TEXT.split('\n').filter((l) => l.trim() && l.trim() !== '---' && !l.startsWith('| روز') && !l.startsWith('| ---') && !/^#+ (برنامه|کارها|روزها)/.test(l));
  assert.deepEqual(kept, all);
});

test('all pieces give the text as it is; one list item goes without its sign; several keep their order', () => {
  const p = partsOf(TEXT);
  assert.equal(joinParts(TEXT, p, new Set(p.map((_, i) => i))), TEXT.trim());
  assert.equal(joinParts(TEXT, p, new Set([2])), 'فرستادن بروشور');
  assert.equal(joinParts(TEXT, p, new Set([2, 1])), '- دیدار با مدیرها\n  در دفتر خودشان\n- فرستادن بروشور');
});

test('rows are taken with the head of their table, neighbours in one table, two tables apart; a table with no head stays whole', () => {
  const two = '| روز | کار |\n| --- | --- |\n| شنبه | الف |\n| یکشنبه | ب |\n| دوشنبه | ج |\n\n| نام | عدد |\n|---|---|\n| یک | ۱ |';
  const p = partsOf(two);
  assert.deepEqual(p.map((x) => x.table?.n), [0, 0, 0, 1]);
  assert.equal(joinParts(two, p, new Set([0])), '| روز | کار |\n| --- | --- |\n| شنبه | الف |');
  assert.equal(joinParts(two, p, new Set([0, 2, 3])), '| روز | کار |\n| --- | --- |\n| شنبه | الف |\n| دوشنبه | ج |\n\n| نام | عدد |\n|---|---|\n| یک | ۱ |');
  assert.deepEqual(partsOf('| یک | دو |\n| سه | چهار |').map((x) => x.kind), ['text']);
  assert.deepEqual(cellsOf('| الف \\| ب | ج |'), ['الف | ب', 'ج']);
});

test('the form opens with the words, their own name and their trail; it never says she wrote them', () => {
  const d = out(), p = partsOf(TEXT);
  const row = draftOfParts(d, p, new Set([5]), 'n1');
  assert.deepEqual([row.title, row.nodeId, row.provenance, row.id], ['شنبه، دیدار', 'n1', 'Asset Derived', '']);
  assert.deepEqual([row.source?.outputId, row.source?.partKeys], ['d1', [p[5].key]]);
  assert.equal(draftOfParts(d, p, new Set([1, 2]), 'n1').title, 'کارها');
  assert.equal(draftOfParts(d, p, new Set(p.map((_, i) => i)), 'n1').title, 'طرح مهر');
  const said = draftOfParts(out({ content: 'تصمیم: تا عید ده درصد تخفیف می‌دهیم' }), partsOf('تصمیم: تا عید ده درصد تخفیف می‌دهیم'), new Set([0]), 'n1');
  assert.deepEqual([said.type, said.content], ['Decision', 'تا عید ده درصد تخفیف می‌دهیم']);
});

test('a piece already in «مبنا» says so until the item is archived; another output with the same words does not', () => {
  const made = { ...draftOfParts(out(), partsOf(TEXT), new Set([1]), 'n1'), id: 'o1' };
  const key = partsOf(TEXT)[1].key;
  assert.equal(madeFromParts('d1', [made]).get(key)?.id, 'o1');
  assert.equal(madeFromParts('d2', [made]).size, 0);
  assert.equal(madeFromParts('d1', [{ ...made, status: 'Archived' as const }]).size, 0);
});

test('what the output was made from is offered, only what is still there; an item from anywhere else is offered nothing', () => {
  const src = draftOfParts(out(), partsOf(TEXT), new Set([1]), 'n1').source;
  assert.deepEqual(basisToOffer(src, [out()], [{ id: 'a' }, { id: 'b' }]).map((x) => x.id), ['a']);
  assert.deepEqual(basisToOffer({ kind: 'note', noteId: 'n', at: '' }, [out()], [{ id: 'a' }]), []);
});

test('the item names the output it came from by its name today, with the way there', () => {
  const made = { ...draftOfParts(out(), partsOf(TEXT), new Set([2]), 'n1'), id: 'o1' } as ContextObject;
  const of = (deliverables: GeneratedDeliverable[]) => provenanceOf({ objectId: 'o1', objects: [made], relationships: [], notes: [], deliverables }).links[0];
  assert.deepEqual(of([out({ title: 'نام تازه' })]), { kind: 'source', text: 'از خروجی «نام تازه» آمد: «فرستادن بروشور»', target: { type: 'output', deliverableId: 'd1' } });
  assert.deepEqual([of([]).target, of([]).text.endsWith('(خروجی دیگر نیست)')], [undefined, true]);
});
