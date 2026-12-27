import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { clipWords, joinNames, listNames, saidText } from './said';

test('in a sentence names are joined one way: «الف»، «ب» و «ج»; plain text keeps every name', () => {
  assert.equal(joinNames(['الف']), '«الف»');
  assert.equal(joinNames(['الف', 'ب']), '«الف» و «ب»');
  assert.equal(joinNames(['الف', 'ب', 'ج']), '«الف»، «ب» و «ج»');
  assert.equal(joinNames(['الف', 'ب', 'ج'], 'یا'), '«الف»، «ب» یا «ج»');
  assert.equal(saidText(['به ', { names: ['الف', 'ب', 'ج', 'د', 'ه'] }, ' نمی‌رسد.']), 'به «الف»، «ب»، «ج»، «د» و «ه» نمی‌رسد.');
});

test('the edge of a name is visible even when the name holds a «و» or a comma of its own', () => {
  assert.equal(listNames(['کسب‌وکار', 'برند و پیام']), 'کسب‌وکار، برند و پیام');
  assert.equal(joinNames(['کسب‌وکار', 'برند و پیام']), '«کسب‌وکار» و «برند و پیام»');
  assert.equal(listNames(['قیمت، تخفیف', 'برند']), '«قیمت، تخفیف»، «برند»');
  assert.equal(listNames(['برند']), 'برند');
  assert.equal(listNames([]), '');
});

// §۱۱۱: one rule, in one place. A list of names joined by hand is how «کسب‌وکار و برند و پیام» came to be. Managed AI is frozen (server/ai)
test('no other file joins names by hand', () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) && !/\.test\./.test(p) ? [p] : []; });
  const byHand = [/`«\$\{[^`]*\}»`\)\s*\.join\((['"])(، | و | یا )\1\)/, /\.join\((['"]) (و|یا) \1\)/, /\.join\((['"])»،? ?و? ?«\1\)/, /\.join\((['"])، \1\)\} (و|یا) \$\{/];
  const found = [...walk('src'), ...walk('server/db')].filter((p) => !p.endsWith('core/said.ts')).flatMap((p) => readFileSync(p, 'utf8').split('\n').filter((l) => byHand.some((r) => r.test(l))).map((l) => `${p}: ${l.trim().slice(0, 120)}`));
  assert.deepEqual(found, []);
});

test('a shortened text ends between two words, says it is shortened, and keeps a text that fits whole (§۱۲۳)', () => {
  assert.equal(clipWords('مشتری‌های حضوری بیشتر از خریداران اینترنتی', 30), 'مشتری‌های حضوری بیشتر از…');
  assert.equal(clipWords('کوتاه  است', 30), 'کوتاه است');
  assert.equal(clipWords('الف، ب', 5), 'الف…', 'no comma before the dots');
  assert.equal(clipWords('الف بپ', 4), 'الف…', 'a word that ends where the room does is kept');
  assert.equal(clipWords('ا'.repeat(20), 10), `${'ا'.repeat(9)}…`);
});
