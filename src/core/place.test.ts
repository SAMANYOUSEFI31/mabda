import test from 'node:test';
import assert from 'node:assert/strict';
import type { TreeNode } from '../types';
import { SECTION_VIEWS, isWhole, livingFilter, narrowed, sectionHash, sectionOfHash, sectionTitle, sessionHash, sessionOfHash, stepTo } from './place';
import type { Entry, Place } from './place';

const nodes = [{ id: 'biz', label: 'کسب‌وکار' }, { id: 's', label: 'فروش', parentId: 'biz' }, { id: 's1', label: 'تهران', parentId: 's' }, { id: 'm', label: 'بازار', parentId: 'biz' }] as TreeNode[];
const at = (nodeId: string, view: (typeof SECTION_VIEWS)[number] = 'summary', own = false): Place => ({ tab: 'section', section: { nodeId, view, own } });

/** the browser's history, moved the way usePlace moves it */
function browser() {
  const stack: Entry[] = [{ tab: 'home' }]; let here: Place = { tab: 'home' };
  const place = (e: Entry): Place => (e.section ? { tab: 'section', section: e.section } : e.session ? { tab: 'session', session: e.session } : { tab: e.tab ?? 'home' });
  return {
    go(to: Place) { const s = stepTo(here, stack.at(-1)!, to); if (s.how === 'back') stack.pop(); else if (s.how === 'push') stack.push(s.entry); else stack[stack.length - 1] = s.entry; here = to; assert.deepEqual(place(stack.at(-1)!), to, 'the entry on top is always the place on the screen'); return this; },
    dialog() { stack.push({ ...stack.at(-1)!, mbOverlay: true }); return this; },
    back() { stack.pop(); here = place(stack.at(-1)!); return here; },
    get depth() { return stack.length; },
  };
}

test('an address says the section, the list and the reach, and is read back as the same place', () => {
  for (const view of SECTION_VIEWS) for (const own of [true, false]) {
    const s = { nodeId: 'بخش &یک=۱', view, own };
    assert.deepEqual(sectionOfHash(sectionHash(s)), s);
  }
  // a link of before this page had the section only: it opens that section
  assert.deepEqual(sectionOfHash('#node=s'), { nodeId: 's', view: 'summary', own: false });
  assert.deepEqual(sectionOfHash('#node=s&view=nowhere'), { nodeId: 's', view: 'summary', own: false });
  for (const bad of ['', '#o-12', '#node=%E0%A4%A']) assert.equal(sectionOfHash(bad), null);
});

test('the title says the kind, the section and the reach', () => {
  const t = (p: Place) => sectionTitle(nodes, p.section!);
  assert.equal(t(at('s', 'outputs')), 'خروجی‌های فروش و زیربخش‌ها');
  assert.equal(t(at('s', 'outputs', true)), 'خروجی‌های خود فروش');
  assert.equal(t(at('s')), 'فروش و زیربخش‌ها');
  assert.equal(t(at('s', 'summary', true)), 'فقط فروش');
  assert.equal(t(at('m', 'notes')), 'یادداشت‌های بازار'); // nothing under it: there is one reach, so none is said
});

test('back: any main page goes to Home, however many she passed through', () => {
  const b = browser().go({ tab: 'notes' }).go({ tab: 'thinking' }).go({ tab: 'assets' });
  assert.equal(b.depth, 2);
  assert.deepEqual(b.back(), { tab: 'home' });
  assert.equal(browser().go({ tab: 'notes' }).go({ tab: 'home' }).depth, 1); // pressing «خانه» leaves no second Home behind
});

test('back from a section goes to where it was opened from; its lists are one step over its summary', () => {
  const b = browser().go({ tab: 'context' }).go(at('s')).go(at('s', 'thoughts')).go(at('s', 'outputs')).go(at('s', 'outputs', true));
  assert.deepEqual(b.back(), at('s'));
  assert.deepEqual(b.back(), { tab: 'context' });
  assert.deepEqual(b.back(), { tab: 'home' });
});

test('back from a sub-section goes to the section above it, and back from a main page opened there, to the section', () => {
  const b = browser().go(at('s')).go(at('s1')).go({ tab: 'thinking' });
  assert.deepEqual(b.back(), at('s1'));
  assert.deepEqual(b.back(), at('s'));
});

test('a dialog that sends her on leaves no step of its own', () => {
  const b = browser().go({ tab: 'context' }).dialog().go(at('s'));
  assert.deepEqual(b.back(), { tab: 'context' });
});

test('a session is a place of its own: back leads to where she opened it, and its address opens it again', () => {
  const s = (id: string): Place => ({ tab: 'session', session: id });
  const b = browser().go(at('s', 'thoughts')).go(s('t1'));
  assert.deepEqual(b.back(), at('s', 'thoughts'));
  const c = browser().go(s('t1')).go({ tab: 'notes' });
  assert.deepEqual(c.back(), s('t1'));
  assert.deepEqual(c.back(), { tab: 'home' });
  assert.equal(browser().go(s('t1')).go({ tab: 'home' }).depth, 1);
  assert.equal(sessionOfHash(sessionHash('فکر &۱')), 'فکر &۱');
  for (const bad of ['', '#node=s', '#session=%E0%A4%A']) assert.equal(sessionOfHash(bad), null);
});

test('one value holds what a list is narrowed to: a choice adds to the others, and another section starts with its sub-sections', () => {
  const f = narrowed({ kinds: ['idea'], label: 'بهار' }, { nodeId: 's' });
  assert.deepEqual(f, { kinds: ['idea'], label: 'بهار', own: undefined, nodeId: 's' });
  const own = narrowed(f, { own: true });
  assert.equal(own.own, true);
  assert.equal(narrowed(own, { label: undefined }).own, true, 'taking the label off leaves the section as it was');
  assert.equal(narrowed(own, { nodeId: 'm' }).own, undefined);
});

test('a filter brought back after its section was removed leaves the list whole, with the other choices; «بی‌بخش» is no section to lose', () => {
  assert.deepEqual(livingFilter({ nodeId: 'gone', own: true, label: 'بهار' }, nodes), { nodeId: undefined, own: undefined, label: 'بهار' });
  for (const nodeId of ['s', '', undefined]) { const f = { nodeId, label: 'بهار' }; assert.equal(livingFilter(f, nodes), f); }
});

test('a list is whole when nothing narrows it: a choice taken off leaves no trace, and «بی‌بخش» is a choice', () => {
  for (const f of [{}, { kinds: [], label: undefined, closed: false }, narrowed({ label: 'بهار' }, { label: undefined })]) assert.equal(isWhole(f), true);
  for (const f of [{ nodeId: '' }, { kinds: ['idea' as const] }, { closed: true }, { search: 'قیمت' }, { asks: true }]) assert.equal(isWhole(f), false, JSON.stringify(f));
});
