import test from 'node:test';
import assert from 'node:assert/strict';
import { parseByHeadings } from './answerParser';
import { looksStructured, parseByStructure } from './answerStructure';
import { emptyHeadings } from './emptyPlaces';
import { markdownPlain, sayTables } from './markdownPlain';
import { partsOf } from './outputParts';
import { nestHeadings } from './contextMarkdown';

/** «```» and «~~~» say the same thing: what stands between them is code, whatever it looks like. Goal: no reader takes a line of code for
 *  an item, a heading or a table, and none loses an item because of a mark that only looked like the end of the block. */
const titles = (t: string) => parseByHeadings(t)?.map((b) => b.title) ?? null;
const between = (open: string, close = open) => `## Fact: قیمت\nمتن\n${open}\n## Fact: نمونه\n${close}\n\n## Decision: ارسال\nرایگان`;

test('an item of an answer is never read from inside a block of code, whichever mark opened it', () => {
  for (const m of ['```', '~~~', '````', '~~~~']) assert.deepEqual(titles(between(m)), ['قیمت', 'ارسال'], m);
  assert.deepEqual(titles(between('~~~md', '~~~')), ['قیمت', 'ارسال']);
});

test('the other mark inside a block is a line of code, not its end; nor is a shorter one, nor one with a name after it', () => {
  for (const [outer, inner] of [['```', '~~~'], ['~~~', '```'], ['````', '```'], ['```', '```js']]) {
    assert.deepEqual(titles(between(`${outer}\n${inner}`, outer)), ['قیمت', 'ارسال'], `${inner} inside ${outer}`);
  }
});

test('a mark that is never closed hides no item: the rest of the answer is still read', () => {
  for (const m of ['```', '~~~']) {
    assert.deepEqual(titles(`## Fact: قیمت\n${m}\nکد\n\n## Decision: ارسال\nرایگان`), ['قیمت', 'ارسال'], m);
    assert.deepEqual(titles(`${m}\n## Fact: قیمت\nمتن\n\n## Decision: ارسال\nرایگان`)?.slice(-2), ['قیمت', 'ارسال'], `${m} before everything`);
    assert.deepEqual(parseByStructure(`# قیمت\n${m}\nکد\n\n# ارسال\nرایگان`)?.map((b) => b.title), ['قیمت', 'ارسال'], m);
  }
  // the lost end of one block does not undo the next one
  assert.deepEqual(titles(`## Fact: قیمت\n\`\`\`\nکد\n\n## Decision: ارسال\n~~~\n## Fact: نمونه\n~~~`), ['قیمت', 'ارسال']);
});

test('three marks around words in the middle of a line are not a block', () => {
  assert.deepEqual(titles('## Fact: قیمت\n```کد``` همین است\n\n## Decision: ارسال\nرایگان'), ['قیمت', 'ارسال']);
});

test('an answer that is one block of code is unwrapped, whichever mark and line end it came with', () => {
  for (const m of ['```', '~~~', '````']) for (const nl of ['\n', '\r\n']) {
    assert.deepEqual(titles([`${m}markdown`, '## Fact: قیمت', 'متن', '## Decision: ارسال', 'رایگان', m].join(nl)), ['قیمت', 'ارسال'], JSON.stringify(m + nl));
  }
});

test('the other readers of a text agree on where its code ends', () => {
  const t = (a: string, b: string) => `# نقشه\nمتن\n\n${a}\n${b}\n# درون کد\n| الف | ب |\n|---|---|\n| ۱ | ۲ |\n${a}\n\n# ادامه\nپایان`;
  for (const [a, b] of [['```', '~~~'], ['~~~', '```']]) {
    const text = t(a, b);
    assert.deepEqual(parseByStructure(text)?.map((p) => p.title), ['نقشه', 'ادامه']);
    assert.equal(looksStructured(`${a}\n${b}\n# درون کد\nیک\n${a}`), false);
    assert.deepEqual(emptyHeadings(`# الف\nمتن\n${a}\n${b}\n# درون کد\n${a}\n`), []);
    assert.match(markdownPlain(text), /# درون کد/, 'a line of code keeps its own signs');
    assert.match(sayTables(text), /\|---\|---\|/, 'a table inside code is code');
    assert.ok(!partsOf(text).some((p) => p.heading === 'درون کد' || p.kind === 'row'));
    assert.match(nestHeadings(text, 3), /\n# درون کد\n/);
  }
});
