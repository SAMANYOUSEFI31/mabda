import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractText, FileExtractError } from './extract.ts';
import { fixMirroredBrackets, joinBreaks, pagesToMarkdown, readLine } from './pdfText.ts';
import type { PdfPiece } from './pdfText.ts';
import { brokenText } from './textSanity.ts';

const fx = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));

// fixtures/fa-source.md made into PDFs by two writers that store right-to-left text differently: Chromium («Save as PDF», one
// glyph per piece, presentation forms) and LibreOffice (words, visual order, marks drawn after their letter)
for (const [file, joined] of [['fa-chromium.pdf', true], ['fa-libreoffice.pdf', false]] as const) {
  test(`a Persian PDF from ${file} reads in reading order, as Markdown`, async () => {
    const md = await extractText(fx(file), file);
    assert.match(md, /^# برنام(?:ه\u0654?|\u06C0) فروش پاییز$/m, 'the title is a heading, its words in order');
    assert.match(md, /این سند دربار(?:ه\u0654?|\u06C0) فروش سه ماه آینده است\. هدف ما رسیدن به ۱۲۰ مشتری تازه تا پایان آذر است و بودج(?:ه\u0654?|\u06C0) تبلیغات 45 میلیون تومان است\./,
      'a wrapped paragraph is one paragraph, the number and the Latin digits in their place');
    assert.match(md, /^## کارهای اصلی$/m);
    assert.match(md, /راه‌?اندازی کمپین Instagram برای محصول جدید/, 'an English word inside a Persian line keeps its place');
    // LibreOffice laid this table out left to right (its first column on the left); the table reads as the page shows it
    assert.match(md, /\| (بخش|مسئول) \| هزینه \| (مسئول|بخش) \|\n\| --- \| --- \| --- \|/, 'the table is a table');
    assert.match(md, /\| ۴۵ میلیون \|/);
    assert.match(md, /کلمه‌?های English وسط آن جای درستی دارند یا جابه‌?جا می‌?شوند\.$/m);
    if (joined) assert.match(md, /خط‌ها/, 'a non-joiner the letter shapes prove is put back');
    assert.equal(brokenText(md), null);
    assert.doesNotMatch(md, /[ﭐ-﷿ﹰ-ﻼ]/, 'no presentation forms');
    assert.doesNotMatch(md, /-- 1 of 1 --/);
  });
}

test('an English PDF with a Persian phrase and a mixed table', async () => {
  const md = await extractText(fx('en-fa-chromium.pdf'), 'a.pdf');
  assert.match(md, /^# Quarterly plan$/m);
  assert.match(md, /The campaign name is «کمپین پاییز» and it starts in Azar\./);
  assert.match(md, /\| Item \| Owner \|\n\| --- \| --- \|\n\| Ads \| سارا \|\n\| Fair \| Ali \|/, 'the table keeps its columns: its direction is the whole table\'s');
});

test('the text the old reader made of a Persian PDF is caught as reversed, never shown', () => {
  assert.equal(brokenText(fx('fa-chromium.old-reader.txt').toString('utf8')), 'reversed');
});

test('brokenText: only what cannot be real writing', () => {
  const ok = 'این یک متن عادی است که برای آزمون نوشته شده و باید درست خوانده شود. ما از این متن برای سنجش استفاده می کنیم و با آن کار داریم.';
  assert.equal(brokenText(ok), null);
  assert.equal(brokenText([...ok].reverse().join('')), 'reversed');
  assert.equal(brokenText('Plain English text, nothing Persian at all, is never judged by Persian words.'), null);
  assert.equal(brokenText('  abc'), 'unmapped');
  assert.equal(brokenText('ÇíäÏå ÈÑäÇãå ÝÑæÔ ÓÇá ÂíäÏå ÈÇ ãÔÊÑí åÇí ÌÏíÏ æ ÞÏíãí ÈÑÇí åãå ßÇÑåÇ'), 'unmapped', 'a pre-Unicode Persian font read as Latin-1');
  assert.equal(brokenText(Array.from({ length: 40 }, (_, i) => (i % 2 ? 'م' : 'ن')).join(' ')), 'scattered');
  assert.equal(brokenText("%%%%%%B%%%%L%%%%&'M%%%%N%%%(%%%)6%%*%>%+%1%(+%,%%%-%B%./%% *3qcIVn0m r&'(sMt]^-aB"), 'unmapped');
  assert.equal(brokenText('(R12R8,M128F,M5F=SjMFT(R.=UV.K11225WXK=25kXF<.I25iX.2UVW612YZ.6HCMF+27258QC,W[1.(L\\)W6*1W2+S1CH'), 'unmapped');
  assert.equal(brokenText('{"workspaceId": "ws_123", "items": [{"id": "a1", "title": "Pricing", "price": 490000}]}'), null);
  assert.equal(brokenText('f(x) = a*x^2 + b*x + c; x_1 = (-b + sqrt(b^2 - 4*a*c)) / (2*a); y >= 0, z <= 100.'), null);
  assert.equal(fixMirroredBrackets('گزارش مطالعهٔ پیش از خواب )استثنای اختیاری('), 'گزارش مطالعهٔ پیش از خواب (استثنای اختیاری)');
  assert.equal(fixMirroredBrackets('گزارش )اول( و )دوم('), 'گزارش (اول) و (دوم)');
  assert.equal(fixMirroredBrackets('۱) مورد اول (توضیح)'), '۱) مورد اول (توضیح)');
  assert.equal(fixMirroredBrackets('تحلیل درونی )Internal) تحلیل بیرونی ) External)'), 'تحلیل درونی (Internal) تحلیل بیرونی (External)');
  assert.equal(fixMirroredBrackets('١. نقاط قوت )Strengths)'), '١. نقاط قوت (Strengths)');
});

test('readLine: right-to-left pieces in visual order → reading order; an English run keeps its own order', () => {
  const p = (str: string, x: number, w: number, dir = 'rtl'): PdfPiece => ({ str, x, y: 0, w, size: 10, dir });
  // visual left → right: «جدید» «Mabda» « » «Pro» «نسخه»; read: نسخه Mabda Pro جدید
  assert.equal(readLine([p('جدید', 0, 20), p('Mabda', 25, 25, 'ltr'), p(' ', 50, 3, 'ltr'), p('Pro', 53, 15, 'ltr'), p('نسخه', 73, 20)]), 'نسخه Mabda Pro جدید');
  // a mark the writer drew after its letter comes back behind it: «ٔه» → «هٔ»
  assert.equal(readLine([p('ٔه', 0, 0), p('برنام', 0.5, 20)]), 'برنامهٔ');
});

test('joinBreaks: the non-joiner only where the shapes prove it', () => {
  assert.equal(joinBreaks('ﻪﻫﺎ'), 'ه‌ها', 'a final heh followed by a letter was cut by a non-joiner');
  assert.equal(joinBreaks('ﻫﻪ'), 'هه', 'joined shapes stay joined');
  assert.equal(joinBreaks('ﺎﻫ'), 'اه', 'a letter that never joins forward says nothing');
});

test('pagesToMarkdown: a lone page number is the page\'s furniture; a bullet is a list item; aligned columns are a table', () => {
  const line = (y: number, parts: Array<[string, number, number]>, size = 10): PdfPiece[] => parts.map(([str, x, w]) => ({ str, x, y, w, size, dir: 'ltr' }));
  const md = pagesToMarkdown([[
    ...line(800, [['Title', 0, 60]], 16),
    ...line(780, [['• first item', 0, 60]]),
    ...line(765, [['• second item', 0, 70]]),
    ...line(740, [['Name', 0, 30], ['Cost', 100, 25]]),
    ...line(728, [['Tea', 0, 20], ['20', 100, 12]]),
    ...line(20, [['3', 300, 5]]),
  ]]);
  assert.equal(md, '# Title\n\n- first item\n- second item\n\n| Name | Cost |\n| --- | --- |\n| Tea | 20 |');
});

test('a PDF that is not a PDF is a clear Persian error', async () => {
  await assert.rejects(extractText(Buffer.from('not a pdf'), 'a.pdf'), FileExtractError);
});

test('a Word file keeps its headings, list and table (fixtures/fa-pandoc.docx, made from fa-source.md)', async () => {
  const md = await extractText(fx('fa-pandoc.docx'), 'a.docx');
  assert.match(md, /^# برنامهٔ فروش پاییز$/m);
  assert.match(md, /^- راه‌اندازی کمپین Instagram برای محصول جدید$/m);
  assert.match(md, /\| بخش \| هزینه \| مسئول \|\n\| --- \| --- \| --- \|\n\| تبلیغات \| ۴۵ میلیون \| سارا \|/);
});

test('readLine: numbers after Persian letters read in the line\'s direction, not as one left-to-right run (۸ - ۱۰, ۱، ۲، ۳)', () => {
  const p = (str: string, x: number, w: number, dir = 'rtl'): PdfPiece => ({ str, x, y: 0, w, size: 10, dir });
  // Chromium draws «ساعت ۸-۱۰» as ONE left-to-right piece in visual order: «۱۰-۸»
  assert.equal(readLine([p('۱۰-۸', 0, 20, 'ltr'), p(' ', 20, 3, 'ltr'), p('ساعت', 24, 20)]), 'ساعت ۸-۱۰');
  // «۱،۲،۳» with no spaces: the Persian comma joins the digits into one run (UAX #9 W4), drawn and read as written
  assert.equal(readLine([p('۱،۲،۳', 0, 20, 'ltr'), p(' ', 20, 3, 'ltr'), p('بخش', 24, 20)]), 'بخش ۱،۲،۳');
  // the same three numbers drawn as separate pieces with spaces between: «۸ - ۱۰»
  assert.equal(readLine([p('۱۰', 0, 10, 'ltr'), p(' ', 10, 3, 'ltr'), p('-', 13, 3, 'ltr'), p(' ', 16, 3, 'ltr'), p('۸', 19, 5, 'ltr'), p(' ', 24, 3, 'ltr'), p('ساعت', 27, 20)]), 'ساعت ۸ - ۱۰');
  assert.equal(readLine([p('۳', 0, 5, 'ltr'), p(' ', 5, 3, 'ltr'), p('،', 8, 3), p('۲', 11, 5, 'ltr'), p(' ', 16, 3, 'ltr'), p('،', 19, 3), p('۱', 22, 5, 'ltr'), p(' ', 27, 3, 'ltr'), p('بخش', 30, 20)]), 'بخش ۱، ۲، ۳');
  // a number with its own separators, and a number drawn glyph by glyph, stay whole
  assert.equal(readLine([p('۷۲٫۵', 0, 20, 'ltr'), p(' ', 20, 3, 'ltr'), p('وزن', 24, 15)]), 'وزن ۷۲٫۵');
  assert.equal(readLine([p('۱', 0, 5, 'ltr'), p('۰', 5, 5, 'ltr'), p(' ', 10, 3, 'ltr'), p('عدد', 14, 15)]), 'عدد ۱۰');
  // digits after Latin text are that text's own run: left to right
  assert.equal(readLine([p('Win 10 - 11', 0, 40, 'ltr'), p(' ', 40, 3, 'ltr'), p('نسخهٔ سیستم', 44, 50)]), 'نسخهٔ سیستم Win 10 - 11');
});

test('unifies two-eyed Heh (ھ/ہ) and Arabic Yeh/Kaf, avoids false ZWNJ before right-joined glyphs, and keeps RTL order with long English', () => {
  const p = (str: string, x: number, w: number, dir = 'rtl'): PdfPiece => ({ str, x, y: 0, w, size: 10, dir });
  assert.equal(joinBreaks('ﮪﺎ ﻭ ﺑﮫ ﺍﯾﻦ ﮔﺰﯾﻨﮫ'), 'ها و به این گزینه');
  assert.equal(joinBreaks('ﺑﺮﻧﺎﻣﻪﻫﺎ'), 'برنامه‌ها');
  assert.equal(pagesToMarkdown([[p('است', 0, 12), p('PostgreSQLConnectionPool', 14, 95, 'ltr'), p('سرویس', 111, 22)]]), 'سرویس PostgreSQLConnectionPool است');
  assert.equal(readLine([p('این', 0, 14), p('به', 15.5, 10)], true), 'به این');
  assert.equal(readLine([p('باشد', 0, 20), p('i', 25, 5, 'ltr'), p('>', 33, 6, 'ltr'), p('0', 42, 6, 'ltr'), p('وقتی', 53, 22)], true), 'وقتی i > 0 باشد');
  assert.equal(readLine([p('است', 0, 20), p('(', 25, 4, 'ltr'), p('v2', 29, 12, 'ltr'), p(')', 41, 4, 'ltr'), p('نسخه', 50, 22)], true), 'نسخه (v2) است');
  assert.equal(readLine([p('حلقه', 0, 20), p('در', 23, 10), p('[', 36, 4, 'ltr'), p('i', 40, 5, 'ltr'), p(']', 45, 4, 'ltr'), p('آرایه', 53, 22)], true), 'آرایه [i] در حلقه');
});
