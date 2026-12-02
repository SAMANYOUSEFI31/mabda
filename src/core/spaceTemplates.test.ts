import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_START_TEMPLATES, chooseStartTemplate, firstSteps, templatePreview, templatesFor } from './spaceTemplates';
import { purposeOf, startTemplateFor } from './specs';
import { templateTree } from './startTemplate';
import { quickStartQuestions } from './quickStartSummary';

const PURPOSES = ['personal', 'work', 'project', 'other'] as const;
const BUSINESS = /کسب‌وکار|کسب و کار|مشتری|بازاریابی|فروش|برند|آفر/;

test('the kind of space and its tree are two choices: every kind offers its default first and «خالی» (the blank start) last (decisions §۵۹)', () => {
  for (const p of PURPOSES) {
    const list = templatesFor(p);
    assert.equal(list[0].id, startTemplateFor(p).id, p);
    assert.equal(list.at(-1)!.id, 'blank', p);
    assert.equal(new Set(list.map((t) => t.id)).size, list.length, `${p}: unique ids`);
  }
  assert.deepEqual(templatesFor('other').map((t) => t.id), ['blank']);
  // at most five choices in one list (Hick): the work list is the longest
  assert.ok(PURPOSES.every((p) => templatesFor(p).length <= 5));
});

test('a template id is never trusted: one of another kind, or unknown, falls back to the kind\'s default', () => {
  assert.equal(chooseStartTemplate('personal', 'services').id, 'personal');
  assert.equal(chooseStartTemplate('work', 'services').id, 'services');
  assert.equal(chooseStartTemplate('work', 'blank').id, 'blank');
  assert.equal(chooseStartTemplate(undefined, '<x>').id, 'default');
  assert.equal(chooseStartTemplate('other', 'default').id, 'blank');
});

test('a personal or project space is never offered a business tree or business examples (audience.md)', () => {
  for (const p of ['personal', 'project'] as const) {
    for (const t of templatesFor(p)) {
      const all = [t.title, t.description, ...templatePreview(t).map((r) => r.label), ...t.samples.map((x) => x.title + x.content)].join('\n');
      assert.doesNotMatch(all, BUSINESS, `${p}/${t.id}`);
    }
  }
});

test('every grey example names a node key of ITS OWN template (no guessing at the ids of a tree she changed)', () => {
  for (const t of ALL_START_TEMPLATES) {
    const keys = new Set(templateTree(t).map((n) => n.id));
    for (const x of t.samples) assert.ok(keys.has(x.node), `${t.id}: ${x.node}`);
    assert.ok(t.samples.every((x) => x.content.startsWith('مثال:')), t.id);
    assert.equal(new Set(t.samples.map((x) => `${x.node}|${x.title}`)).size, t.samples.length, `${t.id}: no duplicate (node, title)`);
  }
  // every template but «بدون قالب» carries 4 to 8 examples, so the box shows for every kind of space
  for (const t of ALL_START_TEMPLATES) assert.ok(t.id === 'blank' ? t.samples.length === 0 : t.samples.length >= 4 && t.samples.length <= 8, `${t.id}: ${t.samples.length}`);
});

test('quick start still lands in a branch every DEFAULT tree has; another template only moves an answer to the first section', () => {
  for (const p of PURPOSES) {
    const tree = templateTree(startTemplateFor(p));
    const branches = new Set(tree.map((n) => n.id));
    for (const q of quickStartQuestions(p, tree, tree[0].id)) assert.ok(branches.has(q.nodeId), `${p}: ${q.nodeId}`);
  }
});

test('the old «خالی» is «دیگر»; anything unknown is no purpose', () => {
  assert.equal(purposeOf('empty'), 'other');
  assert.equal(purposeOf('work'), 'work');
  assert.equal(purposeOf('x'), undefined);
});

test('every start template is text the UI shows: none of the banned words', () => {
  const BANNED = (JSON.parse(readFileSync('src/ui/bannedWords.json', 'utf8')) as Array<{ pattern: string; flags: string; word: string }>).map((w) => ({ re: new RegExp(w.pattern, w.flags), word: w.word }));
  const texts = ALL_START_TEMPLATES.flatMap((t) => [t.title, t.description, ...templatePreview(t).map((r) => r.label), ...templateTree(t).map((n) => n.description ?? ''), ...t.samples.map((x) => `${x.title} ${x.content}`)]);
  const bad = texts.flatMap((x) => BANNED.filter((b) => b.re.test(x)).map((b) => `«${x}»: ${b.word}`));
  assert.deepEqual(bad, []);
});

test('a new space\'s first step fits its template: an example of its own, and its first sections only while they exist', () => {
  const all = (t: string, p: 'personal' | 'work' | 'project' | 'other') => new Map(templateTree(chooseStartTemplate(p, t)).map((n) => [n.id, n.label]));
  const shop = firstSteps('work', 'insta_shop', all('insta_shop', 'work'));
  assert.deepEqual(shop.sections.map((s) => s.label), ['کالاها', 'ارسال و پرداخت', 'صفحه و محتوا', 'لحن و اعتماد']);
  assert.match(shop.example, /پست/);
  const health = firstSteps('personal', 'health', new Map([['meds', 'داروهای مادر'], ['doctors', 'پزشک‌ها']]));
  assert.deepEqual(health.sections.map((s) => s.id), ['meds', 'doctors'], 'a section she removed is not offered');
  assert.equal(health.sections[0].label, 'داروهای مادر', 'a section she renamed is offered by her name');
  assert.deepEqual(firstSteps('other', 'blank', all('blank', 'other')).sections, [], 'one section: nothing to choose');
  for (const t of ALL_START_TEMPLATES) assert.ok(firstSteps(undefined, t.id, new Map()).example.length > 10);
});

test('no template example is an assumption kept as truth (assumptions live in «فکر», decisions §۵۸)', () => {
  for (const t of ALL_START_TEMPLATES) for (const x of t.samples) {
    assert.ok(['Fact', 'Decision', 'Constraint'].includes(x.type), `${t.id}: ${x.title}`);
    assert.ok(!('assumption' in x) && !/^مثال: (فرض|فرضم)/.test(x.content), `${t.id}: «${x.title}» reads as an assumption`);
  }
});
