import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidyMenuItems } from './Overlay.tsx';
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
