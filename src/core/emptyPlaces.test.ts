import assert from 'node:assert/strict';
import test from 'node:test';
import type { ContextObject, TreeNode } from '../types';
import { emptyHeadings, emptySections } from './emptyPlaces';
import { scopeSeeds } from './packScope';

const nodes = [['me', null], ['home', null], ['rent', 'home'], ['plans', null], ['trip', 'plans']].map(([id, parentId], order) => ({ id, parentId, label: id, order })) as unknown as TreeNode[];
const o = (nodeId: string, p: Partial<ContextObject> = {}) => ({ id: `${nodeId}-${Math.random()}`, type: 'Fact', status: 'Confirmed', title: 't', content: 'c', nodeId, version: 1, ...p }) as ContextObject;
const at = (picked: string[], withChildren: boolean, objects: ContextObject[]) => emptySections(scopeSeeds(nodes, picked, withChildren), objects, nodes);

test('§۱۲۹ a picked section is empty only when nothing sits in it', () => {
  const objs = [o('rent')];
  assert.deepEqual(at(['me', 'home', 'plans'], true, objs), ['me', 'plans'], 'what is in a sub-section counts when it is read too');
  assert.deepEqual(at(['home'], false, objs), ['home'], 'alone, the section itself holds nothing');
  assert.deepEqual(at(['me'], true, [o('home', { alsoIn: ['me'] })]), [], 'an item that is also here is here');
});

test('§۱۲۹ what is there but stays out of the text is not «empty»: the request says why it stayed out', () => {
  assert.deepEqual(at(['me'], true, [o('me', { status: 'Proposed' })]), []);
  assert.deepEqual(at(['me'], true, [o('me', { validUntil: '2020-01-01' })]), []);
  assert.deepEqual(at(['me'], true, [o('me', { status: 'Archived' }), o('me', { status: 'Superseded' }), o('me', { sample: true })]), ['me']);
});

test('§۱۲۹ the whole space: each empty branch once, by its top', () => {
  assert.deepEqual(at([], true, [o('rent')]), ['me', 'plans']);
  assert.deepEqual(at([], true, [o('trip')]), ['me', 'home']);
});

test('§۱۲۹ a heading is empty by the shape of the text alone', () => {
  assert.deepEqual(emptyHeadings('مقدمه\n\n## روز اول\n\nحرکت\n\n## روز دوم\n\n## روز سوم\nبازار\n\n## هزینه‌ها\n'), ['روز دوم', 'هزینه‌ها']);
  assert.deepEqual(emptyHeadings('مقدمه\n## برنامه\n### صبح\nکوه\n### عصر'), ['عصر'], 'a heading over sub-headings is not empty');
  assert.deepEqual(emptyHeadings('مقدمه\n## **الف**\n---\n## ب\nمتن'), ['الف'], 'a rule is not content');
});

test('§۱۲۹ silent where a heading may not be a part at all', () => {
  assert.deepEqual(emptyHeadings('# سفر یزد\n# روز اول\nبادگیرها'), [], 'the first heading may be the title');
  assert.deepEqual(emptyHeadings('مقدمه\n## جدول\n| الف | ب |\n|---|---|\n## کد\n```\n## نه تیتر\n```\n## عکس\n![](x)'), []);
  assert.deepEqual(emptyHeadings('مقدمه\n##\n## ب\nمتن\n#برچسب'), [], 'a heading with no name has nothing to be called by');
  assert.deepEqual(emptyHeadings(''), []);
});

test('§۱۲۹ text only under the sub-headings, a list, a table, a picture or a link: each fills the heading above it', () => {
  assert.deepEqual(emptyHeadings('مقدمه\n## برنامه\n### صبح\nکوه\n### عصر\nبازار'), []);
  for (const under of ['- نان\n- شیر', '۱. اول', '| الف | ب |\n|---|---|\n| ۱ | ۲ |', '![نقشه](https://x.ir/a.png)', '[نقشه](https://x.ir)', 'https://x.ir', '> نقل', '- [ ] بلیت'])
    assert.deepEqual(emptyHeadings(`مقدمه\n## بخش\n\n${under}\n\n## بعدی\nمتن`), [], under);
});
