/** §۹۲: a red line is read in the words its own form asks for («چه کاری هرگز نباید بشود؟»). The wide measure is bench B10, rounds 6 and 7. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectContradictions } from './contextEngine';
import { optionConflicts } from './decisionOptions';
import { parseByHeadings, contextTypeOf, isContextKind } from './answerParser';
import { mapAnswer } from './answerMapping';
import { unresolvedContradictions } from './contradictionCandidates';
import type { ContextObject, TreeNode } from '../types';

const nodes: TreeNode[] = [{ id: 'n', label: 'کلینیک', description: '' }];
const o = (id: string, type: ContextObject['type'], content: string, p: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', nodeId: 'n', type, status: 'Confirmed', provenance: 'User Input', title: content, content, version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...p });
const hits = (rule: string, said: string, type: ContextObject['type'] = 'Decision') => detectContradictions([o('r', 'Constraint', rule), o('d', type, said)]).length;

test('every way of answering the form\'s question guards the same deed', () => {
  for (const rule of ['تخفیف نمی‌دهیم', 'هرگز تخفیف نمی‌دهیم', 'هیچ‌وقت تخفیف نمی‌دهیم', 'به هیچ وجه تخفیف نمی‌دهیم', 'نباید تخفیف بدهیم', 'هرگز نباید تخفیف بدهیم', 'هرگز تخفیف ندهیم', 'هرگز تخفیف نمیدهیم']) {
    for (const said of ['تخفیف می‌دهیم', '۲۰٪ تخفیف می‌دهیم', 'باید تخفیف بدهیم', 'تخفیف بدهیم', 'تخفیف میدهیم']) assert.equal(hits(rule, said), 1, `${rule} | ${said}`);
    for (const said of ['تخفیف نمی‌دهیم', 'نباید تخفیف بدهیم', 'تخفیف ندهیم', 'تخفیف می‌دادیم', 'به همکارها تخفیف می‌دهیم']) assert.equal(hits(rule, said), 0, `${rule} | ${said}`);
  }
});

test('«بدون مجوز» is the rule itself: only the deed without it breaks the rule', () => {
  const rule = 'هرگز بدون مجوز شهرداری دیوار باربر را جابه‌جا نمی‌کنیم';
  assert.equal(hits(rule, 'بدون مجوز شهرداری دیوار باربر را جابه‌جا می‌کنیم'), 1);
  assert.equal(hits(rule, 'دیوار باربر را جابه‌جا می‌کنیم'), 0);
  assert.equal(hits(rule, 'با مجوز شهرداری دیوار باربر را جابه‌جا می‌کنیم'), 0);
});

test('a rule that states its own exception is not read as one without it (before: flagged)', () => {
  for (const rule of ['تخفیف نمی‌دهیم؛ مگر برای دانشجوها', 'تخفیف نمی‌دهیم.\nمگر وقتی لازم است', 'تخفیف نمی‌دهیم. فقط در نمایشگاه', 'تخفیف نمی‌دهیم؛ به دانشجوها می‌دهیم']) assert.equal(hits(rule, 'تخفیف می‌دهیم'), 0, rule);
});

test('a sentence is read only when it is the whole item: a neighbour may take it back, and form cannot tell that from a reason', () => {
  for (const said of ['این اشتباه است. تخفیف می‌دهیم.', 'تخفیف می‌دهیم. این جمله غلط بود.', 'تخفیف می‌دهیم.\nرد شد', 'تخفیف می‌دهیم. مشتری راضی می‌ماند.']) assert.equal(hits('هرگز تخفیف نمی‌دهیم', said), 0, said);
  assert.equal(hits('هرگز تخفیف نمی‌دهیم. این قاعده لغو شد.', 'تخفیف می‌دهیم'), 0);
  assert.equal(hits('هرگز تخفیف نمی‌دهیم.', 'تخفیف می‌دهیم.'), 1);
});

test('a red line with no refusal says nothing: a duty, or the forbidden thing itself?', () => {
  assert.equal(hits('همیشه رضایت کتبی می‌گیریم', 'رضایت کتبی نمی‌گیریم'), 0);
  assert.equal(hits('اطلاعات مشتری را بفروشیم', 'اطلاعات مشتری را می‌فروشیم'), 0);
});

test('«تخفیف بدهیم» is a deed where the item states what is to be done; a fact that only holds the words is not', () => {
  assert.equal(hits('هرگز تخفیف نمی‌دهیم', 'تخفیف بدهیم', 'Principle'), 1);
  assert.equal(hits('هرگز تخفیف نمی‌دهیم', 'تخفیف بدهیم', 'Fact'), 0);
});

test('an option of an open decision, written as its own example teaches («… کنیم»), meets the red line', () => {
  const rule = o('r', 'Constraint', 'هرگز بدون قرارداد کار را شروع نمی‌کنیم');
  const at = (title: string) => optionConflicts({ title, text: title }, 'n', [rule], nodes, [], '2026-01-01').length;
  assert.equal(at('بدون قرارداد کار را شروع کنیم'), 1);
  assert.equal(at('بدون قرارداد کار را شروع می‌کنیم'), 1);
  assert.equal(at('اول با یک نمونهٔ کوچک امتحان کنیم'), 0);
});

test('a red line and a decision that come in from another tool meet like her own', () => {
  const blocks = parseByHeadings('## Constraint: حریم بیمار\nهرگز شمارهٔ بیمار را به بیمه نمی‌دهیم.\n\n## Decision: همکاری با بیمه\nشمارهٔ بیمار را به بیمه می‌دهیم.')!;
  const mapped = mapAnswer(blocks, { objects: [], nodes, now: new Date('2026-01-01') } as never);
  const objects = blocks.flatMap((b, i) => (isContextKind(b.kind) ? [o(`i${i}`, contextTypeOf(b.kind), mapped.get(b.id)?.body ?? b.markdown, { title: b.title, status: 'Proposed' })] : []));
  assert.equal(objects.length, 2);
  assert.equal(unresolvedContradictions(objects, [], { nodes }).length, 1);
});

test('importing an answer: the same item outside the pack is known, and nothing found is never said as «تازه است» (§۹۲)', () => {
  const nodes = [{ id: 'root', workspaceId: 'w', label: 'ریشه', parentId: null, order: 0, kind: 'section' }] as never;
  const at = '2026-01-01T00:00:00Z';
  const mk = (id: string, title: string, content: string) => ({ id, title, content, type: 'Fact', nodeId: 'root', status: 'Confirmed', workspaceId: 'w', provenance: 'User Input', version: 1, createdAt: at, updatedAt: at });
  const objects = [mk('in', 'رنگ دیوار', 'دیوار سفید است'), mk('out', 'ساعت کاری', 'دفتر از ۹ تا ۵ باز است')] as never;
  const blocks = (t: string) => parseByHeadings(t)!;
  const same = [...mapAnswer(blocks('## Fact: ساعت کاری\nدفتر از ۹ تا ۵ باز است'), { objects, nodes, pack: [{ id: 'in', version: 1 }] } as never).values()][0];
  assert.deepEqual([same.action, same.targetId], ['duplicate', 'out']);
  const none = [...mapAnswer(blocks('## Fact: باغچه\nدو درخت انار کاشتیم'), { objects, nodes } as never).values()][0];
  assert.equal(none.action, 'new');
  assert.doesNotMatch(none.reason, /تازه است/);
});
