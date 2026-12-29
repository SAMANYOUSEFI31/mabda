import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as shapes from './lineShape';

const { HEADING_LINE, OPTION_LINE, TABLE_LINE, TYPED_ITEM } = shapes;

test('each shape reads the line a person or a tool writes, and leaves its neighbour alone', () => {
  assert.equal(TABLE_LINE.test(' | الف | ۱ | '), true); assert.equal(TABLE_LINE.test('الف | ب'), false);
  assert.deepEqual(HEADING_LINE.exec('## قیمت پایه ##')?.slice(1), ['##', 'قیمت پایه']); assert.equal(HEADING_LINE.test('#برچسب'), false);
  for (const l of ['- نان', '• نان', '– نان', '۱. نان', '2) نان', '\u200f- نان']) assert.equal(l.replace(TYPED_ITEM, ''), 'نان', l);
  assert.equal(TYPED_ITEM.test('۱٫۵ لیتر'), false);
  for (const l of ['- آنلاین', 'گزینهٔ', 'گزینه ۲: حضوری']) assert.equal(OPTION_LINE.test(l), l !== 'گزینهٔ', l);
});

test('a shape is written once: the same pattern in another file is a second owner of one rule', () => {
  const plain = (src: string) => src.replace(/[\u200c-\u200f]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`).replace(/\(\?:/g, '(');
  const own = Object.values(shapes).filter((r) => r instanceof RegExp).map((r) => `/${plain(r.source)}/`);
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'server'], { encoding: 'utf8' }).split('\n')
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !['src/core/lineShape.ts', 'server/db/migrations.ts'].includes(f));
  assert.ok(files.length > 200);
  assert.deepEqual(files.filter((f) => { const s = plain(readFileSync(f, 'utf8')); return own.some((o) => s.includes(o)) || /\/\^\\s\*\(?(`{3}|~{3})/.test(s); }), [], 'read it from src/core/lineShape.ts');
});
