import test from 'node:test';
import assert from 'node:assert/strict';
import { carriesStructure, htmlToMarkdown, parseHtml, rowsToTable } from './htmlMarkdown.ts';

const md = (html: string, headings?: 'box' | 'keep') => htmlToMarkdown(parseHtml(html), { headings });

test('a copied page keeps headings, paragraphs, lists, tables, links, bold, quotes and code — all of it, in order', () => {
  const html = '<meta charset="utf-8"><h2>برنامه</h2><p>متن با <a href="https://x.ir/a">پیوند</a> و <strong>پررنگ</strong>.</p>'
    + '<ul><li>یک<ul><li>زیر</li></ul></li><li>دو</li></ul><h3>جدول</h3>'
    + '<table><thead><tr><th>بخش</th><th>هزینه</th></tr></thead><tbody><tr><td><p>تبلیغات</p></td><td>۴۵ | میلیون</td></tr></tbody></table>'
    + '<p>پس از جدول</p><blockquote><p>نقل</p></blockquote><pre>a  b\nc</pre><p>خط<br>دوم &amp; سوم</p><script>x()</script>';
  assert.equal(md(html), [
    '### برنامه', 'متن با [پیوند](https://x.ir/a) و **پررنگ**.', '- یک\n  - زیر\n- دو', '#### جدول',
    '| بخش | هزینه |\n| --- | --- |\n| تبلیغات | ۴۵ \\| میلیون |', 'پس از جدول', '> نقل', '```\na  b\nc\n```', 'خط\nدوم & سوم',
  ].join('\n\n'));
});

test('headings: two levels in a box (the shallowest is «تیتر»), the real levels in a document', () => {
  assert.equal(md('<h1>الف</h1><h2>ب</h2><h4>ج</h4>'), '### الف\n\n#### ب\n\n#### ج');
  assert.equal(md('<h1>الف</h1><h2>ب</h2>', 'keep'), '# الف\n\n## ب');
});

test('Google Docs: the whole copy wrapped in a «not bold» <b> is not bold; a bold span is', () => {
  assert.equal(md('<b style="font-weight:normal;" id="docs-internal-guid-1"><p><span style="font-weight:700">مهم</span> است</p><ol><li><p>اول</p></li><li><p>دوم</p></li></ol></b>'),
    '**مهم** است\n\n1. اول\n2. دوم');
});

test('a one-row or one-column table is a layout box: its cells as paragraphs; a link to itself is the address', () => {
  assert.equal(md('<table><tr><td>تنها</td><td>دو</td></tr></table>'), 'تنها\n\nدو');
  assert.equal(md('<a href="https://mabda.ir">https://mabda.ir</a>'), 'https://mabda.ir');
  assert.equal(md('<a href="javascript:x()">نه</a>'), 'نه');
});

test('carriesStructure: only a shape the plain text would lose', () => {
  assert.equal(carriesStructure('یک بند با **پررنگ**'), false);
  assert.equal(carriesStructure('بند\n\nبند دوم'), false);
  for (const s of ['### تیتر', '- یک\n- دو', '1. یک', '| a | b |\n| --- | --- |\n| 1 | 2 |', '> نقل', '```\nx\n```', '[پیوند](https://x.ir)']) assert.ok(carriesStructure(s), s);
});

test('parseHtml: unclosed paragraphs and list items close like a browser closes them', () => {
  assert.equal(md('<p>یک<p>دو<ul><li>الف<li>ب</ul>'), 'یک\n\nدو\n\n- الف\n- ب');
});

test('a table from a spreadsheet: pipes escaped, empty rows dropped, one cell is not a table', () => {
  assert.equal(rowsToTable([['نام', 'قیمت'], ['چای', '۲۰|۳۰'], ['', '']]), '| نام | قیمت |\n| --- | --- |\n| چای | ۲۰\\|۳۰ |');
  assert.equal(rowsToTable([['تنها']]), null);
  assert.equal(htmlToMarkdown(parseHtml('<style>td{}</style><table><tr><td>نام</td><td>قیمت</td></tr><tr><td>چای</td><td>۲۰</td></tr></table>')), '| نام | قیمت |\n| --- | --- |\n| چای | ۲۰ |');
});

test('parseHtml: skips multi-megabyte data-URI images and malformed attributes in linear time', () => {
  const t0 = Date.now();
  const bigImg = `<img src="data:image/png;base64,${'A'.repeat(4_000_000)}" alt="logo" broken=unclosed>`;
  const out = htmlToMarkdown(parseHtml(`<h1>عنوان</h1>${bigImg}<p>متن اصلی سند.</p>`), { headings: 'keep' });
  assert.equal(out, '# عنوان\n\nمتن اصلی سند.');
  assert.ok(Date.now() - t0 < 500);
  assert.equal(htmlToMarkdown(parseHtml('<p>شرط i<n است و a<b+c>d برقرار است</p><p><i>مهم</i> و x > 0</p>')), 'شرط i<n است و a<b+c>d برقرار است\n\nمهم و x > 0');
});
