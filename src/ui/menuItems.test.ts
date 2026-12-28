import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterMenuItems, tidyMenuItems } from './Overlay.tsx';
import type { MenuItem } from './Overlay.tsx';

const row = (label: string): MenuItem => ({ label, onSelect: () => {} });
const shape = (list: MenuItem[]) => list.map((i) => (i.divider ? (i.heading ? `—${i.heading}` : '—') : String(i.label)));

test('a menu never opens or ends with a plain line, and two lines in a row are one', () => {
  assert.deepEqual(shape(tidyMenuItems([{ divider: true }, row('a'), { divider: true }, { divider: true }, row('b'), { divider: true }])), ['a', '—', 'b']);
});

test('the line that has a heading wins when two meet (a group left out by a condition leaves no double line)', () => {
  assert.deepEqual(shape(tidyMenuItems([row('a'), { divider: true }, { divider: true, heading: 'چیدمان' }, row('b')])), ['a', '—چیدمان', 'b']);
});

test('a heading may open a menu (its line is not drawn by the menu)', () => {
  assert.deepEqual(shape(tidyMenuItems([{ divider: true, heading: 'افزودن' }, row('a')])), ['—افزودن', 'a']);
});

test('the search of a long menu finds a name however its digits and letters are typed, and keeps the rows that always stay', () => {
  const names = ['فروشگاه ۱۲', 'مشاورهٔ مالی', 'برنامه\u200cریزی سفر', 'یادگیری'];
  const menu = [...names.map(row), { divider: true }, { ...row('فضای تازه…'), keep: true }];
  const found = (q: string) => shape(filterMenuItems(menu, q)).slice(0, -1);
  for (const [q, name] of [['12', 0], ['۱۲', 0], ['١٢', 0], ['مشاوره', 1], ['مشاورۀ', 1], ['مالي', 1], ['برنامه ریزی', 2], ['سفر برنامه', 2], ['يادگيري', 3]] as const) assert.deepEqual(found(q), [names[name]], q);
  assert.equal(filterMenuItems(menu, 'نیست').length, 1);
  assert.equal(filterMenuItems(menu, ' ').length, menu.length);
});
