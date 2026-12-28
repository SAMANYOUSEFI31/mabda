import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { splitBlock } from './answerStructure.ts';
import { rowsToTable } from './htmlMarkdown.ts';
import { guessTitle, isAutoTitle } from './knowledgeGuess.ts';
import { markdownPlain } from './markdownPlain.ts';
import { partsOf } from './outputParts.ts';
import { rowCells } from './tableRow.ts';

// what stands in a row, however it is written. The screen (GFM) draws these same cells
const ROWS: Array<[name: string, row: string, cells: string[]]> = [
  ['plain', '| الف | ب | ۱۰ |', ['الف', 'ب', '۱۰']],
  ['a pipe of its own', '| الف \\| ب | ج | ۱۰ |', ['الف | ب', 'ج', '۱۰']],
  ['a pipe of its own at the end', '| الف | ج | ب \\| |', ['الف', 'ج', 'ب |']],
  ['an empty cell keeps its place', '| الف |  | ۱۰ |', ['الف', '', '۱۰']],
  ['an empty first cell', '| | ب | ۱۰ |', ['', 'ب', '۱۰']],
  ['a pipe inside code, written as one', '| `x \\| y` | ب | ۱۰ |', ['`x | y`', 'ب', '۱۰']],
  ['a backslash that is only a backslash', '| الف \\\\| ب | ۱۰ |', ['الف \\\\', 'ب', '۱۰']],
];
const HEAD = '| نام | شهر | قیمت |\n| --- | --- | --- |';

test('rowCells: the cells of a row', () => {
  for (const [name, row, cells] of ROWS) assert.deepEqual(rowCells(row), cells, name);
  // the pipes at the two edges are optional
  assert.deepEqual(rowCells('الف | ب \\| ج'), ['الف', 'ب | ج']);
  assert.deepEqual(rowCells('| الف | ب'), ['الف', 'ب']);
  assert.deepEqual(rowCells('| الف | ب \\|'), ['الف', 'ب |']);
  // inside code a bare pipe divides too: the screen draws two cells
  assert.deepEqual(rowCells('| `x | y` |'), ['`x', 'y`']);
});

test('the screen draws the same cells', () => {
  for (const [name, row, cells] of [...ROWS, ['a bare pipe inside code', '| `x | y` | ب |', ['`x', 'y`', 'ب']] as const]) {
    const html = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm], children: `${HEAD}\n${row}` }));
    const drawn = [...html.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((m) => m[1].replace(/<[^>]+>/g, ''));
    const plain = cells.map((c) => c.replace(/^`(.*)`$/, '$1').replace(/\\\\/g, '\\'));
    assert.deepEqual(drawn, plain, name);
    assert.deepEqual(rowCells(row), cells, name);
  }
});

test('every reader of a table sees the same cells', () => {
  for (const [name, row, cells] of ROWS) {
    const said = cells.filter(Boolean);
    const [part] = splitBlock({ id: 'b', kind: 'Fact', title: '', markdown: `${HEAD}\n${row}\n| د | ه | ۲۰ |`, method: 'structure' } as never)!;
    const names = ['نام', 'شهر', 'قیمت'];
    assert.equal(part.markdown, cells.map((c, i) => (c ? `- **${names[i]}:** ${c}` : '')).filter(Boolean).join('\n'), `import: ${name}`);
    assert.deepEqual(partsOf(`${row}\n| --- | --- | --- |\n| ۱ | ۲ | ۳ |`)[0].table!.columns, cells, `pieces of an output: ${name}`);
    const words = said.map((c) => c.replace(/`/g, '').replace(/\\\\/g, '\\')).join('، ');
    assert.equal(markdownPlain(row), words, `plain words: ${name}`);
  }
  assert.equal(guessTitle('| نام \\| شهر | قیمت |\n| --- | --- |\n| ۱ | ۲ |'), 'نام | شهر، قیمت');
});

test('a title taken from a table before this rule is still the text\'s own', () => {
  const text = '| نام \\| شهر | قیمت |\n| --- | --- |\n| ۱ | ۲ |';
  assert.ok(isAutoTitle('نام \\، شهر، قیمت', text));
  assert.ok(!isAutoTitle('قیمت شهرها', text));
});

test('a table that was written is read back whole', () => {
  const rows = [['نام', 'قیمت'], ['چای | سبز', '۲۰'], ['x\\|y', '۳۰']];
  const lines = rowsToTable(rows)!.split('\n');
  assert.deepEqual([0, 2, 3].map((i) => rowCells(lines[i]).length), [2, 2, 2]);
  assert.equal(markdownPlain(lines[3]), 'x\\|y، ۳۰');
});
