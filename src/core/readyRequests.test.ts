import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASK_FIRST, READY_BY_TEMPLATE, READY_FOR_ALL, readyLine, readyRequestById, readyRequestsFor } from './readyRequests';
import { ALL_START_TEMPLATES } from './spaceTemplates';
import { isRequestKind } from './aiRequest';
import type { TemplateNode } from './startTemplate';
import type { TreeNode } from '../types';

const keysOf = (list: TemplateNode[]): string[] => list.flatMap((n) => [n.key, ...keysOf(n.children ?? [])]);
const nodesOf = (list: TemplateNode[], parentId?: string): TreeNode[] => list.flatMap((n, i) => [{ id: n.key, label: n.label, description: n.description, order: i, ...(parentId ? { parentId } : {}) } as TreeNode, ...nodesOf(n.children ?? [], n.key)]);

test('every ready request names only sections of ITS OWN template, has a real kind, and fits the request field (500)', () => {
  const ids = new Set<string>();
  for (const [tid, list] of Object.entries(READY_BY_TEMPLATE)) {
    const t = ALL_START_TEMPLATES.find((x) => x.id === tid);
    assert.ok(t, `«${tid}» is a start template`);
    const keys = new Set(keysOf(t!.nodes));
    assert.ok(list.length >= 2 && list.length <= 4, `${tid}: a few sharp ones, not a catalogue`);
    for (const x of list) {
      for (const s of x.sections) assert.ok(keys.has(s), `${x.id}: «${s}» is a section of «${tid}»`);
      assert.ok(x.sections.length > 0, `${x.id}: reads the sections it is about`);
    }
  }
  for (const x of [...Object.values(READY_BY_TEMPLATE).flat(), ...READY_FOR_ALL]) {
    assert.ok(!ids.has(x.id), `${x.id} is unique`); ids.add(x.id);
    assert.ok(isRequestKind(x.kind));
    assert.ok(readyLine(x).length <= 500, `${x.id}: ${readyLine(x).length} > 500`);
    assert.ok(x.title.split(' ').length <= 3, `${x.id}: a short name`);
    assert.notEqual(x.kind, 'question', `${x.id}: «سؤال» answers «نمی‌دانم» when the space is empty; ready work asks her instead`);
  }
});

test('a brand-new space is offered its own template first, with its own sections filled in, then the ones for every space', () => {
  for (const t of ALL_START_TEMPLATES) {
    const own = READY_BY_TEMPLATE[t.id];
    if (!own) {
      // a blank space: the work of its kind, with no section filled in (its tree is not the template's); kind «دیگر»: only the general
      for (const p of ['work', 'personal', 'project'] as const) {
        const g = readyRequestsFor(p, t.id, nodesOf(t.nodes));
        assert.equal(g[0].id, 'space', `${t.id} in a ${p} space: the work of its kind`);
        assert.ok(g[0].items.every((x) => x.scopeNodeIds.length === 0), `${t.id} in a ${p} space: no section filled in, the whole space`);
      }
      assert.deepEqual(readyRequestsFor('other', t.id, nodesOf(t.nodes)).map((g) => g.id), ['all']);
      continue;
    }
    // chooseStartTemplate only trusts an id of the purpose's own list; every template is in some purpose, try them all
    const any = (['work', 'personal', 'project', 'other'] as const).map((p) => readyRequestsFor(p, t.id, nodesOf(t.nodes))).find((g) => g[0]?.id === 'space' && g[0].items[0].id === own[0].id);
    assert.ok(any, `${t.id}: its own ready requests come first`);
    for (const x of any![0].items) assert.deepEqual(x.scopeNodeIds, own.find((o) => o.id === x.id)!.sections, `${x.id}: every section is still there`);
  }
});

test('precision: a section she renamed or deleted is never filled in (the request then reads the whole space), and a shop is never offered health work', () => {
  const shop = ALL_START_TEMPLATES.find((t) => t.id === 'insta_shop')!;
  const nodes = nodesOf(shop.nodes).filter((n) => n.id !== 'brand').map((n) => (n.id === 'offer' ? { ...n, label: 'تیم' } : n));
  const groups = readyRequestsFor('work', 'insta_shop', nodes);
  const dm = readyRequestById(groups, 'shop_dm')!;
  assert.deepEqual(dm.scopeNodeIds, [], 'offer renamed to «تیم», brand deleted: nothing filled in');
  assert.deepEqual(readyRequestById(groups, 'shop_captions')!.scopeNodeIds, ['product'], 'the untouched one stays');
  assert.equal(readyRequestById(groups, 'health_visit'), undefined, 'not offered outside its template');
  // the same name in another spelling (Arabic ی, extra space) is the same section
  const same = nodesOf(shop.nodes).map((n) => (n.id === 'product' ? { ...n, label: ' كالاها ' } : n));
  assert.deepEqual(readyRequestById(readyRequestsFor('work', 'insta_shop', same), 'shop_captions')!.scopeNodeIds, ['product', 'brand']);
  // an id from another space's template (a section she made herself whose id happens to be a key) never counts without the name
  const mine: TreeNode[] = [{ id: 'health', label: 'کسب‌وکار من', description: '', order: 0 } as TreeNode];
  assert.deepEqual(readyRequestById(readyRequestsFor('personal', 'health', mine), 'health_visit')!.scopeNodeIds, []);
});

test('every ready line ends by asking her first when the space lacks what the work needs, and says her answers come back as knowledge', () => {
  for (const x of [...Object.values(READY_BY_TEMPLATE).flat(), ...READY_FOR_ALL]) assert.ok(readyLine(x).endsWith(ASK_FIRST));
  assert.match(ASK_FIRST, /بپرس/);
  assert.match(ASK_FIRST, /قالب/);
});

test('a group is named by what it is about: the template she picked, or the kind of a space with none; never «این فضا»', () => {
  const names = (p: Parameters<typeof readyRequestsFor>[0], t?: string) => readyRequestsFor(p, t, []).map((g) => g.title);
  assert.deepEqual(names('personal', 'health'), ['برای سلامت و درمان', 'برای هر موضوع']);
  assert.deepEqual(names('work', 'blank'), ['برای کسب‌وکار', 'برای هر موضوع']);
  assert.deepEqual(names('project', 'blank'), ['برای پروژه', 'برای هر موضوع']);
  assert.deepEqual(names('personal', undefined), ['برای زندگی روزمره', 'برای هر موضوع']);
  assert.deepEqual(names('other', 'blank'), ['برای هر موضوع']);
});
