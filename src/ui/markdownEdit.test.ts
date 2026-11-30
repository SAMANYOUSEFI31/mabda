import test from 'node:test';
import assert from 'node:assert/strict';
import { activeFormats, applyEdit, canIndent, doubleMarker, formatEdit, listEnter, pasteLink, tableMarkdown } from './markdownEdit.ts';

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

test('subheading is ####: a heading becomes it, a second press takes it away; each control is on only for its own level', () => {
  assert.equal(run('subheading', '### خرید', 5).out, '#### خرید');
  assert.equal(run('subheading', '#### خرید', 6).out, 'خرید');
  assert.equal(run('heading', '#### خرید', 6).out, '### خرید');
  assert.deepEqual([...activeFormats('### خرید', 5, 5)], ['heading']);
  assert.deepEqual([...activeFormats('#### خرید', 6, 6)], ['subheading']);
  assert.deepEqual([...activeFormats('## خرید', 4, 4)], [], 'a pasted level is neither');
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

test('quote: each line, a second press takes it away, an empty line keeps the next paragraph out', () => {
  const a = run('quote', 'گفت: «زود بیا»\nبعد رفت', 2);
  assert.equal(a.out, '> گفت: «زود بیا»\n\nبعد رفت');
  assert.deepEqual([...activeFormats(a.out, 3, 3)], ['quote']);
  assert.equal(run('quote', '> یک', 3).out, 'یک');
  assert.equal(run('quote', 'یک\nدو', 0, 6).out, '> یک\n> دو');
  const e = run('quote', '', 0);
  assert.equal(e.out, '> ');
  assert.equal(e.caret, 2);
});

test('Enter in a quote continues it; on an empty quote line it ends', () => {
  const ed = listEnter('> الف', '> الف\n', 5)!;
  assert.equal(applyEdit('> الف\n', ed), '> الف\n> ');
  const end = listEnter('> الف\n> ', '> الف\n> \n', 8)!;
  assert.equal(applyEdit('> الف\n> \n', end), '> الف\n\n');
});

test('link: words get the address part selected; an address gets the caret for its words; nothing gives []', () => {
  const a = run('link', 'این سند را ببین', 4, 7);
  assert.equal(a.out, 'این [سند](https://) را ببین');
  assert.equal(a.sel, 'https://');
  const u = run('link', 'https://mabda.ir', 3);
  assert.equal(u.out, '[](https://mabda.ir)');
  assert.equal(u.caret, 1);
  const n = run('link', 'الف ', 4);
  assert.equal(n.out, 'الف [](https://)');
  assert.equal(n.caret, 5);
});

test('a URL pasted over words makes a link, never over an address, a line break or inside a link', () => {
  const ed = pasteLink('سند ما', 0, 3, 'https://x.ir/a ')!;
  assert.equal(applyEdit('سند ما', ed), '[سند](https://x.ir/a) ما');
  assert.equal(pasteLink('سند', 0, 0, 'https://x.ir'), null);
  assert.equal(pasteLink('سند', 0, 3, 'متن'), null);
  assert.equal(pasteLink('https://a.ir', 0, 12, 'https://x.ir'), null);
  assert.equal(pasteLink('یک\nدو', 0, 5, 'https://x.ir'), null);
});

test('code: a word inline, several lines fenced, a second press takes it away', () => {
  assert.equal(run('code', 'کد API است', 4).out, 'کد `API` است');
  const f = run('code', 'a\nb', 0, 3);
  assert.equal(f.out, '```\na\nb\n```');
  assert.equal(run('code', f.out, 0, f.out.length).out, 'a\nb');
});

test('table: on an empty line it takes it, after a sentence it comes below with empty lines around', () => {
  const a = run('table', 'الف\n', 4);
  assert.equal(a.out, 'الف\n\n| ستون ۱ | ستون ۲ |\n| --- | --- |\n|  |  |\n|  |  |');
  assert.equal(a.sel, 'ستون ۱');
  const b = run('table', 'الف\nب', 1);
  assert.equal(b.out, 'الف\n\n| ستون ۱ | ستون ۲ |\n| --- | --- |\n|  |  |\n|  |  |\n\nب');
});

test('Tab: a sub-item by the width of the marker above, a numbered first child starts at 1; Shift+Tab back', () => {
  const t = '- الف\n- ب';
  assert.ok(canIndent(t, 7, 7));
  assert.ok(!canIndent('متن', 1, 1));
  const a = run('indent', t, 8);
  assert.equal(a.out, '- الف\n  - ب');
  assert.equal(run('outdent', a.out, 10).out, t);
  assert.equal(run('indent', '1. الف\n2. ب', 10).out, '1. الف\n   1. ب');
  assert.equal(run('indent', '- الف', 3).out, '- الف', 'the first item has nothing to be a child of');
});

test('a table from a spreadsheet', () => {
  assert.equal(tableMarkdown([['نام', 'قیمت'], ['چای', '۲۰|۳۰'], ['', '']]), '| نام | قیمت |\n| --- | --- |\n| چای | ۲۰\\|۳۰ |');
  assert.equal(tableMarkdown([['تنها']]), null);
});
