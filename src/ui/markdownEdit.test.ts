import test from 'node:test';
import assert from 'node:assert/strict';
import { activeFormats, applyEdit, doubleMarker, formatEdit, listEnter } from './markdownEdit.ts';

const run = (op: Parameters<typeof formatEdit>[0], text: string, s: number, e = s) => {
  const ed = formatEdit(op, text, s, e);
  const out = applyEdit(text, ed);
  return { out, sel: out.slice(ed.selStart, ed.selEnd), caret: ed.selStart };
};

test('bullet on one line, caret keeps its place, a second press takes it away', () => {
  const a = run('bullet', 'شیر\nنان', 1);
  assert.equal(a.out, '- شیر\nنان');
  assert.equal(a.caret, 3);
  const b = run('bullet', a.out, a.caret);
  assert.equal(b.out, 'شیر\nنان');
  assert.equal(b.caret, 1);
});

test('bullet on an empty line writes the marker to start typing', () => {
  const a = run('bullet', 'الف\n', 4);
  assert.equal(a.out, 'الف\n- ');
  assert.equal(a.caret, 6);
});

test('numbers over several lines skip blank lines and replace bullets', () => {
  const t = '- یک\n\nدو\nسه';
  const a = run('number', t, 0, t.length);
  assert.equal(a.out, '1. یک\n\n2. دو\n3. سه');
  assert.equal(a.sel, a.out);
  assert.deepEqual([...activeFormats(a.out, 0, a.out.length)], ['number']);
  assert.equal(run('number', a.out, 0, a.out.length).out, 'یک\n\nدو\nسه');
});

test('a selection that ends right after a line break does not take the next line', () => {
  const t = 'یک\nدو\nسه';
  assert.equal(run('bullet', t, 0, 6).out, '- یک\n- دو\nسه');
});

test('heading is ### with no indentation, replaces a list marker, toggles off', () => {
  assert.equal(run('heading', '  - خرید', 5).out, '### خرید');
  assert.equal(run('heading', '### خرید', 5).out, 'خرید');
  assert.equal(run('heading', '# خرید', 3).out, '### خرید');
});

test('bold: the word under the caret, a selection, a second press, an empty pair', () => {
  const a = run('bold', 'یک کلمه‌ٔ مهم', 4);
  assert.equal(a.out, 'یک **کلمه‌ٔ** مهم');
  assert.equal(run('bold', a.out, a.caret).out, 'یک کلمه‌ٔ مهم');
  const t = 'این خیلی مهم است';
  const s = run('bold', t, 3, 13);
  assert.equal(s.out, 'این **خیلی مهم** است');
  assert.equal(s.sel, 'خیلی مهم');
  assert.equal(run('bold', s.out, 6, 14).out, t);
  const e = run('bold', 'الف ', 4);
  assert.equal(e.out, 'الف ****');
  assert.equal(e.caret, 6);
});

test('bold over two lines wraps each line, leaves blank lines', () => {
  assert.equal(run('bold', 'یک\n\nدو', 0, 6).out, '**یک**\n\n**دو**');
});

test('Enter in a list continues it', () => {
  const prev = '- شیر';
  const next = '- شیر\n';
  const ed = listEnter(prev, next, 5)!;
  assert.equal(applyEdit(next, ed), '- شیر\n- ');
  assert.equal(ed.selStart, 8);
  const n = listEnter('1. یک', '1. یک\n', 5)!;
  assert.equal(applyEdit('1. یک\n', n), '1. یک\n2. ');
  const ind = listEnter('  * a', '  * a\n', 5)!;
  assert.equal(applyEdit('  * a\n', ind), '  * a\n  * ');
});

test('Enter in the middle of an item splits it into two items', () => {
  const prev = '- شیر و نان';
  const at = 6;
  const next = prev.slice(0, at) + '\n' + prev.slice(at);
  const ed = listEnter(prev, next, at)!;
  assert.equal(applyEdit(next, ed), '- شیر \n- و نان');
});

test('Enter on an empty item ends the list with the empty line Markdown needs, caret after it', () => {
  const prev = '- شیر\n- ';
  const next = prev + '\n';
  const ed = listEnter(prev, next, prev.length)!;
  const out = applyEdit(next, ed);
  assert.equal(out, '- شیر\n\n');
  assert.equal(ed.selStart, out.length);
});

test('anything other than one line break is left alone', () => {
  assert.equal(listEnter('- a', '- ab', 3), null);
  assert.equal(listEnter('- a', '- a\n\n', 3), null);
  assert.equal(listEnter('متن', 'متن\n', 3), null);
  assert.equal(listEnter('### تیتر', '### تیتر\n', 8), null);
});

test('her own marker typed after the one the list began: one marker, hers', () => {
  const t = 'الف\n- - ';
  const ed = doubleMarker(t, t.length)!;
  assert.equal(applyEdit(t, ed), 'الف\n- ');
  assert.equal(ed.selStart, 6);
  const n = '- 1. ';
  assert.equal(applyEdit(n, doubleMarker(n, n.length)!), '1. ');
  const i = '  2. - ';
  assert.equal(applyEdit(i, doubleMarker(i, i.length)!), '  - ');
  assert.equal(doubleMarker('- -', 3), null);
  assert.equal(doubleMarker('- a - ', 6), null);
  assert.equal(doubleMarker('- - x', 5), null);
});
