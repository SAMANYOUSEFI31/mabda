import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSectionFor, findExactDuplicate, findNearDuplicate, normalizeForDuplicate, QUICK_CAPTURE_EVENT, requestQuickCapture } from './quickCapture.ts';
import type { ContextObject, Thought, TreeNode } from '../types';

const th = (id: string, text: string, status: 'open' | 'resolved' = 'open'): Thought => ({ id, workspaceId: 'w', nodeId: '', kind: 'idea', text, status, createdAt: '', updatedAt: '' });
const ob = (id: string, title: string, content: string, status: ContextObject['status'] = 'Confirmed'): ContextObject => ({ id, workspaceId: 'w', type: 'Fact', status, provenance: 'User Input', title, content, nodeId: 'n', version: 1 } as ContextObject);

test('نرمال‌سازی: یی/کاف عربی، نیم‌فاصله، رقم، اعراب، نشانهٔ نوع و فاصله‌ها یکی می‌شوند', () => {
  const a = normalizeForDuplicate('[ایده] قيمت اشتراك ۳ ماهه  می‌خواهیم');
  const b = normalizeForDuplicate('قیمت اشتراک 3 ماهه می خواهیم');
  assert.equal(a, b);
  assert.equal(normalizeForDuplicate('سلامٌ'), normalizeForDuplicate('سلام'));
});

test('خط‌های یک فکر چندخطی با `\\` پایان خط هم‌ارز متن یک‌خطی است', () => {
  assert.equal(normalizeForDuplicate('[سؤال] قیمت چقدر باشد\\\nبرای مشتری تازه؟'), normalizeForDuplicate('قیمت چقدر باشد برای مشتری تازه؟'));
});

test('تکراری فقط وقتی دقیقاً یکسان باشد؛ شبیه‌بودن کافی نیست', () => {
  const thoughts = [th('t1', 'قیمت اشتراک را بالا ببریم')];
  assert.equal(findExactDuplicate('قیمت اشتراک را بالا ببریم', thoughts, [])?.id, 't1');
  assert.equal(findExactDuplicate('  قیمت اشتراك را   بالا ببريم ', thoughts, [])?.id, 't1');
  assert.equal(findExactDuplicate('قیمت اشتراک را کمی بالا ببریم', thoughts, []), null);
});

test('فکر حل‌شده و دانش بایگانی‌شده تکراری حساب نمی‌شوند؛ دانش فعال می‌شود', () => {
  assert.equal(findExactDuplicate('الف ب', [th('t', 'الف ب', 'resolved')], []), null);
  assert.equal(findExactDuplicate('الف ب', [], [ob('o', 'x', 'الف ب', 'Archived')]), null);
  assert.deepEqual(findExactDuplicate('الف ب', [], [ob('o', 'x', 'الف ب')]), { kind: 'object', id: 'o', text: 'x' });
});

test('متن خالی یا یک حرفی هرگز تکراری نیست', () => {
  assert.equal(findExactDuplicate('', [th('t', '')], []), null);
  assert.equal(findExactDuplicate('ا', [th('t', 'ا')], []), null);
});

test('بخش پیش‌فرض: بخش فعلی اگر در درخت هست، وگرنه «تازه‌ها»', () => {
  const nodes = [{ id: 'a', label: 'الف' }] as TreeNode[];
  assert.equal(defaultSectionFor('a', nodes), 'a');
  assert.equal(defaultSectionFor('gone', nodes), '');
  assert.equal(defaultSectionFor(null, nodes), '');
});

test('requestQuickCapture بدون window بی‌اثر و بی‌خطاست', () => {
  assert.equal(typeof QUICK_CAPTURE_EVENT, 'string');
  assert.doesNotThrow(() => requestQuickCapture('x'));
});

test('«the same statement» (the same words in the same order; any punctuation or spelling) is said; a likeness or a reordering is not (precision rule, 2026-11-30; 2026-12-01)', () => {
  const objects = [ob('o1', 'قیمت', 'قیمت ۲۰ میلیون تومان')];
  assert.equal(findNearDuplicate('قیمت ۲۰ میلیون تومان!', [th('t0', 'قیمت ۲۰ میلیون تومان')], [])?.id ?? findExactDuplicate('قیمت ۲۰ میلیون تومان!', [th('t0', 'قیمت ۲۰ میلیون تومان')], [])?.id, 't0');
  // the same words in another order may be another claim: who manages whom, which way, which number goes with which (bench B2)
  assert.equal(findNearDuplicate('تومان ۲۰ میلیون، قیمت', [], objects), null);
  assert.equal(findNearDuplicate('علی مدیر مستقیم سارا است', [th('t2', 'سارا مدیر مستقیم علی است')], []), null);
  assert.equal(findNearDuplicate('تخفیف ۵ درصد برای خرید بالای ۱۰ میلیون', [th('t3', 'تخفیف ۱۰ درصد برای خرید بالای ۵ میلیون')], []), null);
  // a moved phrase: which reorderings keep a meaning is a question of meaning («کتاب علی را به سارا داد / کتاب را علی به سارا داد»)
  assert.equal(findNearDuplicate('برای سارا گزارش را بفرستم', [th('t4', 'گزارش را برای سارا بفرستم')], []), null, 'a moved phrase is not called the same');
  assert.equal(findNearDuplicate('کتاب را علی به سارا داد', [th('t5', 'کتاب علی را به سارا داد')], []), null);
  assert.equal(findNearDuplicate('کتاب ها را مرتب کنیم', [th('t6', 'کتاب‌ها را مرتب کنیم')], [])?.id ?? findExactDuplicate('کتاب ها را مرتب کنیم', [th('t6', 'کتاب‌ها را مرتب کنیم')], [])?.id, 't6', 'a half-space is a space');
  // joined is another spelling that rules cannot tell from another word («تن‌ها / تنها»): not called the same
  assert.equal(findNearDuplicate('تنها خسته‌ایم امروز', [th('t7', 'تن‌ها خسته‌ایم امروز')], []), null);
  assert.equal(findNearDuplicate('قیمت ۲۰ میلیون تومان', [], objects), null, 'an exact one is the exact check, not this');
  assert.equal(findNearDuplicate('قیمت ۲۰ میلیون', [], objects), null, 'a word less is another sentence: never «maybe»');
  assert.equal(findNearDuplicate('قیمت ۳۰ میلیون تومان', [], objects), null, 'another number is another fact');
  assert.equal(findNearDuplicate('قیمت ۲۰', [], objects), null, 'too short to tell');
  assert.equal(findNearDuplicate('تومان ۲۰ میلیون قیمت', [], [ob('o2', 'قیمت', 'قیمت ۲۰ میلیون تومان', 'Archived')]), null);
  assert.equal(findNearDuplicate('از شنبه ثبت نام دوره را شروع کنیم', [th('t1', 'ثبت نام دوره را از شنبه شروع کنیم')], []), null);
});
