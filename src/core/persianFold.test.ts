import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findsAll, opensWithTitle, persianFold } from './persianFold';
import { normalizeFa } from './contextEngine';
import { normalizeText } from './retrieval';

test('persianFold: ۀ/ة→ه, tatweel and harakat out, ZWNJ/RLM→space, digits Latin', () => {
  assert.equal(persianFold('خانۀ'), 'خانه');
  assert.equal(persianFold('زكـات'), 'زکات');
  assert.equal(persianFold('کتاب‌ها‏۱۲٣'), 'کتاب ها 123');
});

test('normalizeFa and retrieval normalizeText fold identically (one shared normalizer)', () => {
  for (const s of ['خانۀ بزرگ', 'ة', 'كتـاب ي', 'قیمت ۵۰۰ تومان', 'مشتری‌ها']) {
    assert.equal(normalizeFa(s), normalizeText(s).replace(/\s+/g, ' ').trim());
  }
});

test('restatesTitle: the same words (folded, end punctuation, spaces) count as a repeat; a longer text does not', async () => {
  const { restatesTitle } = await import('./persianFold');
  assert.equal(restatesTitle('آرین قرارداد را تمدید می‌کند', 'آرين قرارداد را  تمدید می‌کند.'), true);
  assert.equal(restatesTitle('اولویت امسال', 'سلامت و خواب منظم از کار اضافه مهم‌تر است'), false);
  assert.equal(restatesTitle('', ''), false);
});

test('findsAll: every word of the query, anywhere in the row (its section path included); spaces dropped still finds; folded', () => {
  assert.equal(findsAll('برند › لحن  نوشتن پست', 'برند'), true, 'the parent section finds what is under it');
  assert.equal(findsAll('برند › لحن  نوشتن پست', 'برند لحن'), true, 'words across levels');
  assert.equal(findsAll('برند › لحن  نوشتن پست', 'لحن برند'), true, 'any order');
  assert.equal(findsAll('برند › لحن', 'برندلحن'), true, 'typed without its space');
  assert.equal(findsAll('مشتري هدف', 'مشتری'), true, 'Arabic ي folds');
  assert.equal(findsAll('برند › لحن', 'قیمت'), false);
  assert.equal(findsAll('برند › لحن', 'برند قیمت'), false, 'every word must be there');
  assert.equal(findsAll('هرچه', '  '), true, 'an empty query finds all');
});

test('opensWithTitle: the text begins with every word of the title (whole, or its first sentence, or a title cut with «…»)', () => {
  assert.ok(opensWithTitle('اجارهٔ ماهانه ۲۲ میلیون است', 'اجارۀ ماهانه ۲۲ میلیون است.'));
  assert.ok(opensWithTitle('تخفیف نمی‌دهیم', 'تخفیف نمی‌دهیم. چون حاشیهٔ سود کم است.'));
  assert.ok(opensWithTitle('برای هر سفارش بالای…', 'برای هر سفارش بالای دو میلیون ارسال رایگان است'));
  assert.ok(!opensWithTitle('قیمت', 'قیمت‌گذاری بر پایهٔ ارزش است'), 'a word cut in the middle is another word');
  assert.ok(!opensWithTitle('مخاطب اصلی', 'فریلنسرها مخاطب اصلی‌اند'));
  assert.ok(!opensWithTitle('', 'متن'));
});
